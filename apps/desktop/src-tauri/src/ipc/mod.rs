use crate::errors::{AppError, ErrorCode};
use crate::platform;
use crate::providers::{self, FastDiagnoseReport};
use crate::state::{
    AppState, CaptureFrameMeta, LastResultEntry, LastResultSummary, SessionStateSnapshot,
    SessionStatus, StoredFrame,
};
use crate::storage::{
    save_secret_to_keyring, save_settings_atomic, AgentHostId, DefaultEnterBackend, SettingsV1,
    TempCaptureStore,
};
use serde::{Deserialize, Serialize};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};
use ts_rs::TS;

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct CommitResultPayload {
    pub temp_png_path: Option<String>,
    pub clipboard_written: bool,
    pub clipboard_conflict: bool,
}

#[tauri::command]
pub fn get_session_state(state: State<'_, AppState>) -> Result<SessionStateSnapshot, AppError> {
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
    let has_last = AppState::get_valid_last_result(&mut inner).is_some();
    Ok(SessionStateSnapshot {
        status: inner.status,
        session_id: inner.session_id.clone(),
        generation: inner.generation,
        has_last_result: has_last,
        active_error: inner.active_error.clone(),
    })
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<SettingsV1, AppError> {
    let inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::SettingsNewerSchema, "state lock poisoned"))?;
    Ok(inner.settings.clone())
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    mut next: SettingsV1,
) -> Result<SettingsV1, AppError> {
    // Enforce 3-tier gate before allowing Mode 1 or Mode 2 as default Enter backend.
    match next.default_enter_backend {
        DefaultEnterBackend::Mode0 => {}
        DefaultEnterBackend::Mode1 => {
            let fp = providers::compute_verification_fingerprint(
                &next.mode1.endpoint_url,
                "mode1",
                &next.mode1.model_id,
                &next.mode1.verification.user_consent.policy_revision,
            );
            if !providers::can_enable_as_default_enter(&next.mode1.verification, &fp) {
                next.default_enter_backend = DefaultEnterBackend::Mode0;
                return Err(AppError::new(
                    ErrorCode::CliUnverified,
                    "Mode 1 must complete verification and consent before setting as default Enter",
                ));
            }
        }
        DefaultEnterBackend::Mode2 => {
            let key = serde_json::to_string(&next.mode2.active_cli)
                .unwrap_or_default()
                .trim_matches('"')
                .to_string();
            let cli_st = next.mode2.cli_states.get(&key);
            let eligible = cli_st
                .map(|st| {
                    let fp = providers::compute_verification_fingerprint(
                        st.detected_binary_path.as_deref().unwrap_or(""),
                        st.detected_cli_version.as_deref().unwrap_or(""),
                        &next.mode2.model_id,
                        &st.user_consent.policy_revision,
                    );
                    providers::can_enable_as_default_enter(st, &fp)
                })
                .unwrap_or(false);
            if !eligible {
                next.default_enter_backend = DefaultEnterBackend::Mode0;
                return Err(AppError::new(
                    ErrorCode::CliUnverified,
                    "Mode 2 CLI must pass adapter_support + connection_status + user_consent before setting as default Enter",
                ));
            }
        }
    }

    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::SettingsNewerSchema, "state lock poisoned"))?;
    save_settings_atomic(&inner.settings_path, &next)?;
    inner.settings = next.clone();
    Ok(next)
}

#[tauri::command]
pub fn save_mode1_api_key(api_key: String) -> Result<(), AppError> {
    if api_key.trim().is_empty() {
        return Err(AppError::new(
            ErrorCode::MissingCredential,
            "API key cannot be empty",
        ));
    }
    save_secret_to_keyring("mode1_api_key", api_key.trim())
}

#[tauri::command]
pub fn start_monitor_capture(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<CaptureFrameMeta, AppError> {
    // Ensure overlay is hidden before capturing so we never capture our own window.
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }

    let captured = platform::capture_monitor_at_cursor()?;
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ScreenPermissionDenied, "state lock poisoned"))?;

    inner.generation += 1;
    let session_id = format!("sess_{}", uuid::Uuid::new_v4().simple());
    let capture_id = format!("cap_{}", uuid::Uuid::new_v4().simple());
    let frame_token = uuid::Uuid::new_v4().simple().to_string();

    let meta = CaptureFrameMeta {
        session_id: session_id.clone(),
        generation: inner.generation,
        capture_id: capture_id.clone(),
        frame_token: frame_token.clone(),
        source: "screen".to_string(),
        width_px: captured.width_px,
        height_px: captured.height_px,
        origin_x: captured.origin_x,
        origin_y: captured.origin_y,
        scale_factor: Some(captured.scale_factor),
        windows: captured.windows,
    };

    // Keep only current session frame in memory to bound RAM footprint.
    inner.frames.clear();
    inner.frames.insert(
        frame_token,
        StoredFrame {
            meta: meta.clone(),
            rgba: captured.rgba,
        },
    );
    inner.session_id = Some(session_id);
    inner.status = SessionStatus::SelectingRegion;
    inner.active_error = None;

    Ok(meta)
}

/// Binary IPC path (`tauri::ipc::Response`) returning raw RGBA bytes without JSON serialization.
#[tauri::command]
pub fn get_frame_rgba_binary(
    state: State<'_, AppState>,
    frame_token: String,
) -> Result<tauri::ipc::Response, AppError> {
    let inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ImageInvalidOrTooLarge, "state lock poisoned"))?;
    let frame = inner.frames.get(&frame_token).ok_or_else(|| {
        AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            "frame token expired or unknown",
        )
    })?;
    Ok(tauri::ipc::Response::new(frame.rgba.clone()))
}

#[tauri::command]
pub fn open_clipboard_image_session(
    state: State<'_, AppState>,
) -> Result<CaptureFrameMeta, AppError> {
    let (w, h, rgba) = platform::read_clipboard_image()?;
    if w == 0 || h == 0 || (w as u64 * h as u64) > 33_177_600 {
        return Err(AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            "clipboard image exceeds 8K pixel safety limit",
        ));
    }
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
    inner.generation += 1;
    let session_id = format!("sess_{}", uuid::Uuid::new_v4().simple());
    let capture_id = format!("cap_{}", uuid::Uuid::new_v4().simple());
    let frame_token = uuid::Uuid::new_v4().simple().to_string();

    let meta = CaptureFrameMeta {
        session_id: session_id.clone(),
        generation: inner.generation,
        capture_id,
        frame_token: frame_token.clone(),
        source: "clipboard".to_string(),
        width_px: w,
        height_px: h,
        origin_x: 0,
        origin_y: 0,
        scale_factor: None,
        windows: Vec::new(),
    };
    inner.frames.clear();
    inner.frames.insert(
        frame_token,
        StoredFrame {
            meta: meta.clone(),
            rgba,
        },
    );
    inner.session_id = Some(session_id);
    inner.status = SessionStatus::Annotating;
    Ok(meta)
}

#[tauri::command]
pub fn commit_mode0_copy(
    state: State<'_, AppState>,
    capture_id: String,
    mode0_text: String,
    geometry_json: String,
    png_bytes: Vec<u8>,
    copy_mode: String,
    save_temp_file: bool,
) -> Result<CommitResultPayload, AppError> {
    let clean_png = providers::reencode_clean_sdr_png(&png_bytes)?;

    let temp_dir = {
        let inner = state
            .inner
            .lock()
            .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
        inner.temp_dir.clone()
    };

    let temp_png_path = if save_temp_file {
        let store = TempCaptureStore::new(temp_dir);
        let p = store.save_annotated_png(&capture_id, &clean_png)?;
        Some(p)
    } else {
        None
    };

    let final_text = if let Some(ref p) = temp_png_path {
        mode0_text.replace("__TEMP_PNG_PATH__", &p.display().to_string())
    } else {
        mode0_text
    };

    if copy_mode == "image" {
        platform::write_clipboard_png(&clean_png)?;
    } else {
        platform::write_clipboard_text(&final_text)?;
    }

    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
    inner.last_result = Some(LastResultEntry {
        capture_id,
        mode0_text: final_text,
        analysis_text: None,
        geometry_json,
        png_bytes: clean_png,
        temp_png_path: temp_png_path.clone(),
        created_at: Instant::now(),
    });
    inner.status = SessionStatus::Complete;
    inner.frames.clear();

    Ok(CommitResultPayload {
        temp_png_path: temp_png_path.map(|p| p.display().to_string()),
        clipboard_written: true,
        clipboard_conflict: false,
    })
}

#[tauri::command]
pub fn get_last_result_summary(
    state: State<'_, AppState>,
) -> Result<Option<LastResultSummary>, AppError> {
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
    Ok(AppState::get_valid_last_result(&mut inner).map(|r| LastResultSummary {
        capture_id: r.capture_id.clone(),
        mode0_text: r.mode0_text.clone(),
        analysis_text: r.analysis_text.clone(),
        geometry_json: r.geometry_json.clone(),
        temp_png_path: r.temp_png_path.as_ref().map(|p| p.display().to_string()),
        age_seconds: r.created_at.elapsed().as_secs(),
    }))
}

#[tauri::command]
pub fn recopy_last_result(state: State<'_, AppState>, as_image: bool) -> Result<(), AppError> {
    let (png, text) = {
        let mut inner = state
            .inner
            .lock()
            .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
        let entry = AppState::get_valid_last_result(&mut inner).ok_or_else(|| {
            AppError::new(
                ErrorCode::ProviderCancelled,
                "no recent result in memory (expired after 5 minutes)",
            )
        })?;
        (
            entry.png_bytes.clone(),
            entry
                .analysis_text
                .clone()
                .unwrap_or_else(|| entry.mode0_text.clone()),
        )
    };

    if as_image {
        platform::write_clipboard_png(&png)
    } else {
        platform::write_clipboard_text(&text)
    }
}

#[tauri::command]
pub fn cancel_current_session(app: AppHandle, state: State<'_, AppState>) -> Result<(), AppError> {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }
    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ProviderCancelled, "state lock poisoned"))?;
    inner.generation += 1;
    inner.status = SessionStatus::Cancelled;
    inner.frames.clear();
    Ok(())
}

#[tauri::command]
pub fn diagnose_cli_fast(host: AgentHostId) -> FastDiagnoseReport {
    providers::diagnose_cli_fast(host)
}

#[tauri::command]
pub async fn run_mode1_background_analysis(
    app: AppHandle,
    state: State<'_, AppState>,
    capture_id: String,
    mode0_text: String,
    geometry_json: String,
    png_bytes: Vec<u8>,
) -> Result<CommitResultPayload, AppError> {
    // Close overlay immediately while external analysis runs in the background.
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }

    let (gen_at_start, mode1_cfg, clip_seq_start) = {
        let mut inner = state
            .inner
            .lock()
            .map_err(|_| AppError::new(ErrorCode::ProviderCancelled, "state lock poisoned"))?;
        inner.status = SessionStatus::AnalyzingBg;
        let seq = platform::get_clipboard_sequence();
        inner.analysis_start_clip_seq = seq;
        (inner.generation, inner.settings.mode1.clone(), seq)
    };

    let clean_png = providers::reencode_clean_sdr_png(&png_bytes)?;
    let combined = providers::run_mode1_analysis(&mode1_cfg, &clean_png, &mode0_text).await?;

    // Check cancellation / generation mismatch and external clipboard conflict.
    let clip_seq_now = platform::get_clipboard_sequence();
    let clip_changed = clip_seq_start.is_some() && clip_seq_start != clip_seq_now;

    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ProviderCancelled, "state lock poisoned"))?;
    if inner.generation != gen_at_start {
        return Err(AppError::new(
            ErrorCode::ProviderCancelled,
            "analysis result discarded because session was cancelled or superseded",
        ));
    }

    inner.last_result = Some(LastResultEntry {
        capture_id,
        mode0_text,
        analysis_text: Some(combined.clone()),
        geometry_json,
        png_bytes: clean_png,
        temp_png_path: None,
        created_at: Instant::now(),
    });

    if clip_changed {
        inner.status = SessionStatus::ClipboardConflict;
        return Ok(CommitResultPayload {
            temp_png_path: None,
            clipboard_written: false,
            clipboard_conflict: true,
        });
    }

    drop(inner);
    platform::write_clipboard_text(&combined)?;

    let mut inner2 = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
    inner2.status = SessionStatus::Complete;
    Ok(CommitResultPayload {
        temp_png_path: None,
        clipboard_written: true,
        clipboard_conflict: false,
    })
}

#[tauri::command]
pub fn record_user_consent_timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Decodes a validated still image (PNG/JPEG/WebP/BMP, max 8K pixels) into the in-memory frame store.
#[tauri::command]
pub fn open_still_image_bytes(
    state: State<'_, AppState>,
    bytes: Vec<u8>,
) -> Result<CaptureFrameMeta, AppError> {
    if bytes.is_empty() || bytes.len() > 50 * 1024 * 1024 {
        return Err(AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            "image exceeds 50MB input limit or is empty",
        ));
    }
    let decoded = image::load_from_memory(&bytes)
        .map_err(|e| {
            AppError::new(
                ErrorCode::ImageInvalidOrTooLarge,
                format!("unsupported or corrupted still image: {e}"),
            )
        })?
        .to_rgba8();
    let (w, h) = decoded.dimensions();
    if w == 0 || h == 0 || (w as u64 * h as u64) > 33_177_600 {
        return Err(AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            "image exceeds 8K pixel safety limit",
        ));
    }

    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ImageInvalidOrTooLarge, "state lock poisoned"))?;
    inner.generation += 1;
    let session_id = format!("sess_{}", uuid::Uuid::new_v4().simple());
    let capture_id = format!("cap_{}", uuid::Uuid::new_v4().simple());
    let frame_token = uuid::Uuid::new_v4().simple().to_string();

    let meta = CaptureFrameMeta {
        session_id: session_id.clone(),
        generation: inner.generation,
        capture_id,
        frame_token: frame_token.clone(),
        source: "file".to_string(),
        width_px: w,
        height_px: h,
        origin_x: 0,
        origin_y: 0,
        scale_factor: None,
        windows: Vec::new(),
    };
    inner.frames.clear();
    inner.frames.insert(
        frame_token,
        StoredFrame {
            meta: meta.clone(),
            rgba: decoded.into_raw(),
        },
    );
    inner.session_id = Some(session_id);
    inner.status = SessionStatus::Annotating;
    Ok(meta)
}

#[tauri::command]
pub async fn run_mode2_background_analysis(
    app: AppHandle,
    state: State<'_, AppState>,
    capture_id: String,
    mode0_text: String,
    geometry_json: String,
    png_bytes: Vec<u8>,
) -> Result<CommitResultPayload, AppError> {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }

    let (gen_at_start, host, model_id, timeout_ms, clip_seq_start) = {
        let mut inner = state
            .inner
            .lock()
            .map_err(|_| AppError::new(ErrorCode::ProviderCancelled, "state lock poisoned"))?;
        inner.status = SessionStatus::AnalyzingBg;
        let seq = platform::get_clipboard_sequence();
        inner.analysis_start_clip_seq = seq;
        (
            inner.generation,
            inner.settings.mode2.active_cli,
            inner.settings.mode2.model_id.clone(),
            inner.settings.mode2.timeout_ms,
            seq,
        )
    };

    let clean_png = providers::reencode_clean_sdr_png(&png_bytes)?;
    let mode0_clone = mode0_text.clone();
    let combined = tokio::task::spawn_blocking(move || {
        providers::run_mode2_cli_analysis(host, &model_id, timeout_ms, &clean_png, &mode0_clone)
    })
    .await
    .map_err(|e| AppError::new(ErrorCode::ProcessCleanupFailed, format!("join error: {e}")))??;

    let clip_seq_now = platform::get_clipboard_sequence();
    let clip_changed = clip_seq_start.is_some() && clip_seq_start != clip_seq_now;

    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ProviderCancelled, "state lock poisoned"))?;
    if inner.generation != gen_at_start {
        return Err(AppError::new(
            ErrorCode::ProviderCancelled,
            "CLI analysis discarded because session was cancelled or superseded",
        ));
    }

    let clean_for_cache = providers::reencode_clean_sdr_png(&png_bytes)?;
    inner.last_result = Some(LastResultEntry {
        capture_id,
        mode0_text,
        analysis_text: Some(combined.clone()),
        geometry_json,
        png_bytes: clean_for_cache,
        temp_png_path: None,
        created_at: Instant::now(),
    });

    if clip_changed {
        inner.status = SessionStatus::ClipboardConflict;
        return Ok(CommitResultPayload {
            temp_png_path: None,
            clipboard_written: false,
            clipboard_conflict: true,
        });
    }

    drop(inner);
    platform::write_clipboard_text(&combined)?;

    let mut inner2 = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::ClipboardBusy, "state lock poisoned"))?;
    inner2.status = SessionStatus::Complete;
    Ok(CommitResultPayload {
        temp_png_path: None,
        clipboard_written: true,
        clipboard_conflict: false,
    })
}

#[tauri::command]
pub fn update_global_shortcut(
    app: AppHandle,
    state: State<'_, AppState>,
    new_shortcut: String,
) -> Result<SettingsV1, AppError> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;

    let old_shortcut = {
        let inner = state
            .inner
            .lock()
            .map_err(|_| AppError::new(ErrorCode::HotkeyConflict, "state lock poisoned"))?;
        inner.settings.global_shortcut.clone()
    };

    if old_shortcut == new_shortcut {
        let inner = state
            .inner
            .lock()
            .map_err(|_| AppError::new(ErrorCode::HotkeyConflict, "state lock poisoned"))?;
        return Ok(inner.settings.clone());
    }

    let mgr = app.global_shortcut();
    let _ = mgr.unregister(old_shortcut.as_str());
    if let Err(e) = mgr.register(new_shortcut.as_str()) {
        // Restore previous working shortcut on conflict
        let _ = mgr.register(old_shortcut.as_str());
        return Err(AppError::new(
            ErrorCode::HotkeyConflict,
            format!("shortcut '{}' conflict: {e}", new_shortcut),
        ));
    }

    let mut inner = state
        .inner
        .lock()
        .map_err(|_| AppError::new(ErrorCode::HotkeyConflict, "state lock poisoned"))?;
    inner.settings.global_shortcut = new_shortcut;
    let updated = inner.settings.clone();
    save_settings_atomic(&inner.settings_path, &updated)?;
    Ok(updated)
}
