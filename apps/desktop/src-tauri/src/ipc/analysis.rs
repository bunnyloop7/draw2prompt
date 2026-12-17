//! Mode 1 / Mode 2 background analysis: gate check, external payload sanitization (no local
//! paths, no `__TEMP_PNG_PATH__`, crop + redaction re-encode), progress events with elapsed time,
//! generation-checked results, cancellation (process tree kill), and clipboard-conflict hold.

use super::settings::{mode1_gate, mode2_gate};
use super::{guard, raw_body, unpack_binary_envelope, ANY_UI};
use crate::errors::{AppError, ErrorCode};
use crate::lifecycle::EVT_ANALYSIS_PROGRESS;
use crate::platform;
use crate::providers::cli::{self, CliRun};
use crate::providers::{self, external, mode1};
use crate::state::{AnalysisBackend, AnalysisJob, AnalysisProgress, AnalysisStage, AppState, LastResultEntry, SessionStatus};
use crate::storage::{AdapterSupportTier, AgentHostId, DefaultEnterBackend, OutputProfileId, SettingsV1, TempCaptureStore};
use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use ts_rs::TS;

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct AnalysisRequest {
    pub capture_id: String,
    pub backend: AnalysisBackend,
    /// Mode 2 CLI; defaults to `settings.mode2.active_cli`.
    pub host: Option<AgentHostId>,
    /// Mode 0 clipboard text (may contain `__TEMP_PNG_PATH__`, substituted only locally).
    pub mode0_text: String,
    /// `formatMode0Output(..., { purpose: "external" })`; derived from `mode0_text` when absent.
    /// Sanitized again in Rust either way.
    pub external_text: Option<String>,
    pub geometry_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct AnalysisOutcome {
    pub session_id: String,
    #[ts(type = "number")]
    pub generation: u64,
    pub stage: AnalysisStage,
    pub status: SessionStatus,
    /// Final clipboard text (local path substituted) when produced.
    pub final_text: Option<String>,
    pub temp_png_path: Option<String>,
    pub clipboard_written: bool,
    pub clipboard_conflict: bool,
    /// The result belonged to an older generation and was discarded.
    pub discarded: bool,
    pub error: Option<AppError>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct ExternalPayloadPreview {
    /// Exactly the text sent to the model (after sanitization), followed by the instruction wrapper.
    pub external_text: String,
    pub prompt: String,
    pub removed_lines: u32,
    pub redacted_paths: u32,
    pub png_width: u32,
    pub png_height: u32,
    #[ts(type = "number")]
    pub png_bytes: u64,
    /// One-shot token for `preview_external_png` so the prepared PNG is fetched without re-uploading.
    pub preview_token: String,
    /// Things the preview cannot confirm about the target (e.g. an OpenCode model whose image
    /// support the free catalog does not confirm); shown, never a block.
    pub warnings: Vec<String>,
}

fn emit_progress(app: &AppHandle, p: &AnalysisProgress) {
    let _ = app.emit(EVT_ANALYSIS_PROGRESS, p);
}

pub fn status_for_error(code: ErrorCode) -> (SessionStatus, AnalysisStage) {
    match code {
        ErrorCode::ProviderTimeout => (SessionStatus::TimedOut, AnalysisStage::Failed),
        ErrorCode::ProviderTruncated => (SessionStatus::Truncated, AnalysisStage::Failed),
        ErrorCode::ProviderCancelled => (SessionStatus::Cancelled, AnalysisStage::Cancelled),
        _ => (SessionStatus::Failed, AnalysisStage::Failed),
    }
}

/// Sanitized external text + interpretation prompt. Fails closed if anything local remains.
pub fn build_external_prompt(mode0_text: &str, external_text: Option<&str>) -> Result<(external::SanitizedText, String), AppError> {
    let sanitized = external::sanitize_external_text(external_text.unwrap_or(mode0_text));
    external::assert_external_text_clean(&sanitized.text)?;
    let prompt = cli::interpretation_prompt(&sanitized.text);
    external::assert_external_text_clean(&prompt)?;
    Ok((sanitized, prompt))
}

#[derive(Debug, Deserialize)]
struct PreviewExternalMeta {
    mode0_text: String,
    external_text: Option<String>,
    geometry_json: String,
    backend: Option<AnalysisBackend>,
}

/// Accepts binary envelope `[u32_le meta_len][PreviewExternalMeta JSON][PNG bytes]`.
/// Prepares the exact external PNG once and caches it under `preview_token` for `preview_external_png`.
#[tauri::command]
pub async fn preview_external_payload(
    window: WebviewWindow,
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<ExternalPayloadPreview, AppError> {
    guard(&window, ANY_UI)?;
    let (meta, png_bytes): (PreviewExternalMeta, &[u8]) = unpack_binary_envelope(raw_body(&request)?)?;
    let (sanitized, prompt) = build_external_prompt(&meta.mode0_text, meta.external_text.as_deref())?;
    let png = external::prepare_external_png(png_bytes, &meta.geometry_json)?;
    let dims = image::load_from_memory_with_format(&png, image::ImageFormat::Png)
        .map(|i| (i.width(), i.height()))
        .unwrap_or((0, 0));
    let png_len = png.len() as u64;
    let preview_token = uuid::Uuid::new_v4().simple().to_string();
    let mode1_cfg = {
        let mut inner = state.lock()?;
        inner.last_preview_png = Some((preview_token.clone(), png));
        (meta.backend == Some(AnalysisBackend::Mode1)).then(|| inner.settings.mode1.clone())
    };
    let mut warnings = Vec::new();
    if let Some(cfg) = mode1_cfg {
        match mode1::opencode_image_check(&cfg).await {
            Ok(Some(w)) => warnings.push(w),
            Ok(None) => {}
            Err(e) => warnings.push(e.detail),
        }
    }
    Ok(ExternalPayloadPreview {
        warnings,
        external_text: sanitized.text,
        prompt,
        removed_lines: sanitized.removed_lines as u32,
        redacted_paths: sanitized.redacted_paths as u32,
        png_width: dims.0,
        png_height: dims.1,
        png_bytes: png_len,
        preview_token,
    })
}

/// Returns the cached prepared PNG from `preview_external_payload` as binary IPC without re-uploading.
#[tauri::command]
pub fn preview_external_png(
    window: WebviewWindow,
    state: State<'_, AppState>,
    preview_token: String,
) -> Result<tauri::ipc::Response, AppError> {
    guard(&window, ANY_UI)?;
    let bytes = {
        let inner = state.lock()?;
        match inner.last_preview_png.as_ref() {
            Some((tok, png)) if tok == &preview_token => png.clone(),
            _ => return Err(AppError::new(ErrorCode::SessionExpired, "preview token expired or unknown")),
        }
    };
    Ok(tauri::ipc::Response::new(bytes))
}

struct Prepared {
    session_id: String,
    generation: u64,
    host: Option<AgentHostId>,
    cancel: Arc<AtomicBool>,
    timeout: Duration,
    profile: OutputProfileId,
    lang: crate::storage::OutputLanguage,
    wsl: bool,
    temp_dir: std::path::PathBuf,
    mode1_cfg: crate::storage::Mode1Config,
    mode2_model: String,
    cli_state: Option<crate::storage::ProviderVerificationState>,
    clipboard_token: Option<u64>,
}

fn is_current(app: &AppHandle, session_id: &str, generation: u64) -> bool {
    app.state::<AppState>()
        .lock()
        .map(|i| {
            i.analysis
                .as_ref()
                .map(|j| j.generation == generation && j.session_id == session_id)
                .unwrap_or(false)
        })
        .unwrap_or(false)
}

fn set_stage(app: &AppHandle, generation: u64, stage: AnalysisStage, error: Option<AppError>) -> Option<AnalysisProgress> {
    let state = app.state::<AppState>();
    let mut inner = state.lock().ok()?;
    let job = inner.analysis.as_mut().filter(|j| j.generation == generation)?;
    job.stage = stage;
    let p = job.progress(error);
    drop(inner);
    emit_progress(app, &p);
    Some(p)
}

fn authorize(settings: &SettingsV1, host: Option<AgentHostId>, default_enter: bool) -> Result<(), AppError> {
    let (gate, selected) = match host {
        None => (mode1_gate(settings), settings.default_enter_backend == DefaultEnterBackend::Mode1),
        Some(h) => (mode2_gate(settings, h), settings.default_enter_backend == DefaultEnterBackend::Mode2
            && settings.mode2.active_cli == h),
    };
    if !gate.can_run_manually || (default_enter && !(selected && gate.eligible_default_enter)) {
        return Err(AppError::new(ErrorCode::ApprovalRequired, "analysis backend not ready"));
    }
    Ok(())
}

// A completed analysis always waits for a deliberate copy. Unknown sequence numbers
// also require the conflict warning, since a newer clipboard cannot be ruled out.
fn review_status(before: Option<u64>, after: Option<u64>) -> (SessionStatus, AnalysisStage) {
    if before.is_some() && before == after {
        (SessionStatus::Ready, AnalysisStage::Ready)
    } else {
        (SessionStatus::ClipboardConflict, AnalysisStage::ClipboardConflict)
    }
}

pub async fn run_analysis(app: &AppHandle, state: &AppState, req: AnalysisRequest, png_bytes: Vec<u8>, default_enter: bool) -> Result<AnalysisOutcome, AppError> {
    // 1) Gate + payload preparation (fail before any network / process work).
    let host = match req.backend {
        AnalysisBackend::Mode1 => None,
        AnalysisBackend::Mode2 => Some(req.host.unwrap_or(state.lock()?.settings.mode2.active_cli)),
    };
    if let Some(h) = host {
        let spec = cli::adapter_spec(h)
            .ok_or_else(|| AppError::new(ErrorCode::CliUnsupported, "no built-in adapter for this host"))?;
        if spec.support == AdapterSupportTier::Unsupported {
            return Err(AppError::new(ErrorCode::CliUnsupported, spec.note));
        }
    }
    {
        let inner = state.lock()?;
        authorize(&inner.settings, host, default_enter)?;
    }
    let (_sanitized, prompt) = build_external_prompt(&req.mode0_text, req.external_text.as_deref())?;
    let external_png = external::prepare_external_png(&png_bytes, &req.geometry_json)?;
    let local_png = providers::reencode_clean_sdr_png(&png_bytes)?;

    // 2) Register the job for this generation.
    let prepared = {
        let mut inner = state.lock()?;
        authorize(&inner.settings, host, default_enter)?;
        inner.require_active_frame(&req.capture_id)?;
        // Retrying the same image gets a distinct job generation. A late response
        // from a cancelled request must never finish a subsequent request.
        inner.generation += 1;
        if inner.transition(SessionStatus::AnalyzingBg).is_err() {
            // Re-running analysis on a finished session of the same frame.
            inner.transition(SessionStatus::Annotating)?;
            inner.transition(SessionStatus::AnalyzingBg)?;
        }
        let session_id = inner
            .session_id
            .clone()
            .ok_or_else(|| AppError::new(ErrorCode::SessionExpired, "no active session"))?;
        let timeout_ms = match req.backend {
            AnalysisBackend::Mode1 => inner.settings.mode1.timeout_ms,
            AnalysisBackend::Mode2 => inner.settings.mode2.timeout_ms,
        } as u64;
        let cancel = Arc::new(AtomicBool::new(false));
        inner.analysis = Some(AnalysisJob {
            session_id: session_id.clone(),
            generation: inner.generation,
            backend: req.backend,
            host,
            stage: AnalysisStage::Preparing,
            started_at: Instant::now(),
            timeout_ms,
            cancel: cancel.clone(),
        });
        Prepared {
            session_id,
            generation: inner.generation,
            host,
            cancel,
            timeout: Duration::from_millis(timeout_ms),
            profile: inner.settings.active_profile,
            lang: inner.settings.output_language,
            wsl: inner.settings.wsl_path_conversion,
            temp_dir: inner.temp_dir.clone(),
            mode1_cfg: inner.settings.mode1.clone(),
            mode2_model: inner.settings.mode2.model_id.clone(),
            cli_state: host.and_then(|h| inner.settings.mode2.cli_states.get(&crate::providers::gate::host_key(h)).cloned()),
            clipboard_token: platform::clipboard_change_token(),
        }
    };
    crate::lifecycle::hide_overlay(app, state);
    set_stage(app, prepared.generation, AnalysisStage::Running, None);

    // 3) 1 s elapsed-time ticker while running.
    {
        let app2 = app.clone();
        let generation = prepared.generation;
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(1)).await;
                let p = {
                    let state = app2.state::<AppState>();
                    let Ok(inner) = state.lock() else { return };
                    match inner.analysis.as_ref() {
                        Some(j) if j.generation == generation && j.stage == AnalysisStage::Running => j.progress(None),
                        _ => return,
                    }
                };
                emit_progress(&app2, &p);
            }
        });
    }

    // 4) Model call.
    let result: Result<String, AppError> = match req.backend {
        AnalysisBackend::Mode1 => mode1::run_mode1(&prepared.mode1_cfg, &external_png, &prompt, prepared.cancel.clone()).await,
        AnalysisBackend::Mode2 => {
            let host = prepared.host.unwrap_or(AgentHostId::Generic);
            let expected = prepared.cli_state;
            let model = prepared.mode2_model.clone();
            let timeout = prepared.timeout;
            let cancel = prepared.cancel.clone();
            let png = external_png.clone();
            let prompt = prompt.clone();
            tauri::async_runtime::spawn_blocking(move || {
                cli::check_installation(host, expected.as_ref())?;
                let key = crate::storage::load_secret_from_keyring(&cli::key_account(host))?;
                cli::check_key_state(expected.as_ref(), key.as_deref())?;
                let run = CliRun { host, model_id: &model, timeout, png: &png, prompt: &prompt, api_key: key.as_deref() };
                cli::run_cli(&run, &cancel).map(|r| r.text)
            })
            .await
            .unwrap_or_else(|e| Err(AppError::internal(format!("analysis task: {e}"))))
        }
    };

    let discarded = |error: Option<AppError>| AnalysisOutcome {
        session_id: prepared.session_id.clone(),
        generation: prepared.generation,
        stage: AnalysisStage::Cancelled,
        status: state.lock().map(|i| i.status).unwrap_or(SessionStatus::Idle),
        final_text: None,
        temp_png_path: None,
        clipboard_written: false,
        clipboard_conflict: false,
        discarded: true,
        error,
    };
    if !is_current(app, &prepared.session_id, prepared.generation) {
        return Ok(discarded(None));
    }

    // 5) Keep file errors on the same terminal path as provider errors.
    let result = result.and_then(|text| {
        set_stage(app, prepared.generation, AnalysisStage::Finalizing, None);
        let path = if prepared.profile == OutputProfileId::LocalCliAgent {
            Some(TempCaptureStore::new(prepared.temp_dir.clone()).save_annotated_png(&req.capture_id, &local_png)?)
        } else {
            None
        };
        Ok((text, path))
    });
    let (model_text, temp_png_path) = match result {
        Ok(pair) => pair,
        Err(e) => {
            let (status, stage) = status_for_error(e.code);
            let mut inner = state.lock()?;
            if inner.analysis.as_ref().map(|job| job.generation) != Some(prepared.generation) {
                drop(inner);
                return Ok(discarded(None));
            }
            let _ = inner.transition(status);
            inner.active_error = Some(e.detail.clone());
            let progress = inner.analysis.take().map(|mut job| {
                job.stage = stage;
                job.progress(Some(e.clone()))
            });
            drop(inner);
            if let Some(p) = progress { emit_progress(app, &p); }
            return Ok(AnalysisOutcome {
                session_id: prepared.session_id,
                generation: prepared.generation,
                stage,
                status,
                final_text: None,
                temp_png_path: None,
                clipboard_written: false,
                clipboard_conflict: false,
                discarded: false,
                error: Some(e),
            });
        }
    };
    // 6) Local-only finalization: temp PNG + path substitution happen after the external call.
    let combined = external::combine_analysis_output(prepared.profile, prepared.lang, &req.mode0_text, &model_text);
    let final_text = external::finalize_clipboard_text(&combined, temp_png_path.as_deref(), prepared.wsl);

    let (status, stage) = review_status(prepared.clipboard_token, platform::clipboard_change_token());
    let conflict = status == SessionStatus::ClipboardConflict;
    let mut inner = state.lock()?;
    if !inner
        .analysis
        .as_ref()
        .map(|j| j.generation == prepared.generation)
        .unwrap_or(false)
    {
        drop(inner);
        return Ok(discarded(None));
    }
    let entry = LastResultEntry {
        capture_id: req.capture_id.clone(),
        session_id: Some(prepared.session_id.clone()),
        mode0_text: external::finalize_clipboard_text(&req.mode0_text, temp_png_path.as_deref(), prepared.wsl),
        analysis_text: Some(final_text.clone()),
        geometry_json: req.geometry_json.clone(),
        png_bytes: local_png,
        temp_png_path: temp_png_path.clone(),
        clipboard_conflict_pending: conflict,
        created_at: Instant::now(),
    };
    inner.transition(status)?;
    inner.last_result = Some(entry);
    if let Some(job) = inner.analysis.as_mut() {
        job.stage = stage;
    }
    let progress = inner.analysis.take().map(|j| j.progress(None));
    let status = inner.status;
    drop(inner);
    if let Some(p) = progress {
        emit_progress(app, &p);
    }
    Ok(AnalysisOutcome {
        session_id: prepared.session_id,
        generation: prepared.generation,
        stage,
        status,
        final_text: Some(final_text),
        temp_png_path: temp_png_path.map(|p| p.display().to_string()),
        clipboard_written: false,
        clipboard_conflict: conflict,
        discarded: false,
        error: None,
    })
}

#[derive(Debug, Deserialize)]
struct StartAnalysisMeta {
    request: AnalysisRequest,
    default_enter: Option<bool>,
}

/// Accepts binary envelope `[u32_le meta_len][StartAnalysisMeta JSON][PNG bytes]`.
#[tauri::command]
pub async fn start_background_analysis(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    request: tauri::ipc::Request<'_>,
) -> Result<AnalysisOutcome, AppError> {
    guard(&window, ANY_UI)?;
    let (meta, png_bytes): (StartAnalysisMeta, &[u8]) = unpack_binary_envelope(raw_body(&request)?)?;
    let png = png_bytes.to_vec();
    run_analysis(&app, &state, meta.request, png, meta.default_enter.unwrap_or(false)).await
}

/// Cancels only the background analysis (kills the CLI process tree / aborts the request).
#[tauri::command]
pub fn cancel_analysis(window: WebviewWindow, app: AppHandle, state: State<'_, AppState>) -> Result<bool, AppError> {
    guard(&window, ANY_UI)?;
    let mut inner = state.lock()?;
    let Some(job) = inner.analysis.as_mut() else { return Ok(false) };
    job.stage = AnalysisStage::Cancelled;
    let p = job.progress(None);
    inner.cancel_analysis();
    if inner.status == SessionStatus::AnalyzingBg {
        let _ = inner.transition(SessionStatus::Cancelled);
    }
    drop(inner);
    emit_progress(&app, &p);
    Ok(true)
}

/// Explicit copy of the reviewed analysis, including a clipboard conflict.
#[tauri::command]
pub fn copy_analysis_result(window: WebviewWindow, state: State<'_, AppState>) -> Result<SessionStatus, AppError> {
    guard(&window, ANY_UI)?;
    let mut inner = state.lock()?;
    let session = inner.session_id.clone();
    let text = {
        let entry = inner.valid_last_result().ok_or_else(|| {
            AppError::new(ErrorCode::SessionExpired, "no held result (expired after 5 minutes)")
        })?;
        entry.analysis_text.clone().filter(|_| entry.session_id == session)
            .ok_or_else(|| AppError::new(ErrorCode::SessionExpired, "analysis no longer current"))?
    };
    let pending = matches!(inner.status, SessionStatus::ClipboardConflict | SessionStatus::Ready);
    if pending {
        inner.transition(SessionStatus::Copying)?;
    }
    if let Err(e) = platform::write_clipboard_text(&text) {
        if pending {
            let _ = inner.transition(SessionStatus::Failed);
        }
        return Err(e);
    }
    if let Some(entry) = inner.valid_last_result() {
        entry.clipboard_conflict_pending = false;
    }
    if pending {
        inner.transition(SessionStatus::Complete)?;
    }
    Ok(inner.status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn review_never_copies_before_explicit_confirmation() {
        assert_eq!(review_status(Some(4), Some(4)), (SessionStatus::Ready, AnalysisStage::Ready));
        for (a, b) in [(Some(4), Some(5)), (None, None), (None, Some(5)), (Some(4), None)] {
            assert_eq!(review_status(a, b), (SessionStatus::ClipboardConflict, AnalysisStage::ClipboardConflict));
        }
    }

    #[test]
    fn manual_consent_does_not_authorize_default_enter() {
        let mut s = SettingsV1::default();
        s.default_enter_backend = DefaultEnterBackend::Mode1;
        let cfg = &mut s.mode1;
        cfg.verification.connection_status = crate::storage::ConnectionStatus::BinaryFound;
        cfg.verification.user_consent = crate::storage::UserConsentRecord {
            accepted: true, accepted_model: cfg.model_id.clone(), accepted_endpoint_or_binary: cfg.endpoint_url.clone(),
            policy_revision: crate::storage::CONSENT_POLICY_REVISION.into(), accepted_at_epoch_sec: Some(1),
        };
        assert!(authorize(&s, None, false).is_ok());
        assert!(authorize(&s, None, true).is_err());
        s.mode1.verification.connection_status = crate::storage::ConnectionStatus::Verified;
        s.mode1.verification.verification_fingerprint = super::super::settings::mode1_fingerprint(&s.mode1);
        assert!(authorize(&s, None, true).is_ok());
        s.mode1.verification.user_consent.accepted = false;
        assert!(authorize(&s, None, true).is_err());
        assert!(authorize(&s, Some(AgentHostId::Codex), false).is_err());
    }

    #[test]
    fn external_prompt_never_contains_local_paths_or_placeholder() {
        let mode0 = "/drawprompt\n[Reference Image] __TEMP_PNG_PATH__\nSee C:\\Users\\me\\shot.png and /home/me/a.png\n[Observed Geometry]\n- red box";
        let (s, prompt) = build_external_prompt(mode0, None).unwrap();
        for text in [&s.text, &prompt] {
            assert!(!text.contains("__TEMP_PNG_PATH__"));
            assert!(!text.contains("C:\\Users"));
            assert!(!text.contains("/home/me"));
            assert!(!text.contains("/drawprompt"));
        }
        assert!(prompt.contains("[Observed Geometry]"));
    }

    #[test]
    fn error_codes_map_to_terminal_states() {
        assert_eq!(status_for_error(ErrorCode::ProviderTimeout).0, SessionStatus::TimedOut);
        assert_eq!(status_for_error(ErrorCode::ProviderTruncated).0, SessionStatus::Truncated);
        assert_eq!(status_for_error(ErrorCode::ProviderCancelled), (SessionStatus::Cancelled, AnalysisStage::Cancelled));
        assert_eq!(status_for_error(ErrorCode::CliUnsupported).0, SessionStatus::Failed);
    }
}
