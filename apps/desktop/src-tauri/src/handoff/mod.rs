use crate::errors::{AppError, ErrorCode};
use crate::providers::external::{prepare_external_png, redact_local_paths};
use crate::state::AppState;
use crate::storage::{safe_file_stem, sha256, write_file_atomic, SettingsV1};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

pub mod mcp;
pub mod reader;

pub const HANDOFF_SCHEMA: &str = "draw2prompt/handoff";
pub const HANDOFF_VERSION: u32 = 1;
pub const HANDOFF_SUFFIX: &str = ".handoff.json";
pub const MAX_HANDOFF_IMAGES: usize = 8;
const PRIVATE_KEY_REDACTION: &str = "***PRIVATE_KEY_REDACTED***";

static HANDOFF_IO: Mutex<()> = Mutex::new(());

pub type IoGuard = MutexGuard<'static, ()>;

pub fn io_lock() -> IoGuard {
    HANDOFF_IO.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HandoffImage {
    pub png_file: String,
    pub png_size: u64,
    pub png_sha256: String,
    pub geometry: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HandoffRecord {
    pub schema: String,
    pub handoff_version: u32,
    pub id: String,
    pub created_at: String,
    pub mode0_text: String,
    pub images: Vec<HandoffImage>,
}

#[derive(Clone)]
pub struct PreparedImage {
    pub png: Vec<u8>,
    geometry: Value,
}

impl PreparedImage {
    pub fn geometry(&self) -> &Value {
        &self.geometry
    }
}

pub fn failure(err: AppError) -> AppError {
    AppError::new(ErrorCode::HandoffStorageFailed, err.detail)
}

pub fn sha256_hex(data: &[u8]) -> String {
    use std::fmt::Write;
    sha256(data).iter().fold(String::with_capacity(64), |mut hex, b| {
        let _ = write!(&mut hex, "{b:02x}");
        hex
    })
}

fn private_key_marker(text: &str, word: &str) -> Option<(usize, usize)> {
    let lower = text.to_ascii_lowercase();
    let mut from = 0;
    while let Some(rel) = lower[from..].find(word) {
        let at = from + rel;
        let mut window_end = (at + 48).min(lower.len());
        while !lower.is_char_boundary(window_end) {
            window_end -= 1;
        }
        if lower[..at].ends_with('-') {
            if let Some(key) = lower[at..window_end].find("private key") {
                let start = lower[..at].trim_end_matches('-').len();
                let key_end = at + key + "private key".len();
                let end = lower.len() - lower[key_end..].trim_start_matches('-').len();
                return Some((start, end));
            }
        }
        from = at + word.len();
    }
    None
}

fn redact_private_keys(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some((start, header_end)) = private_key_marker(rest, "begin") {
        out.push_str(&rest[..start]);
        out.push_str(PRIVATE_KEY_REDACTION);
        let tail = &rest[header_end..];
        match private_key_marker(tail, "end") {
            Some((_, end)) => rest = &tail[end..],
            None => return out,
        }
    }
    out.push_str(rest);
    out
}

pub fn mask_text(text: &str) -> String {
    let masked = crate::errors::mask_secrets(&redact_private_keys(text));
    redact_local_paths(&masked).0
}

fn mask_value(value: Value) -> Value {
    match value {
        Value::String(s) => Value::String(mask_text(&s)),
        Value::Array(items) => Value::Array(items.into_iter().map(mask_value).collect()),
        Value::Object(map) => Value::Object(map.into_iter().map(|(k, v)| (mask_text(&k), mask_value(v))).collect()),
        other => other,
    }
}

pub fn prepare_image(annotated_png: &[u8], geometry_json: &str) -> Result<PreparedImage, AppError> {
    let png = prepare_external_png(annotated_png, geometry_json)?;
    let geometry: Value = serde_json::from_str(geometry_json)
        .map_err(|e| AppError::new(ErrorCode::ImageInvalidOrTooLarge, format!("geometry: invalid JSON ({e})")))?;
    if !geometry.is_object() {
        return Err(AppError::new(ErrorCode::ImageInvalidOrTooLarge, "geometry: not an object"));
    }
    Ok(PreparedImage { png, geometry })
}

pub fn image_entry(png_path: &Path, image: PreparedImage) -> HandoffImage {
    HandoffImage {
        png_file: png_path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        png_size: image.png.len() as u64,
        png_sha256: sha256_hex(&image.png),
        geometry: image.geometry,
    }
}

fn is_safe_id(id: &str) -> bool {
    !id.is_empty() && safe_file_stem(id) == id
}

pub fn is_png_file_name(name: &str) -> bool {
    name.strip_suffix(".png").is_some_and(is_safe_id)
}

pub fn record_path(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("{id}{HANDOFF_SUFFIX}"))
}

pub fn referenced_png_files(record_bytes: &[u8]) -> Option<Vec<String>> {
    let value: Value = serde_json::from_slice(record_bytes).ok()?;
    let images = value.get("images")?.as_array()?;
    if images.is_empty() || images.len() > MAX_HANDOFF_IMAGES {
        return None;
    }
    images
        .iter()
        .map(|image| image.get("png_file")?.as_str().filter(|n| is_png_file_name(n)).map(String::from))
        .collect()
}

pub fn rfc3339_utc(time: SystemTime) -> String {
    let since = time.duration_since(UNIX_EPOCH).unwrap_or_default();
    let secs = since.as_secs();
    let rem = secs % 86_400;
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60,
        since.subsec_millis()
    )
}

pub fn write_record(
    _io: &IoGuard,
    dir: &Path,
    id: &str,
    mode0_text: &str,
    images: Vec<HandoffImage>,
) -> Result<PathBuf, AppError> {
    let invalid = |what: &str| AppError::new(ErrorCode::HandoffStorageFailed, format!("handoff record: {what}"));
    if !is_safe_id(id) {
        return Err(invalid("invalid id"));
    }
    if images.is_empty() || images.len() > MAX_HANDOFF_IMAGES {
        return Err(invalid("1 to 8 images required"));
    }
    if images.iter().any(|image| !is_png_file_name(&image.png_file)) {
        return Err(invalid("invalid png file name"));
    }
    let record = HandoffRecord {
        schema: HANDOFF_SCHEMA.to_string(),
        handoff_version: HANDOFF_VERSION,
        id: id.to_string(),
        created_at: rfc3339_utc(SystemTime::now()),
        mode0_text: mask_text(mode0_text),
        images: images
            .into_iter()
            .map(|image| HandoffImage { geometry: mask_value(image.geometry), ..image })
            .collect(),
    };
    let bytes = serde_json::to_vec_pretty(&record).map_err(|e| invalid(&format!("serialize error: {e}")))?;
    let path = record_path(dir, id);
    if let Err(e) = write_file_atomic(&path, &bytes) {
        let _ = fs::remove_file(&path);
        return Err(failure(e));
    }
    Ok(path)
}

pub fn finish_commit(
    io: &IoGuard,
    state: &AppState,
    dir: &Path,
    id: &str,
    mode0_text: &str,
    images: Vec<HandoffImage>,
) -> Result<Option<PathBuf>, AppError> {
    if !state.lock()?.settings.agent_handoff_enabled {
        return Ok(None);
    }
    write_record(io, dir, id, mode0_text, images).map(Some)
}

pub fn remove_records(_io: &IoGuard, dir: &Path) -> Result<usize, AppError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(AppError::new(ErrorCode::HandoffStorageFailed, format!("cannot list temp dir: {e}"))),
    };
    let mut removed = 0;
    let mut first_error = None;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let is_record = name.ends_with(HANDOFF_SUFFIX) || (name.starts_with('.') && name.contains(&format!("{HANDOFF_SUFFIX}.tmp-")));
        if !is_record {
            continue;
        }
        match fs::remove_file(entry.path()) {
            Ok(()) => removed += 1,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                first_error.get_or_insert(e);
            }
        }
    }
    match first_error {
        Some(e) => Err(AppError::new(ErrorCode::HandoffStorageFailed, format!("cannot remove handoff record: {e}"))),
        None => Ok(removed),
    }
}

pub fn set_enabled(state: &AppState, enabled: bool) -> Result<SettingsV1, AppError> {
    let (persisted, settings, temp_dir) = {
        let mut inner = state.lock()?;
        let previous = inner.settings.agent_handoff_enabled;
        inner.settings.agent_handoff_enabled = enabled;
        let persisted = crate::ipc::settings::persist(&inner);
        if persisted.is_err() && enabled {
            inner.settings.agent_handoff_enabled = previous;
        }
        (persisted, inner.settings.clone(), inner.temp_dir.clone())
    };
    if !enabled {
        remove_records(&io_lock(), &temp_dir)?;
    }
    persisted.map(|()| settings)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::TempCaptureStore;
    use image::{ImageEncoder, RgbaImage};
    use std::sync::Arc;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("draw2prompt_handoff_{tag}_{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn png(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
        let img = RgbaImage::from_fn(w, h, |_, _| image::Rgba(rgba));
        let mut out = Vec::new();
        image::codecs::png::PngEncoder::new(&mut out)
            .write_image(img.as_raw(), w, h, image::ExtendedColorType::Rgba8)
            .unwrap();
        out
    }

    fn geometry(memo: &str, global_memo: &str) -> String {
        serde_json::json!({
            "schema": "draw2prompt/geometry",
            "schema_version": 2,
            "capture_id": "cap_1",
            "frame": { "source": "screen", "width_px": 100, "height_px": 80, "crop_px": [20, 10, 40, 20], "export_px": [20, 10], "scale_factor": 2 },
            "shapes": [{ "id": "s1", "n": 1, "kind": "rect", "semantic": "target", "bbox": [10.0, 20.0, 30.0, 40.0], "memo": memo }],
            "redactions": [{ "id": "r1", "bbox": [0.0, 0.0, 50.0, 50.0] }],
            "global_memo": global_memo
        })
        .to_string()
    }

    struct Secrets {
        values: Vec<String>,
        text: String,
    }

    fn secrets() -> Secrets {
        let openai = format!("sk-proj-{}", "Q".repeat(30));
        let github = format!("ghp_{}", "W".repeat(30));
        let google = format!("AIza{}", "E".repeat(35));
        let aws = format!("AKIA{}", "R".repeat(16));
        let bearer = "tok9876543210abcdefgh".to_string();
        let kind = "RSA PRIVATE KEY";
        let unclosed = format!("-----BEGIN {kind}-----\nMIIunclosedbody\nZZunclosedtail");
        let cut_header = format!("-----BEGIN OPENSSH {}\nMIIcutheaderbody", "PRIVATE KEY");
        let win_path = format!("C:\\{}\\alice\\secret-notes.txt", "Users");
        let mac_path = format!("/{}/alice/private-dir/plan.md", "Users");
        let text = format!(
            "fix {openai} and key={google} with Bearer {bearer} ({github}) aws:{aws} see {win_path} or {mac_path} or ~/hidden-file.txt\n{unclosed}"
        );
        let cut = format!("also {cut_header}");
        Secrets {
            values: vec![
                "Q".repeat(30), "W".repeat(30), "E".repeat(35), "R".repeat(16), bearer,
                "MIIunclosedbody".into(), "ZZunclosedtail".into(), "MIIcutheaderbody".into(),
                "alice".into(), "secret-notes".into(), "private-dir".into(), "hidden-file".into(),
            ],
            text: format!("{text}\n{cut}"),
        }
    }

    fn write_one(dir: &Path, id: &str, mode0: &str, geometry_json: &str, annotated: &[u8]) -> Result<PathBuf, AppError> {
        let io = io_lock();
        let image = prepare_image(annotated, geometry_json)?;
        let png_path = TempCaptureStore::new(dir.to_path_buf()).save_annotated_png(id, &image.png)?;
        write_record(&io, dir, id, mode0, vec![image_entry(&png_path, image)])
    }

    fn records_in(dir: &Path) -> Vec<String> {
        fs::read_dir(dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| n.contains(HANDOFF_SUFFIX))
            .collect()
    }

    #[test]
    fn stored_record_masks_keys_paths_and_private_keys_in_every_string() {
        let dir = temp_dir("mask");
        let s = secrets();
        let mut geo: Value = serde_json::from_str(&geometry(&s.text, &s.text)).unwrap();
        geo["shapes"][0]["label"] = Value::String(s.text.clone());
        geo["extra"] = serde_json::json!({ "nested": [s.text.clone()], format!("sk-proj-{}", "Q".repeat(30)): 1 });
        let mode0 = format!(
            "drawprompt-format: 2\n[Reference Image] __TEMP_PNG_PATH__\n- 1) [target / rectangle] | memo: \"{}\"\n[Global Memo] {}\n[Execution Policy] confirm first",
            s.text, s.text
        );
        let path = write_one(&dir, "cap_mask", &mode0, &geo.to_string(), &png(20, 10, [200, 30, 30, 255])).unwrap();
        let raw = fs::read_to_string(&path).unwrap();
        for value in &s.values {
            assert!(!raw.contains(value.as_str()), "{value} leaked: {raw}");
        }
        assert!(!raw.contains("PRIVATE KEY-----") && !raw.contains("BEGIN"), "{raw}");
        assert!(!raw.contains(&dir.display().to_string()));
        let record: HandoffRecord = serde_json::from_str(&raw).unwrap();
        assert_eq!((record.schema.as_str(), record.handoff_version, record.id.as_str()), (HANDOFF_SCHEMA, 1, "cap_mask"));
        assert!(record.mode0_text.contains("[Reference Image] __TEMP_PNG_PATH__"));
        assert!(record.mode0_text.starts_with("drawprompt-format: 2\n"));
        assert!(record.mode0_text.contains("***REDACTED***") && record.mode0_text.contains("[local path removed]"));
        let g = &record.images[0].geometry;
        assert_eq!(g["shapes"][0]["n"], 1);
        assert_eq!(g["shapes"][0]["bbox"], serde_json::json!([10.0, 20.0, 30.0, 40.0]));
        assert_eq!(g["frame"]["export_px"], serde_json::json!([20, 10]));
        for memo in [&g["shapes"][0]["memo"], &g["global_memo"], &g["shapes"][0]["label"], &g["extra"]["nested"][0]] {
            let memo = memo.as_str().unwrap();
            assert!(memo.starts_with("fix ***REDACTED***"), "{memo}");
            assert!(memo.contains("***PRIVATE_KEY_REDACTED***"), "{memo}");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn mask_text_handles_cut_headers_and_keeps_plain_text() {
        let kind = "PRIVATE KEY";
        assert_eq!(mask_text(&format!("a\n-----BEGIN RSA {kind}\nbody")), "a\n***PRIVATE_KEY_REDACTED***");
        assert_eq!(mask_text(&format!("x ---begin ec {kind} y")), "x ***PRIVATE_KEY_REDACTED***");
        let plain = "move the button 10px right; begin with the header. private key rotation is unrelated";
        assert_eq!(mask_text(plain), plain);
        assert_eq!(mask_text("버튼을 begin 위치로 — 한국어 메모"), "버튼을 begin 위치로 — 한국어 메모");
        assert_eq!(mask_text("see https://example.com/home/docs"), "see https://example.com/home/docs");
        let pem = |body: &str| format!("-----BEGIN {kind}-----\n{body}\n-----END {kind}-----");
        assert_eq!(mask_text(&format!("a {} b {} c", pem("ONE"), pem("TWO"))), "a ***PRIVATE_KEY_REDACTED*** b ***PRIVATE_KEY_REDACTED*** c");
        let open_then_closed = format!("x -----BEGIN {kind}-----\nOPENBODY\ny {}", pem("TWO"));
        assert_eq!(mask_text(&open_then_closed), "x ***PRIVATE_KEY_REDACTED***");
        let twice_unclosed = format!("m1 -----BEGIN {kind}-----\nBODY1\nm2 -----BEGIN {kind}-----\nBODY2");
        assert_eq!(mask_text(&twice_unclosed), "m1 ***PRIVATE_KEY_REDACTED***");
    }

    #[test]
    fn png_hash_and_size_match_disk_and_redactions_are_rebaked() {
        let dir = temp_dir("hash");
        let path = write_one(&dir, "cap_hash", "t", &geometry("m", ""), &png(20, 10, [10, 200, 10, 255])).unwrap();
        let record: HandoffRecord = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let image = &record.images[0];
        assert_eq!(image.png_file, "cap_hash.png");
        let disk = fs::read(dir.join(&image.png_file)).unwrap();
        assert_eq!(image.png_size, disk.len() as u64);
        assert_eq!(image.png_sha256, sha256_hex(&disk));
        let decoded = image::load_from_memory(&disk).unwrap().to_rgba8();
        assert_eq!(decoded.dimensions(), (20, 10));
        assert_eq!(decoded.get_pixel(2, 2).0, [0, 0, 0, 255]);
        assert_eq!(decoded.get_pixel(15, 8).0, [10, 200, 10, 255]);

        let full_frame = png(100, 80, [1, 2, 3, 255]);
        assert!(prepare_image(&full_frame, &geometry("m", "")).is_err(), "frame-sized PNG must be refused");
        let no_redactions = geometry("m", "").replace(r#""redactions":[{"bbox":[0.0,0.0,50.0,50.0],"id":"r1"}],"#, "");
        assert!(!no_redactions.contains("redactions"));
        assert!(prepare_image(&png(20, 10, [1, 2, 3, 255]), &no_redactions).is_err());
        assert!(prepare_image(&png(20, 10, [1, 2, 3, 255]), "[1]").is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sha256_and_timestamps_match_known_values() {
        assert_eq!(sha256_hex(b""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(sha256_hex(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        let at = |secs: u64, millis: u64| UNIX_EPOCH + std::time::Duration::from_millis(secs * 1000 + millis);
        assert_eq!(rfc3339_utc(at(0, 0)), "1970-01-01T00:00:00.000Z");
        assert_eq!(rfc3339_utc(at(951_782_400, 5)), "2000-02-29T00:00:00.005Z");
        assert_eq!(rfc3339_utc(at(1_798_200_000, 123)), "2026-12-25T12:00:00.123Z");
        assert_eq!(rfc3339_utc(at(4_107_542_399, 999)), "2100-02-28T23:59:59.999Z");
    }

    #[test]
    fn record_format_accepts_one_to_eight_images_and_rejects_unsafe_names() {
        let dir = temp_dir("format");
        let io = io_lock();
        let entry = |name: &str| HandoffImage { png_file: name.into(), png_size: 1, png_sha256: "0".repeat(64), geometry: serde_json::json!({}) };
        let eight: Vec<_> = (0..8).map(|i| entry(&format!("cap_{i}.png"))).collect();
        let path = write_record(&io, &dir, "bundle_1", "t", eight.clone()).unwrap();
        assert_eq!(path.file_name().unwrap(), "bundle_1.handoff.json");
        let names = referenced_png_files(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(names, (0..8).map(|i| format!("cap_{i}.png")).collect::<Vec<_>>());
        let mut nine = eight.clone();
        nine.push(entry("cap_9.png"));
        for (id, images) in [
            ("bundle_1", vec![]),
            ("bundle_1", nine),
            ("../x", vec![entry("a.png")]),
            ("", vec![entry("a.png")]),
            ("a b", vec![entry("a.png")]),
            ("ok", vec![entry("../a.png")]),
            ("ok", vec![entry("a/b.png")]),
            ("ok", vec![entry("a.jpg")]),
            ("ok", vec![entry(".png")]),
        ] {
            assert_eq!(write_record(&io, &dir, id, "t", images).unwrap_err().code, ErrorCode::HandoffStorageFailed, "{id}");
        }
        assert_eq!(records_in(&dir), vec!["bundle_1.handoff.json".to_string()]);
        for bad in [&b"not json"[..], br#"{"images":[]}"#, br#"{"images":[{"png_file":"../x.png"}]}"#, br#"{"images":[{"png_file":"/abs/x.png"}]}"#, br#"{"images":{}}"#] {
            assert!(referenced_png_files(bad).is_none());
        }
        drop(io);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn records_are_replaced_atomically_without_temp_leftovers() {
        let dir = temp_dir("atomic");
        let g = geometry("m", "");
        write_one(&dir, "cap_a", "first", &g, &png(20, 10, [1, 1, 1, 255])).unwrap();
        let path = write_one(&dir, "cap_a", "second", &g, &png(20, 10, [9, 9, 9, 255])).unwrap();
        let record: HandoffRecord = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(record.mode0_text, "second");
        assert_eq!(record.images[0].png_sha256, sha256_hex(&fs::read(dir.join("cap_a.png")).unwrap()));
        let names: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        assert_eq!(names.len(), 2, "{names:?}");
        assert!(names.iter().all(|n| !n.contains(".tmp-")));

        fs::create_dir_all(dir.join("cap_b.handoff.json").join("child")).unwrap();
        let err = write_one(&dir, "cap_b", "x", &g, &png(20, 10, [1, 1, 1, 255])).unwrap_err();
        assert_eq!(err.code, ErrorCode::HandoffStorageFailed);
        assert!(fs::read_dir(&dir).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().contains(".tmp-")));
        let _ = fs::remove_dir_all(&dir);
    }

    fn app_state(dir: &Path) -> AppState {
        AppState::new(SettingsV1::default(), dir.join("settings.json"), dir.join("tmp"))
    }

    fn commit_like(state: &AppState, id: &str) -> Result<Option<PathBuf>, AppError> {
        let io = io_lock();
        let temp = state.lock()?.temp_dir.clone();
        let image = prepare_image(&png(20, 10, [5, 5, 5, 255]), &geometry("m", ""))?;
        let png_path = TempCaptureStore::new(temp.clone()).save_annotated_png(id, &image.png)?;
        finish_commit(&io, state, &temp, id, "t", vec![image_entry(&png_path, image)])
    }

    #[test]
    fn disabled_writes_no_record_and_turning_off_removes_records() {
        let dir = temp_dir("toggle");
        let state = app_state(&dir);
        let tmp = dir.join("tmp");
        assert!(!state.lock().unwrap().settings.agent_handoff_enabled);
        assert_eq!(commit_like(&state, "cap_off").unwrap(), None);
        assert!(records_in(&tmp).is_empty());

        assert!(set_enabled(&state, true).unwrap().agent_handoff_enabled);
        let on_disk: Value = serde_json::from_str(&fs::read_to_string(dir.join("settings.json")).unwrap()).unwrap();
        assert_eq!(on_disk["agent_handoff_enabled"], true);
        assert!(commit_like(&state, "cap_on1").unwrap().is_some());
        assert!(commit_like(&state, "cap_on2").unwrap().is_some());
        fs::write(tmp.join(".cap_x.handoff.json.tmp-abc"), b"{}").unwrap();
        assert_eq!(records_in(&tmp).len(), 3);

        assert!(!set_enabled(&state, false).unwrap().agent_handoff_enabled);
        assert!(records_in(&tmp).is_empty());
        assert!(tmp.join("cap_on1.png").is_file(), "PNGs follow the normal retention");
        let on_disk: Value = serde_json::from_str(&fs::read_to_string(dir.join("settings.json")).unwrap()).unwrap();
        assert_eq!(on_disk["agent_handoff_enabled"], false);
        assert_eq!(remove_records(&io_lock(), &dir.join("missing")).unwrap(), 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn enabling_is_not_applied_when_settings_cannot_be_persisted() {
        let dir = temp_dir("blocked");
        let state = app_state(&dir);
        state.lock().unwrap().settings_persist_blocked = Some(AppError::new(ErrorCode::SettingsNewerSchema, "newer"));
        assert_eq!(set_enabled(&state, true).unwrap_err().code, ErrorCode::SettingsNewerSchema);
        assert!(!state.lock().unwrap().settings.agent_handoff_enabled);
        assert_eq!(commit_like(&state, "cap_blocked").unwrap(), None);
        assert!(records_in(&dir.join("tmp")).is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn turning_off_while_copies_finish_never_leaves_a_record() {
        let dir = temp_dir("race");
        let state = Arc::new(app_state(&dir));
        let tmp = dir.join("tmp");
        for round in 0..15 {
            set_enabled(&state, true).unwrap();
            let writers: Vec<_> = (0..3)
                .map(|w| {
                    let state = state.clone();
                    std::thread::spawn(move || {
                        for i in 0..40 {
                            if commit_like(&state, &format!("cap_{round}_{w}_{i}")).unwrap().is_none() {
                                break;
                            }
                        }
                    })
                })
                .collect();
            std::thread::sleep(std::time::Duration::from_millis(3 + round));
            set_enabled(&state, false).unwrap();
            for writer in writers {
                writer.join().unwrap();
            }
            assert!(records_in(&tmp).is_empty(), "round {round}: {:?}", records_in(&tmp));
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_writes_keep_every_record_consistent_with_its_png() {
        let dir = temp_dir("concurrent");
        let workers: Vec<_> = (0..6u8)
            .map(|w| {
                let dir = dir.clone();
                std::thread::spawn(move || {
                    for i in 0..8u8 {
                        let g = geometry("m", "");
                        write_one(&dir, &format!("cap_own_{w}"), "t", &g, &png(20, 10, [w, i, 7, 255])).unwrap();
                        write_one(&dir, "cap_shared", "t", &g, &png(20, 10, [i, w, 9, 255])).unwrap();
                    }
                })
            })
            .collect();
        for worker in workers {
            worker.join().unwrap();
        }
        let names = records_in(&dir);
        assert_eq!(names.len(), 7, "{names:?}");
        for name in names {
            let record: HandoffRecord = serde_json::from_slice(&fs::read(dir.join(&name)).unwrap()).unwrap();
            let disk = fs::read(dir.join(&record.images[0].png_file)).unwrap();
            assert_eq!(record.images[0].png_sha256, sha256_hex(&disk), "{name}");
            assert_eq!(record.images[0].png_size, disk.len() as u64);
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
