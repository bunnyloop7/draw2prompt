//! Mode 1 / Mode 2 background analysis: gate check, external payload sanitization (no local
//! paths, no `__TEMP_PNG_PATH__`, crop + redaction re-encode), progress events with elapsed time,
//! generation-checked results, cancellation (process tree kill), and clipboard-conflict hold.

use super::settings::{mode1_gate, mode2_gate};
use super::{guard, CommitResultPayload, ANY_UI};
use crate::errors::{AppError, ErrorCode};
use crate::lifecycle::EVT_ANALYSIS_PROGRESS;
use crate::platform;
use crate::providers::cli::{self, CliRun};
use crate::providers::{self, external, mode1};
use crate::state::{AnalysisBackend, AnalysisJob, AnalysisProgress, AnalysisStage, AppState, LastResultEntry, SessionStatus};
use crate::storage::{AdapterSupportTier, AgentHostId, OutputProfileId, TempCaptureStore};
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
    /// Annotated PNG at crop size.
    pub png_bytes: Vec<u8>,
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

#[tauri::command]
pub fn preview_external_payload(
    window: WebviewWindow,
    mode0_text: String,
    external_text: Option<String>,
    geometry_json: String,
    png_bytes: Vec<u8>,
) -> Result<ExternalPayloadPreview, AppError> {
    guard(&window, ANY_UI)?;
    let (sanitized, prompt) = build_external_prompt(&mode0_text, external_text.as_deref())?;
    let png = external::prepare_external_png(&png_bytes, &geometry_json)?;
    let dims = image::load_from_memory_with_format(&png, image::ImageFormat::Png)
        .map(|i| (i.width(), i.height()))
        .unwrap_or((0, 0));
    Ok(ExternalPayloadPreview {
        external_text: sanitized.text,
        prompt,
        removed_lines: sanitized.removed_lines as u32,
        redacted_paths: sanitized.redacted_paths as u32,
        png_width: dims.0,
        png_height: dims.1,
        png_bytes: png.len() as u64,
    })
}

/// The exact PNG that would leave the machine (crop + redactions, no metadata), as binary IPC.
#[tauri::command]
pub fn preview_external_png(
    window: WebviewWindow,
    geometry_json: String,
    png_bytes: Vec<u8>,
) -> Result<tauri::ipc::Response, AppError> {
    guard(&window, ANY_UI)?;
    Ok(tauri::ipc::Response::new(external::prepare_external_png(&png_bytes, &geometry_json)?))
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

pub async fn run_analysis(app: &AppHandle, state: &AppState, req: AnalysisRequest) -> Result<AnalysisOutcome, AppError> {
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
        let gate = match host {
            None => mode1_gate(&inner.settings),
            Some(h) => mode2_gate(&inner.settings, h),
        };
        if !gate.can_run_manually {
            return Err(AppError::new(
                ErrorCode::ApprovalRequired,
                format!("analysis backend not ready: {}", gate.reasons.join("; ")),
            ));
        }
    }
    let (_sanitized, prompt) = build_external_prompt(&req.mode0_text, req.external_text.as_deref())?;
    let external_png = external::prepare_external_png(&req.png_bytes, &req.geometry_json)?;
    let local_png = providers::reencode_clean_sdr_png(&req.png_bytes)?;

    // 2) Register the job for this generation.
    let prepared = {
        let mut inner = state.lock()?;
        if inner.transition(SessionStatus::AnalyzingBg).is_err() {
            // Re-running analysis on a finished session of the same frame.
            inner.transition(SessionStatus::Annotating)?;
            inner.transition(SessionStatus::AnalyzingBg)?;
        }
        inner.cancel_analysis();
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
            clipboard_token: platform::clipboard_change_token(),
        }
    };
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
            let model = prepared.mode2_model.clone();
            let timeout = prepared.timeout;
            let cancel = prepared.cancel.clone();
            let png = external_png.clone();
            let prompt = prompt.clone();
            tauri::async_runtime::spawn_blocking(move || {
                cli::run_cli(&CliRun { host, model_id: &model, timeout, png: &png, prompt: &prompt }, &cancel).map(|r| r.text)
            })
            .await
            .map_err(|e| AppError::internal(format!("analysis task: {e}")))?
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

    // 5) Failure path: keep the Mode 0 fallback in the UI, record the terminal state.
    let model_text = match result {
        Ok(t) => t,
        Err(e) => {
            let (status, stage) = status_for_error(e.code);
            set_stage(app, prepared.generation, stage, Some(e.clone()));
            let mut inner = state.lock()?;
            let _ = inner.transition(status);
            inner.active_error = Some(e.detail.clone());
            inner.analysis = None;
            return Ok(AnalysisOutcome {
                session_id: prepared.session_id,
                generation: prepared.generation,
                stage,
                status: inner.status,
                final_text: None,
                temp_png_path: None,
                clipboard_written: false,
                clipboard_conflict: false,
                discarded: false,
                error: Some(e),
            });
        }
    };
    set_stage(app, prepared.generation, AnalysisStage::Finalizing, None);

    // 6) Local-only finalization: temp PNG + path substitution happen after the external call.
    let combined = external::combine_analysis_output(prepared.profile, prepared.lang, &req.mode0_text, &model_text);
    let temp_png_path = if prepared.profile == OutputProfileId::LocalCliAgent {
        Some(TempCaptureStore::new(prepared.temp_dir.clone()).save_annotated_png(&req.capture_id, &local_png)?)
    } else {
        None
    };
    let final_text = external::finalize_clipboard_text(&combined, temp_png_path.as_deref(), prepared.wsl);

    let conflict = match (prepared.clipboard_token, platform::clipboard_change_token()) {
        (Some(a), Some(b)) => a != b,
        _ => false,
    };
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
    let mut entry = LastResultEntry {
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
    let (stage, clipboard_written) = if conflict {
        // The user copied something else meanwhile: never overwrite it; keep the result.
        let _ = inner.transition(SessionStatus::ClipboardConflict);
        (AnalysisStage::ClipboardConflict, false)
    } else {
        let _ = inner.transition(SessionStatus::Ready);
        let _ = inner.transition(SessionStatus::Copying);
        match platform::write_clipboard_text(&final_text) {
            Ok(()) => {
                let _ = inner.transition(SessionStatus::Complete);
                (AnalysisStage::Copied, true)
            }
            Err(e) => {
                entry.clipboard_conflict_pending = true;
                let _ = inner.transition(SessionStatus::ClipboardConflict);
                inner.active_error = Some(e.detail);
                (AnalysisStage::ClipboardConflict, false)
            }
        }
    };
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
        clipboard_written,
        clipboard_conflict: !clipboard_written,
        discarded: false,
        error: None,
    })
}

#[tauri::command]
pub async fn start_background_analysis(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    request: AnalysisRequest,
) -> Result<AnalysisOutcome, AppError> {
    guard(&window, ANY_UI)?;
    run_analysis(&app, &state, request).await
}

async fn legacy(
    app: &AppHandle,
    state: &AppState,
    backend: AnalysisBackend,
    capture_id: String,
    mode0_text: String,
    geometry_json: String,
    png_bytes: Vec<u8>,
) -> Result<CommitResultPayload, AppError> {
    let outcome = run_analysis(
        app,
        state,
        AnalysisRequest { capture_id, backend, host: None, mode0_text, external_text: None, geometry_json, png_bytes },
    )
    .await?;
    if let Some(e) = outcome.error {
        return Err(e);
    }
    if outcome.discarded {
        return Err(AppError::new(ErrorCode::ProviderCancelled, "analysis result discarded (newer session)"));
    }
    Ok(CommitResultPayload {
        temp_png_path: outcome.temp_png_path,
        clipboard_written: outcome.clipboard_written,
        clipboard_conflict: outcome.clipboard_conflict,
    })
}

#[tauri::command]
pub async fn run_mode1_background_analysis(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    capture_id: String,
    mode0_text: String,
    geometry_json: String,
    png_bytes: Vec<u8>,
) -> Result<CommitResultPayload, AppError> {
    guard(&window, ANY_UI)?;
    legacy(&app, &state, AnalysisBackend::Mode1, capture_id, mode0_text, geometry_json, png_bytes).await
}

#[tauri::command]
pub async fn run_mode2_background_analysis(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    capture_id: String,
    mode0_text: String,
    geometry_json: String,
    png_bytes: Vec<u8>,
) -> Result<CommitResultPayload, AppError> {
    guard(&window, ANY_UI)?;
    legacy(&app, &state, AnalysisBackend::Mode2, capture_id, mode0_text, geometry_json, png_bytes).await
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

/// Explicit copy of a result held back by `CLIPBOARD_CONFLICT`.
#[tauri::command]
pub fn copy_analysis_result(window: WebviewWindow, state: State<'_, AppState>) -> Result<SessionStatus, AppError> {
    guard(&window, ANY_UI)?;
    let mut inner = state.lock()?;
    let text = {
        let entry = inner.valid_last_result().ok_or_else(|| {
            AppError::new(ErrorCode::SessionExpired, "no held result (expired after 5 minutes)")
        })?;
        entry.analysis_text.clone().unwrap_or_else(|| entry.mode0_text.clone())
    };
    let was_conflict = inner.status == SessionStatus::ClipboardConflict;
    if was_conflict {
        inner.transition(SessionStatus::Copying)?;
    }
    if let Err(e) = platform::write_clipboard_text(&text) {
        if was_conflict {
            let _ = inner.transition(SessionStatus::Failed);
        }
        return Err(e);
    }
    if let Some(entry) = inner.valid_last_result() {
        entry.clipboard_conflict_pending = false;
    }
    if was_conflict {
        inner.transition(SessionStatus::Complete)?;
    }
    Ok(inner.status)
}

#[cfg(test)]
mod tests {
    use super::*;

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
