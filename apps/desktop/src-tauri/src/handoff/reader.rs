use super::{is_png_file_name, is_safe_id, record_path, sha256_hex, HandoffRecord, HANDOFF_SCHEMA, HANDOFF_SUFFIX, HANDOFF_VERSION, MAX_HANDOFF_IMAGES};
use crate::storage::{SettingsV1, CURRENT_SETTINGS_SCHEMA_VERSION, MAX_HANDOFF_RECORD_BYTES};
use serde_json::Value;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const APP_IDENTIFIER: &str = "io.github.bunnyloop7.draw2prompt";
pub const FRESH_FOR: Duration = Duration::from_secs(24 * 60 * 60);
pub const MAX_PNG_BYTES: u64 = 64 * 1024 * 1024;
pub const DATA_DIR_ENV: &str = "DRAW2PROMPT_MCP_DATA_DIR";
const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
const LOAD_ATTEMPTS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unavailable {
    Disabled,
    SettingsMissing,
    SettingsCorrupt,
    SettingsNewer,
    DataDirUnknown,
    StorageUnreadable,
}

impl Unavailable {
    pub fn code(self) -> &'static str {
        match self {
            Self::Disabled => "disabled",
            Self::SettingsMissing => "settings_missing",
            Self::SettingsCorrupt => "settings_corrupt",
            Self::SettingsNewer => "settings_newer",
            Self::DataDirUnknown => "data_dir_unknown",
            Self::StorageUnreadable => "storage_unreadable",
        }
    }

    pub fn message(self) -> &'static str {
        match self {
            Self::Disabled => "Agent handoff is off. The user can turn it on in draw2prompt Settings.",
            Self::SettingsMissing => "draw2prompt settings were not found. The user must open draw2prompt and turn on agent handoff.",
            Self::SettingsCorrupt => "draw2prompt settings could not be read. Nothing is offered until draw2prompt repairs them.",
            Self::SettingsNewer => "draw2prompt settings were written by a newer version. Register the newer draw2prompt executable.",
            Self::DataDirUnknown => "The draw2prompt data folder could not be determined.",
            Self::StorageUnreadable => "The draw2prompt annotation folder could not be read.",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Problem {
    Missing,
    Unreadable,
    NotRegularFile,
    Changed,
    TooLarge,
    InvalidRecord,
    NewerRecord,
    SizeMismatch,
    HashMismatch,
    NotPng,
}

impl Problem {
    pub fn reason(self) -> &'static str {
        match self {
            Self::Missing => "a file is missing",
            Self::Unreadable => "a file could not be read",
            Self::NotRegularFile => "a file is not a plain file",
            Self::Changed => "a file changed while it was read",
            Self::TooLarge => "a file is too large",
            Self::InvalidRecord => "the record is malformed",
            Self::NewerRecord => "the record was written by a newer draw2prompt",
            Self::SizeMismatch => "an image size does not match the record",
            Self::HashMismatch => "an image hash does not match the record",
            Self::NotPng => "an image is not a PNG",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Lookup {
    Unavailable(Unavailable),
    NoAnnotations,
    NotFound,
    Expired { id: String },
    Corrupt { id: String, problem: Problem },
}

impl From<Unavailable> for Lookup {
    fn from(value: Unavailable) -> Self {
        Self::Unavailable(value)
    }
}

#[derive(Debug, Clone)]
pub struct LoadedImage {
    pub path: PathBuf,
    pub png: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub shapes: usize,
    pub geometry: Value,
}

#[derive(Debug, Clone)]
pub struct Annotation {
    pub id: String,
    pub created_at: String,
    pub age: Duration,
    pub mode0_text: String,
    pub images: Vec<LoadedImage>,
    pub wsl_path_conversion: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImageSummary {
    pub width: u32,
    pub height: u32,
    pub shapes: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Summary {
    pub id: String,
    pub created_at: String,
    pub age: Duration,
    pub images: Vec<ImageSummary>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Listing {
    pub annotations: Vec<Summary>,
    pub expired: usize,
    pub corrupt: usize,
}

#[cfg(debug_assertions)]
fn debug_data_dir() -> Option<PathBuf> {
    std::env::var_os(DATA_DIR_ENV).filter(|dir| !dir.is_empty()).map(PathBuf::from)
}

#[cfg(not(debug_assertions))]
fn debug_data_dir() -> Option<PathBuf> {
    None
}

#[cfg(target_os = "windows")]
fn platform_data_dir() -> Option<PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::Com::CoTaskMemFree;
    use windows_sys::Win32::UI::Shell::{FOLDERID_RoamingAppData, SHGetKnownFolderPath};
    let mut raw: windows_sys::core::PWSTR = std::ptr::null_mut();
    unsafe {
        let hr = SHGetKnownFolderPath(&FOLDERID_RoamingAppData, 0, std::ptr::null_mut(), &mut raw);
        let path = (hr == 0 && !raw.is_null()).then(|| {
            let mut len = 0;
            while *raw.add(len) != 0 {
                len += 1;
            }
            PathBuf::from(std::ffi::OsString::from_wide(std::slice::from_raw_parts(raw, len)))
        });
        CoTaskMemFree(raw as *const _);
        path
    }
}

#[cfg(target_os = "macos")]
fn platform_data_dir() -> Option<PathBuf> {
    std::env::home_dir().filter(|home| home.is_absolute()).map(|home| home.join("Library/Application Support"))
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn platform_data_dir() -> Option<PathBuf> {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|dir| dir.is_absolute())
        .or_else(|| std::env::home_dir().filter(|home| home.is_absolute()).map(|home| home.join(".local/share")))
}

pub fn app_data_dir() -> Option<PathBuf> {
    debug_data_dir().or_else(|| platform_data_dir().map(|dir| dir.join(APP_IDENTIFIER)))
}

pub fn read_enabled_settings(path: &Path) -> Result<SettingsV1, Unavailable> {
    let raw = match fs::read(path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(Unavailable::SettingsMissing),
        Err(_) => return Err(Unavailable::SettingsCorrupt),
    };
    let mut value: Value = serde_json::from_slice(&raw).map_err(|_| Unavailable::SettingsCorrupt)?;
    if !value.is_object() {
        return Err(Unavailable::SettingsCorrupt);
    }
    let version = value.get("schema_version").and_then(Value::as_u64).unwrap_or(0);
    if version > u64::from(CURRENT_SETTINGS_SCHEMA_VERSION) {
        return Err(Unavailable::SettingsNewer);
    }
    if let Some(flag) = value.get_mut("agent_handoff_enabled").filter(|v| !v.is_boolean()) {
        *flag = Value::Bool(false);
    }
    let settings: SettingsV1 = serde_json::from_value(value).map_err(|_| Unavailable::SettingsCorrupt)?;
    if version < u64::from(CURRENT_SETTINGS_SCHEMA_VERSION) || !settings.agent_handoff_enabled {
        return Err(Unavailable::Disabled);
    }
    Ok(settings)
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year.rem_euclid(400);
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub fn parse_rfc3339_utc(text: &str) -> Option<SystemTime> {
    let b = text.as_bytes();
    let shape_ok = b.len() == 24
        && [4, 7].iter().all(|&i| b[i] == b'-')
        && b[10] == b'T'
        && [13, 16].iter().all(|&i| b[i] == b':')
        && b[19] == b'.'
        && b[23] == b'Z';
    if !shape_ok {
        return None;
    }
    let num = |from: usize, to: usize| -> Option<i64> {
        let part = &text[from..to];
        part.bytes().all(|c| c.is_ascii_digit()).then(|| part.parse().ok()).flatten()
    };
    let (year, month, day) = (num(0, 4)?, num(5, 7)?, num(8, 10)?);
    let (hour, minute, second, millis) = (num(11, 13)?, num(14, 16)?, num(17, 19)?, num(20, 23)?);
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let month_days = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if !(1..=12).contains(&month) || day < 1 || day > month_days[(month - 1) as usize] || hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let secs = days_from_civil(year, month, day) * 86_400 + hour * 3600 + minute * 60 + second;
    let secs = u64::try_from(secs).ok()?;
    Some(UNIX_EPOCH + Duration::from_secs(secs) + Duration::from_millis(millis as u64))
}

fn read_plain_file(path: &Path, max: u64) -> Result<Vec<u8>, Problem> {
    let io_problem = |e: std::io::Error| {
        if e.kind() == std::io::ErrorKind::NotFound {
            Problem::Missing
        } else {
            Problem::Unreadable
        }
    };
    let link = fs::symlink_metadata(path).map_err(io_problem)?;
    if !link.file_type().is_file() {
        return Err(Problem::NotRegularFile);
    }
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = options.open(path).map_err(io_problem)?;
    let meta = file.metadata().map_err(|_| Problem::Unreadable)?;
    if !meta.is_file() || meta.file_type().is_symlink() {
        return Err(Problem::NotRegularFile);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.dev() != link.dev() || meta.ino() != link.ino() || meta.nlink() == 0 {
            return Err(Problem::Changed);
        }
        if meta.nlink() != 1 {
            return Err(Problem::NotRegularFile);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Err(Problem::NotRegularFile);
        }
    }
    if meta.len() > max {
        return Err(Problem::TooLarge);
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(max + 1).read_to_end(&mut bytes).map_err(|_| Problem::Unreadable)?;
    if bytes.len() as u64 > max {
        return Err(Problem::TooLarge);
    }
    Ok(bytes)
}

fn png_dimensions(png: &[u8]) -> Option<(u32, u32)> {
    if png.len() < 24 || !png.starts_with(PNG_SIGNATURE) || &png[12..16] != b"IHDR" {
        return None;
    }
    let width = u32::from_be_bytes(png[16..20].try_into().ok()?);
    let height = u32::from_be_bytes(png[20..24].try_into().ok()?);
    (width > 0 && height > 0).then_some((width, height))
}

fn is_sha256_hex(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn read_record(dir: &Path, id: &str) -> Result<(HandoffRecord, SystemTime), Problem> {
    let bytes = read_plain_file(&record_path(dir, id), MAX_HANDOFF_RECORD_BYTES)?;
    let value: Value = serde_json::from_slice(&bytes).map_err(|_| Problem::InvalidRecord)?;
    if value.get("schema").and_then(Value::as_str) != Some(HANDOFF_SCHEMA) {
        return Err(Problem::InvalidRecord);
    }
    match value.get("handoff_version").and_then(Value::as_u64) {
        Some(v) if v == u64::from(HANDOFF_VERSION) => {}
        Some(v) if v > u64::from(HANDOFF_VERSION) => return Err(Problem::NewerRecord),
        _ => return Err(Problem::InvalidRecord),
    }
    let record: HandoffRecord = serde_json::from_value(value).map_err(|_| Problem::InvalidRecord)?;
    let images_ok = (1..=MAX_HANDOFF_IMAGES).contains(&record.images.len())
        && record
            .images
            .iter()
            .all(|image| is_png_file_name(&image.png_file) && is_sha256_hex(&image.png_sha256) && image.geometry.is_object());
    if record.id != id || !images_ok {
        return Err(Problem::InvalidRecord);
    }
    let created = parse_rfc3339_utc(&record.created_at).ok_or(Problem::InvalidRecord)?;
    Ok((record, created))
}

fn read_images(dir: &Path, record: &HandoffRecord) -> Result<Vec<LoadedImage>, Problem> {
    record
        .images
        .iter()
        .map(|image| {
            let path = dir.join(&image.png_file);
            let png = read_plain_file(&path, MAX_PNG_BYTES)?;
            if png.len() as u64 != image.png_size {
                return Err(Problem::SizeMismatch);
            }
            if sha256_hex(&png) != image.png_sha256 {
                return Err(Problem::HashMismatch);
            }
            let (width, height) = png_dimensions(&png).ok_or(Problem::NotPng)?;
            let shapes = image.geometry.get("shapes").and_then(Value::as_array).map_or(0, Vec::len);
            Ok(LoadedImage { path, png, width, height, shapes, geometry: image.geometry.clone() })
        })
        .collect()
}

fn read_consistent(dir: &Path, id: &str) -> Result<(HandoffRecord, SystemTime, Vec<LoadedImage>), Problem> {
    let mut last = Problem::Missing;
    for attempt in 0..LOAD_ATTEMPTS {
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(25));
        }
        match read_record(dir, id).and_then(|(record, created)| read_images(dir, &record).map(|images| (record, created, images))) {
            Ok(loaded) => return Ok(loaded),
            Err(problem) if matches!(problem, Problem::NewerRecord | Problem::InvalidRecord | Problem::TooLarge) => return Err(problem),
            Err(problem) => last = problem,
        }
    }
    Err(last)
}

fn age(now: SystemTime, created: SystemTime) -> Duration {
    now.duration_since(created).unwrap_or(Duration::ZERO)
}

pub struct Store {
    data_dir: Option<PathBuf>,
}

impl Store {
    pub fn from_env() -> Self {
        Self { data_dir: app_data_dir() }
    }

    pub fn new(data_dir: PathBuf) -> Self {
        Self { data_dir: Some(data_dir) }
    }

    fn open(&self) -> Result<(SettingsV1, PathBuf, Vec<(String, SystemTime)>), Unavailable> {
        let data_dir = self.data_dir.as_ref().ok_or(Unavailable::DataDirUnknown)?;
        let settings = read_enabled_settings(&data_dir.join("settings.json"))?;
        let dir = data_dir.join("tmp");
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((settings, dir, Vec::new())),
            Err(_) => return Err(Unavailable::StorageUnreadable),
        };
        let mut ids: Vec<(SystemTime, String)> = entries
            .flatten()
            .filter_map(|entry| {
                let name = entry.file_name().into_string().ok()?;
                let id = name.strip_suffix(HANDOFF_SUFFIX).filter(|id| is_safe_id(id))?.to_string();
                let modified = entry.metadata().ok()?.modified().unwrap_or(UNIX_EPOCH);
                Some((modified, id))
            })
            .collect();
        ids.sort_by(|a, b| b.cmp(a));
        Ok((settings, dir, ids.into_iter().map(|(modified, id)| (id, modified)).collect()))
    }

    pub fn list(&self, limit: usize, now: SystemTime) -> Result<Listing, Unavailable> {
        let (_, dir, ids) = self.open()?;
        let mut listing = Listing::default();
        let mut found: Vec<(SystemTime, Summary)> = Vec::new();
        for (id, _) in ids {
            match read_record(&dir, &id) {
                Ok((_, created)) if age(now, created) > FRESH_FOR => listing.expired += 1,
                Ok(_) => match read_consistent(&dir, &id) {
                    Ok((record, created, images)) => found.push((
                        created,
                        Summary {
                            id,
                            created_at: record.created_at,
                            age: age(now, created),
                            images: images.iter().map(|i| ImageSummary { width: i.width, height: i.height, shapes: i.shapes }).collect(),
                        },
                    )),
                    Err(_) => listing.corrupt += 1,
                },
                Err(_) => listing.corrupt += 1,
            }
        }
        found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
        listing.annotations = found.into_iter().take(limit).map(|(_, summary)| summary).collect();
        Ok(listing)
    }

    pub fn get(&self, id: Option<&str>, now: SystemTime) -> Result<Annotation, Lookup> {
        let (settings, dir, ids) = self.open()?;
        let id = match id {
            Some(wanted) => ids.into_iter().map(|(id, _)| id).find(|id| id == wanted).ok_or(Lookup::NotFound)?,
            None => ids
                .into_iter()
                .enumerate()
                .max_by_key(|(order, (id, modified))| {
                    (read_record(&dir, id).map_or(*modified, |(_, created)| created), std::cmp::Reverse(*order))
                })
                .map(|(_, (id, _))| id)
                .ok_or(Lookup::NoAnnotations)?,
        };
        let corrupt = |problem| Lookup::Corrupt { id: id.clone(), problem };
        let (_, created) = read_record(&dir, &id).map_err(corrupt)?;
        if age(now, created) > FRESH_FOR {
            return Err(Lookup::Expired { id });
        }
        let (record, created, images) = read_consistent(&dir, &id).map_err(corrupt)?;
        if age(now, created) > FRESH_FOR {
            return Err(Lookup::Expired { id });
        }
        Ok(Annotation {
            id,
            created_at: record.created_at,
            age: age(now, created),
            mode0_text: record.mode0_text,
            images,
            wsl_path_conversion: settings.wsl_path_conversion,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::handoff::{image_entry, io_lock, prepare_image, rfc3339_utc, write_record};
    use crate::storage::{save_settings_atomic, TempCaptureStore};
    use image::{ImageEncoder, RgbaImage};

    struct Fixture {
        root: PathBuf,
    }

    impl Fixture {
        fn new(tag: &str) -> Self {
            let root = std::env::temp_dir().join(format!("draw2prompt_reader_{tag}_{}", uuid::Uuid::new_v4().simple()));
            fs::create_dir_all(root.join("tmp")).unwrap();
            Self { root }
        }
        fn tmp(&self) -> PathBuf {
            self.root.join("tmp")
        }
        fn settings(&self, enabled: bool) {
            let settings = SettingsV1 { agent_handoff_enabled: enabled, ..SettingsV1::default() };
            save_settings_atomic(&self.root.join("settings.json"), &settings).unwrap();
        }
        fn store(&self) -> Store {
            Store::new(self.root.clone())
        }
        fn write(&self, id: &str, memo: &str, rgba: [u8; 4]) -> PathBuf {
            let io = io_lock();
            let image = prepare_image(&png(20, 10, rgba), &geometry(memo)).unwrap();
            let png_path = TempCaptureStore::new(self.tmp()).save_annotated_png(id, &image.png).unwrap();
            write_record(&io, &self.tmp(), id, "[Reference Image] __TEMP_PNG_PATH__", vec![image_entry(&png_path, image)]).unwrap()
        }
        fn edit_record(&self, id: &str, edit: impl FnOnce(&mut Value)) {
            let path = record_path(&self.tmp(), id);
            let mut value: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
            edit(&mut value);
            fs::write(&path, serde_json::to_vec(&value).unwrap()).unwrap();
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn png(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
        let img = RgbaImage::from_fn(w, h, |_, _| image::Rgba(rgba));
        let mut out = Vec::new();
        image::codecs::png::PngEncoder::new(&mut out)
            .write_image(img.as_raw(), w, h, image::ExtendedColorType::Rgba8)
            .unwrap();
        out
    }

    fn geometry(memo: &str) -> String {
        serde_json::json!({
            "schema": "draw2prompt/geometry", "schema_version": 2, "capture_id": "cap_1",
            "frame": { "source": "screen", "width_px": 100, "height_px": 80, "crop_px": [20, 10, 40, 20], "export_px": [20, 10], "scale_factor": 2 },
            "shapes": [{ "id": "s1", "n": 1, "kind": "rect", "semantic": "target", "bbox": [10.0, 20.0, 30.0, 40.0], "memo": memo }],
            "redactions": [{ "id": "r1", "bbox": [0.0, 0.0, 50.0, 50.0] }],
            "global_memo": ""
        })
        .to_string()
    }

    fn now() -> SystemTime {
        SystemTime::now()
    }

    #[test]
    fn identifier_matches_the_tauri_bundle_identifier() {
        let conf: Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], APP_IDENTIFIER);
    }

    #[test]
    fn rfc3339_parser_round_trips_the_writer_and_rejects_other_shapes() {
        for millis in [0u64, 5, 951_782_400_005, 1_798_200_000_123, 4_107_542_399_999] {
            let time = UNIX_EPOCH + Duration::from_millis(millis);
            assert_eq!(parse_rfc3339_utc(&rfc3339_utc(time)), Some(time), "{millis}");
        }
        for bad in ["", "2026-12-25T12:00:00Z", "2026-02-30T00:00:00.000Z", "2026-13-01T00:00:00.000Z", "2026-12-25T24:00:00.000Z", "2026-12-25 12:00:00.000Z", "+026-12-25T12:00:00.000Z", "2026-12-25T12:00:00.000+"] {
            assert_eq!(parse_rfc3339_utc(bad), None, "{bad}");
        }
    }

    #[test]
    fn settings_states_are_told_apart_and_never_rewritten() {
        let f = Fixture::new("settings");
        let path = f.root.join("settings.json");
        assert_eq!(read_enabled_settings(&path).unwrap_err(), Unavailable::SettingsMissing);
        for (raw, expected) in [
            ("{ not json", Some(Unavailable::SettingsCorrupt)),
            ("[1]", Some(Unavailable::SettingsCorrupt)),
            (r#"{"schema_version":1,"output_language":42,"agent_handoff_enabled":true}"#, Some(Unavailable::SettingsCorrupt)),
            (r#"{"schema_version":99,"agent_handoff_enabled":true}"#, Some(Unavailable::SettingsNewer)),
            (r#"{"agent_handoff_enabled":true}"#, Some(Unavailable::Disabled)),
            (r#"{"schema_version":1}"#, Some(Unavailable::Disabled)),
            (r#"{"schema_version":1,"agent_handoff_enabled":"true"}"#, Some(Unavailable::Disabled)),
            (r#"{"schema_version":1,"agent_handoff_enabled":false}"#, Some(Unavailable::Disabled)),
            (r#"{"schema_version":1,"agent_handoff_enabled":true}"#, None),
        ] {
            fs::write(&path, raw).unwrap();
            assert_eq!(read_enabled_settings(&path).err(), expected, "{raw}");
            assert_eq!(fs::read_to_string(&path).unwrap(), raw);
        }
        let names: Vec<_> = fs::read_dir(&f.root).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(names.len(), 2, "no backups or migrations: {names:?}");
        assert_eq!(Store { data_dir: None }.list(5, now()).unwrap_err(), Unavailable::DataDirUnknown);
    }

    #[test]
    fn disabled_store_reports_status_without_touching_records() {
        let f = Fixture::new("disabled");
        f.settings(true);
        f.write("cap_a", "secret memo", [1, 2, 3, 255]);
        f.settings(false);
        assert_eq!(f.store().list(5, now()).unwrap_err(), Unavailable::Disabled);
        assert_eq!(f.store().get(None, now()).unwrap_err(), Lookup::Unavailable(Unavailable::Disabled));
        assert_eq!(f.store().get(Some("cap_a"), now()).unwrap_err(), Lookup::Unavailable(Unavailable::Disabled));
        assert!(record_path(&f.tmp(), "cap_a").is_file());
    }

    #[test]
    fn list_and_get_return_valid_records_newest_first() {
        let f = Fixture::new("list");
        f.settings(true);
        assert_eq!(f.store().list(5, now()).unwrap(), Listing::default());
        assert_eq!(f.store().get(None, now()).unwrap_err(), Lookup::NoAnnotations);
        for (i, id) in ["cap_old", "cap_mid", "cap_new"].iter().enumerate() {
            f.write(id, "m", [i as u8, 9, 9, 255]);
            let created = rfc3339_utc(SystemTime::now() - Duration::from_secs(300 - i as u64 * 100));
            f.edit_record(id, |v| v["created_at"] = Value::String(created));
        }
        let listing = f.store().list(2, now()).unwrap();
        assert_eq!(listing.annotations.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["cap_new", "cap_mid"]);
        assert_eq!(listing.annotations[0].images, vec![ImageSummary { width: 20, height: 10, shapes: 1 }]);
        assert!((95..=105).contains(&listing.annotations[0].age.as_secs()));
        assert_eq!((listing.expired, listing.corrupt), (0, 0));

        let latest = f.store().get(None, now()).unwrap();
        assert_eq!(latest.id, "cap_new");
        assert_eq!(latest.images[0].path, f.tmp().join("cap_new.png"));
        assert_eq!(latest.images[0].png, fs::read(f.tmp().join("cap_new.png")).unwrap());
        assert_eq!(f.store().get(Some("cap_old"), now()).unwrap().id, "cap_old");
    }

    #[test]
    fn ids_are_matched_exactly_and_never_resolved_as_paths() {
        let f = Fixture::new("ids");
        f.settings(true);
        f.write("cap_a", "m", [1, 1, 1, 255]);
        let outside = f.root.join("victim.handoff.json");
        fs::copy(record_path(&f.tmp(), "cap_a"), &outside).unwrap();
        for wanted in ["", "cap_A", "cap_a ", "cap_a.handoff.json", "../victim", "..\\victim", "tmp/cap_a", "/cap_a", "C:\\cap_a", "cap_a\0", "*", "cap_?"] {
            assert_eq!(f.store().get(Some(wanted), now()).unwrap_err(), Lookup::NotFound, "{wanted:?}");
        }
        assert_eq!(f.store().get(Some("cap_a"), now()).unwrap().id, "cap_a");
    }

    #[test]
    fn tampered_records_are_refused_as_corrupt() {
        let f = Fixture::new("tamper");
        f.settings(true);
        let cases: Vec<(&str, Box<dyn Fn(&Fixture, &str)>, Problem)> = vec![
            ("cap_hash", Box::new(|f, id| f.edit_record(id, |v| v["images"][0]["png_sha256"] = Value::String("0".repeat(64)))), Problem::HashMismatch),
            ("cap_size", Box::new(|f, id| f.edit_record(id, |v| v["images"][0]["png_size"] = Value::from(3))), Problem::SizeMismatch),
            ("cap_gone", Box::new(|f, id| fs::remove_file(f.tmp().join(format!("{id}.png"))).unwrap()), Problem::Missing),
            ("cap_escape", Box::new(|f, id| f.edit_record(id, |v| v["images"][0]["png_file"] = Value::String("../settings.json".into()))), Problem::InvalidRecord),
            ("cap_abs", Box::new(|f, id| f.edit_record(id, |v| v["images"][0]["png_file"] = Value::String(f.root.join("x.png").display().to_string()))), Problem::InvalidRecord),
            ("cap_other", Box::new(|f, id| f.edit_record(id, |v| v["id"] = Value::String("cap_x".into()))), Problem::InvalidRecord),
            ("cap_newer", Box::new(|f, id| f.edit_record(id, |v| v["handoff_version"] = Value::from(2))), Problem::NewerRecord),
            ("cap_schema", Box::new(|f, id| f.edit_record(id, |v| v["schema"] = Value::String("x".into()))), Problem::InvalidRecord),
            ("cap_time", Box::new(|f, id| f.edit_record(id, |v| v["created_at"] = Value::String("yesterday".into()))), Problem::InvalidRecord),
            ("cap_text", Box::new(|f, id| fs::write(record_path(&f.tmp(), id), b"{ not json").unwrap()), Problem::InvalidRecord),
            ("cap_notpng", Box::new(|f, id| {
                let fake = b"not a png at all".to_vec();
                fs::write(f.tmp().join(format!("{id}.png")), &fake).unwrap();
                f.edit_record(id, |v| {
                    v["images"][0]["png_size"] = Value::from(fake.len());
                    v["images"][0]["png_sha256"] = Value::String(sha256_hex(&fake));
                });
            }), Problem::NotPng),
        ];
        for (id, _, _) in &cases {
            f.write(id, "m", [3, 3, 3, 255]);
        }
        for (id, tamper, expected) in &cases {
            tamper(&f, id);
            assert_eq!(
                f.store().get(Some(id), now()).unwrap_err(),
                Lookup::Corrupt { id: id.to_string(), problem: *expected },
                "{id}"
            );
        }
        let listing = f.store().list(20, now()).unwrap();
        assert_eq!((listing.annotations.len(), listing.corrupt), (0, cases.len()));
        assert!(f.tmp().join("cap_gone.handoff.json").is_file(), "the reader never deletes");
        f.write("cap_fine", "m", [4, 4, 4, 255]);
        assert_eq!(f.store().list(20, now()).unwrap().annotations.len(), 1);
    }

    #[test]
    fn unpaired_files_and_stray_names_are_ignored() {
        let f = Fixture::new("unpaired");
        f.settings(true);
        fs::write(f.tmp().join("cap_lonely.png"), png(4, 4, [1, 1, 1, 255])).unwrap();
        fs::write(f.tmp().join(".cap_x.handoff.json.tmp-123"), b"{}").unwrap();
        fs::write(f.tmp().join("bad name.handoff.json"), b"{}").unwrap();
        fs::create_dir_all(f.tmp().join("cap_dir.handoff.json")).unwrap();
        let listing = f.store().list(20, now()).unwrap();
        assert_eq!((listing.annotations.len(), listing.corrupt), (0, 1));
        assert_eq!(f.store().get(Some("cap_lonely"), now()).unwrap_err(), Lookup::NotFound);
        assert_eq!(f.store().get(Some("bad name"), now()).unwrap_err(), Lookup::NotFound);
        assert_eq!(
            f.store().get(Some("cap_dir"), now()).unwrap_err(),
            Lookup::Corrupt { id: "cap_dir".into(), problem: Problem::NotRegularFile }
        );
    }

    #[test]
    fn expired_records_are_not_offered() {
        let f = Fixture::new("expired");
        f.settings(true);
        f.write("cap_stale", "m", [1, 1, 1, 255]);
        f.edit_record("cap_stale", |v| v["created_at"] = Value::String(rfc3339_utc(SystemTime::now() - FRESH_FOR - Duration::from_secs(5))));
        assert_eq!(f.store().get(None, now()).unwrap_err(), Lookup::Expired { id: "cap_stale".into() });
        assert_eq!(f.store().get(Some("cap_stale"), now()).unwrap_err(), Lookup::Expired { id: "cap_stale".into() });
        let listing = f.store().list(5, now()).unwrap();
        assert_eq!((listing.annotations.len(), listing.expired), (0, 1));
        f.write("cap_fresh", "m", [2, 2, 2, 255]);
        assert_eq!(f.store().get(None, now()).unwrap().id, "cap_fresh");
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_and_hard_links_cannot_pull_in_outside_files() {
        let f = Fixture::new("links");
        f.settings(true);
        let outside = f.root.join("outside");
        fs::create_dir_all(&outside).unwrap();
        let secret = png(8, 8, [200, 0, 0, 255]);
        fs::write(outside.join("secret.png"), &secret).unwrap();
        for (id, hard) in [("cap_sym", false), ("cap_hard", true)] {
            f.write(id, "m", [5, 5, 5, 255]);
            let target = f.tmp().join(format!("{id}.png"));
            fs::remove_file(&target).unwrap();
            if hard {
                fs::hard_link(outside.join("secret.png"), &target).unwrap();
            } else {
                std::os::unix::fs::symlink(outside.join("secret.png"), &target).unwrap();
            }
            f.edit_record(id, |v| {
                v["images"][0]["png_size"] = Value::from(secret.len());
                v["images"][0]["png_sha256"] = Value::String(sha256_hex(&secret));
            });
            assert_eq!(
                f.store().get(Some(id), now()).unwrap_err(),
                Lookup::Corrupt { id: id.into(), problem: Problem::NotRegularFile },
                "{id}"
            );
        }
        f.write("cap_real", "m", [6, 6, 6, 255]);
        let moved = f.root.join("moved.handoff.json");
        fs::rename(record_path(&f.tmp(), "cap_real"), &moved).unwrap();
        std::os::unix::fs::symlink(&moved, record_path(&f.tmp(), "cap_real")).unwrap();
        assert_eq!(
            f.store().get(Some("cap_real"), now()).unwrap_err(),
            Lookup::Corrupt { id: "cap_real".into(), problem: Problem::NotRegularFile }
        );
    }

    #[test]
    fn reads_during_concurrent_writes_are_consistent_or_refused() {
        let f = Fixture::new("concurrent");
        f.settings(true);
        f.write("cap_shared", "m", [0, 255, 7, 255]);
        let tmp = f.tmp();
        let writer = std::thread::spawn(move || {
            for i in 0..60u8 {
                let io = io_lock();
                let image = prepare_image(&png(20, 10, [i, 255 - i, 7, 255]), &geometry("m")).unwrap();
                let png_path = TempCaptureStore::new(tmp.clone()).save_annotated_png("cap_shared", &image.png).unwrap();
                write_record(&io, &tmp, "cap_shared", "t", vec![image_entry(&png_path, image)]).unwrap();
            }
        });
        let store = f.store();
        let mut served = 0;
        while !writer.is_finished() {
            match store.get(Some("cap_shared"), now()) {
                Ok(annotation) => {
                    let decoded = image::load_from_memory(&annotation.images[0].png).unwrap().to_rgba8();
                    let [r, g, b, _] = decoded.get_pixel(15, 8).0;
                    assert_eq!((g, b), (255 - r, 7), "PNG from one write only");
                    served += 1;
                }
                Err(Lookup::Corrupt { problem, .. }) => assert!(matches!(problem, Problem::HashMismatch | Problem::SizeMismatch | Problem::Missing | Problem::Changed), "{problem:?}"),
                Err(other) => panic!("{other:?}"),
            }
        }
        writer.join().unwrap();
        assert!(served > 0);
        assert!(f.store().get(Some("cap_shared"), now()).is_ok());
    }
}
