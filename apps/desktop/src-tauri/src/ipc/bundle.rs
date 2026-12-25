use super::{guard, raw_body, report_handoff_error, unpack_binary_envelope, CommitResultPayload, ANY_UI};
use crate::bundle::{BundleItem, BundleSnapshot};
use crate::errors::{AppError, ErrorCode};
use crate::handoff::{self, IoGuard, PreparedImage};
use crate::platform;
use crate::providers::{self, external};
use crate::state::{AppState, AppStateInner};
use crate::storage::{safe_file_stem, OutputProfileId, TempCaptureStore};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::time::Instant;
use tauri::{AppHandle, State, WebviewWindow};

#[derive(Debug, Deserialize)]
struct AddBundleMeta {
    capture_id: String,
    geometry_json: String,
}

fn require_local_profile(inner: &AppStateInner) -> Result<(), AppError> {
    if inner.settings.active_profile != OutputProfileId::LocalCliAgent {
        return Err(AppError::new(
            ErrorCode::BundleUnavailable,
            "bundles are available only with the local CLI agent profile",
        ));
    }
    Ok(())
}

fn add_item(state: &AppState, meta: &AddBundleMeta, clean_png: &[u8], now: Instant) -> Result<BundleSnapshot, AppError> {
    {
        let inner = state.lock()?;
        require_local_profile(&inner)?;
        inner.require_active_frame(&meta.capture_id)?;
    }
    let image = handoff::prepare_image(clean_png, &meta.geometry_json)?;
    let item = BundleItem::new(&meta.capture_id, meta.geometry_json.clone(), image);
    let mut inner = state.lock()?;
    require_local_profile(&inner)?;
    inner.require_active_frame(&meta.capture_id)?;
    inner.bundle.add(item, now)
}

#[tauri::command]
pub fn add_to_bundle(
    window: WebviewWindow,
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<BundleSnapshot, AppError> {
    guard(&window, ANY_UI)?;
    let (meta, png_bytes): (AddBundleMeta, &[u8]) = unpack_binary_envelope(raw_body(&request)?)?;
    let clean_png = providers::reencode_clean_sdr_png(png_bytes)?;
    add_item(&state, &meta, &clean_png, Instant::now())
}

#[tauri::command]
pub fn get_bundle(window: WebviewWindow, state: State<'_, AppState>) -> Result<Option<BundleSnapshot>, AppError> {
    guard(&window, ANY_UI)?;
    Ok(state.lock()?.bundle.snapshot(Instant::now()))
}

#[tauri::command]
pub fn move_bundle_item(
    window: WebviewWindow,
    state: State<'_, AppState>,
    item_id: String,
    to_index: usize,
) -> Result<Option<BundleSnapshot>, AppError> {
    guard(&window, ANY_UI)?;
    state.lock()?.bundle.move_item(&item_id, to_index, Instant::now())
}

#[tauri::command]
pub fn remove_bundle_item(
    window: WebviewWindow,
    state: State<'_, AppState>,
    item_id: String,
) -> Result<Option<BundleSnapshot>, AppError> {
    guard(&window, ANY_UI)?;
    state.lock()?.bundle.remove_item(&item_id, Instant::now())
}

#[tauri::command]
pub fn clear_bundle(window: WebviewWindow, state: State<'_, AppState>) -> Result<(), AppError> {
    guard(&window, ANY_UI)?;
    state.lock()?.bundle.clear();
    Ok(())
}

struct BundleFiles {
    id: String,
    temp_dir: PathBuf,
    text: String,
    paths: Vec<PathBuf>,
    images: Vec<PreparedImage>,
}

fn save_bundle_files(
    _io: &IoGuard,
    state: &AppState,
    bundle_id: &str,
    item_ids: &[String],
    bundle_text: &str,
    now: Instant,
) -> Result<BundleFiles, AppError> {
    let (images, temp_dir, wsl) = {
        let mut inner = state.lock()?;
        require_local_profile(&inner)?;
        let images = inner.bundle.copy_items(bundle_id, item_ids, now)?;
        (images, inner.temp_dir.clone(), inner.settings.wsl_path_conversion)
    };
    let id = safe_file_stem(bundle_id);
    let store = TempCaptureStore::new(temp_dir.clone());
    let paths = images
        .iter()
        .enumerate()
        .map(|(i, image)| store.save_annotated_png(&format!("{id}_{}", i + 1), &image.png))
        .collect::<Result<Vec<_>, _>>()?;
    let refs: Vec<&Path> = paths.iter().map(PathBuf::as_path).collect();
    let text = external::fill_bundle_paths(bundle_text, &refs, wsl);
    Ok(BundleFiles { id, temp_dir, text, paths, images })
}

fn record_bundle_copy(
    io: &IoGuard,
    state: &AppState,
    bundle_id: &str,
    item_ids: &[String],
    bundle_text: &str,
    files: BundleFiles,
) -> Result<Option<PathBuf>, AppError> {
    state.lock()?.bundle.finish_copy(bundle_id, item_ids);
    let images = files.paths.iter().zip(files.images).map(|(path, image)| handoff::image_entry(path, image)).collect();
    handoff::finish_commit(io, state, &files.temp_dir, &files.id, bundle_text, images)
}

#[tauri::command]
pub fn commit_bundle_copy(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    bundle_id: String,
    item_ids: Vec<String>,
    bundle_text: String,
) -> Result<CommitResultPayload, AppError> {
    guard(&window, ANY_UI)?;
    let io = handoff::io_lock();
    let files = save_bundle_files(&io, &state, &bundle_id, &item_ids, &bundle_text, Instant::now())?;
    platform::write_clipboard_text(&files.text)?;
    let handoff_error = record_bundle_copy(&io, &state, &bundle_id, &item_ids, &bundle_text, files)
        .err()
        .map(handoff::failure);
    drop(io);
    report_handoff_error(&window, &app, handoff_error.as_ref());
    Ok(CommitResultPayload { temp_png_path: None, clipboard_written: true, clipboard_conflict: false, handoff_error })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::handoff::HandoffRecord;
    use crate::lifecycle;
    use crate::state::{SessionStatus, StoredFrame};
    use std::sync::Arc;

    fn fixture(tag: &str, enabled: bool) -> (PathBuf, AppState) {
        let dir = std::env::temp_dir().join(format!("draw2prompt_bundle_{tag}_{}", uuid::Uuid::new_v4().simple()));
        let mut settings = crate::storage::SettingsV1::default();
        settings.agent_handoff_enabled = enabled;
        (dir.clone(), AppState::new(settings, dir.join("settings.json"), dir.join("tmp")))
    }

    fn open_frame(state: &AppState) -> String {
        let mut inner = state.lock().unwrap();
        if !inner.status.is_resting() {
            inner.transition(SessionStatus::Cancelled).unwrap();
        }
        let (generation, session_id) = inner.begin_new_session(SessionStatus::Annotating).unwrap();
        let meta = lifecycle::new_frame_meta(session_id, generation, "screen", 100, 80, (0, 0), Some(2.0), Vec::new());
        let id = meta.capture_id.clone();
        inner.frames.clear();
        inner.frames.insert(meta.frame_token.clone(), StoredFrame { meta, rgba: Arc::new(vec![0; 100 * 80 * 4]) });
        id
    }

    fn meta(capture_id: &str, memo: &str) -> AddBundleMeta {
        AddBundleMeta {
            capture_id: capture_id.to_string(),
            geometry_json: format!(
                r#"{{"frame":{{"source":"screen","width_px":100,"height_px":80,"crop_px":[10,10,20,10]}},"shapes":[{{"n":1,"memo":"{memo}"}}],"redactions":[{{"id":"r1","bbox":[0,0,50,50]}}],"global_memo":"{memo}"}}"#
            ),
        }
    }

    fn png(rgba: [u8; 4]) -> Vec<u8> {
        use image::ImageEncoder;
        let img = image::RgbaImage::from_fn(20, 10, |_, _| image::Rgba(rgba));
        let mut out = Vec::new();
        image::codecs::png::PngEncoder::new(&mut out)
            .write_image(img.as_raw(), 20, 10, image::ExtendedColorType::Rgba8)
            .unwrap();
        providers::reencode_clean_sdr_png(&out).unwrap()
    }

    fn files_in(dir: &Path) -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
        let mut out: Vec<_> = entries.map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        out.sort();
        out
    }

    fn bundle_text(count: usize, secret: &str) -> String {
        let sections: Vec<String> = (1..=count)
            .map(|i| format!("=== image {i}/{count} === {}\n- {i}-1) memo {secret}", external::bundle_png_placeholder(i)))
            .collect();
        format!("drawprompt-bundle: 1\n{}", sections.join("\n"))
    }

    fn item_ids(snapshot: &BundleSnapshot) -> Vec<String> {
        snapshot.items.iter().map(|i| i.item_id.clone()).collect()
    }

    #[test]
    fn adding_keeps_the_current_edit_and_writes_nothing_to_disk() {
        let (dir, state) = fixture("add", true);
        let capture_id = open_frame(&state);
        let snapshot = add_item(&state, &meta(&capture_id, "m"), &png([90, 120, 200, 255]), Instant::now()).unwrap();
        assert_eq!(snapshot.items.len(), 1);
        assert_eq!(snapshot.items[0].capture_id, capture_id);
        let inner = state.lock().unwrap();
        assert_eq!(inner.status, SessionStatus::Annotating);
        assert_eq!(inner.frames.len(), 1);
        inner.require_active_frame(&capture_id).unwrap();
        drop(inner);
        assert!(files_in(&dir.join("tmp")).is_empty());
        let again = add_item(&state, &meta(&capture_id, "m2"), &png([90, 120, 200, 255]), Instant::now()).unwrap();
        assert_eq!(item_ids(&again).len(), 1, "repeated adds of one capture replace it");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_the_active_capture_on_the_local_profile_can_be_added() {
        let (dir, state) = fixture("refuse", false);
        let capture_id = open_frame(&state);
        assert_eq!(add_item(&state, &meta("cap_other", "m"), &png([1, 1, 1, 255]), Instant::now()).unwrap_err().code, ErrorCode::SessionExpired);
        let mut no_redactions = meta(&capture_id, "m");
        no_redactions.geometry_json = no_redactions.geometry_json.replace(r#""redactions":[{"id":"r1","bbox":[0,0,50,50]}],"#, "");
        assert!(add_item(&state, &no_redactions, &png([1, 1, 1, 255]), Instant::now()).is_err());
        for profile in [OutputProfileId::GuiWebVlm, OutputProfileId::VideoImageTool] {
            state.lock().unwrap().settings.active_profile = profile;
            let err = add_item(&state, &meta(&capture_id, "m"), &png([1, 1, 1, 255]), Instant::now()).unwrap_err();
            assert_eq!(err.code, ErrorCode::BundleUnavailable);
        }
        assert!(state.lock().unwrap().bundle.snapshot(Instant::now()).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn cancel_right_after_adding_still_copies_ordered_redacted_images_and_one_masked_record() {
        let (dir, state) = fixture("copy", true);
        let secret = format!("ghp_{}", "K".repeat(30));
        let first = open_frame(&state);
        add_item(&state, &meta(&first, &secret), &png([90, 120, 200, 255]), Instant::now()).unwrap();
        state.lock().unwrap().cancel_session(Some("{}".into())).unwrap();
        let second = open_frame(&state);
        let snapshot = add_item(&state, &meta(&second, &secret), &png([10, 200, 10, 255]), Instant::now()).unwrap();
        state.lock().unwrap().cancel_session(None).unwrap();
        let ids = item_ids(&snapshot);
        let text = bundle_text(2, &secret);

        let io = handoff::io_lock();
        let files = save_bundle_files(&io, &state, &snapshot.bundle_id, &ids, &text, Instant::now()).unwrap();
        let tmp = dir.join("tmp");
        let names = [format!("{}_1.png", snapshot.bundle_id), format!("{}_2.png", snapshot.bundle_id)];
        assert_eq!(files_in(&tmp), names);
        assert!(!files.text.contains("__TEMP_PNG_PATH_"), "{}", files.text);
        let first_at = files.text.find(&tmp.join(&names[0]).display().to_string()).unwrap();
        let second_at = files.text.find(&tmp.join(&names[1]).display().to_string()).unwrap();
        assert!(first_at < second_at);
        let record = record_bundle_copy(&io, &state, &snapshot.bundle_id, &ids, &text, files).unwrap().unwrap();
        drop(io);

        assert!(state.lock().unwrap().bundle.snapshot(Instant::now()).is_none());
        let raw = std::fs::read_to_string(&record).unwrap();
        assert!(!raw.contains(&"K".repeat(30)), "{raw}");
        assert!(!raw.contains(&tmp.display().to_string()));
        let parsed: HandoffRecord = serde_json::from_str(&raw).unwrap();
        assert_eq!((parsed.handoff_version, parsed.id.as_str()), (1, snapshot.bundle_id.as_str()));
        assert_eq!(parsed.images.iter().map(|i| i.png_file.clone()).collect::<Vec<_>>(), names);
        assert!(parsed.mode0_text.contains("__TEMP_PNG_PATH_1__") && parsed.mode0_text.contains("__TEMP_PNG_PATH_2__"));
        for (name, colour) in names.iter().zip([[90, 120, 200, 255], [10, 200, 10, 255]]) {
            let decoded = image::load_from_memory(&std::fs::read(tmp.join(name)).unwrap()).unwrap().to_rgba8();
            assert_eq!(decoded.get_pixel(1, 1).0, [0, 0, 0, 255]);
            assert_eq!(decoded.get_pixel(18, 8).0, colour);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn changed_or_disabled_copies_keep_the_bundle_and_write_no_record() {
        let (dir, state) = fixture("stale", false);
        let capture_id = open_frame(&state);
        let snapshot = add_item(&state, &meta(&capture_id, "m"), &png([1, 2, 3, 255]), Instant::now()).unwrap();
        let ids = item_ids(&snapshot);
        let io = handoff::io_lock();
        let stale = save_bundle_files(&io, &state, "bnd_other", &ids, "t", Instant::now()).err().unwrap();
        assert_eq!(stale.code, ErrorCode::BundleUnavailable);
        state.lock().unwrap().settings.active_profile = OutputProfileId::GuiWebVlm;
        assert_eq!(save_bundle_files(&io, &state, &snapshot.bundle_id, &ids, "t", Instant::now()).err().unwrap().code, ErrorCode::BundleUnavailable);
        assert!(files_in(&dir.join("tmp")).is_empty());
        state.lock().unwrap().settings.active_profile = OutputProfileId::LocalCliAgent;
        let files = save_bundle_files(&io, &state, &snapshot.bundle_id, &ids, &bundle_text(1, "m"), Instant::now()).unwrap();
        assert_eq!(record_bundle_copy(&io, &state, &snapshot.bundle_id, &ids, "t", files).unwrap(), None);
        drop(io);
        assert_eq!(files_in(&dir.join("tmp")), [format!("{}_1.png", snapshot.bundle_id)]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_new_app_state_starts_without_a_bundle() {
        let (dir, state) = fixture("restart", true);
        let capture_id = open_frame(&state);
        add_item(&state, &meta(&capture_id, "m"), &png([1, 2, 3, 255]), Instant::now()).unwrap();
        drop(state);
        let (_, restarted) = fixture("restart", true);
        assert!(restarted.lock().unwrap().bundle.snapshot(Instant::now()).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
