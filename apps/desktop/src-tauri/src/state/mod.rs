use crate::bundle::BundleStore;
use crate::errors::{AppError, ErrorCode};
use crate::overlay::OverlayController;
use crate::platform::WindowRect;
use crate::storage::{AgentHostId, SettingsV1};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use ts_rs::TS;

/// Last result (re-copy) and cancelled session (re-open) are kept in memory for 5 minutes.
pub const RECENT_TTL: Duration = Duration::from_secs(5 * 60);
pub const DOCTOR_APPROVAL_TTL: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum SessionStatus {
    Idle,
    Capturing,
    SelectingRegion,
    Annotating,
    Reviewing,
    AnalyzingBg,
    Ready,
    Copying,
    Complete,
    Cancelled,
    TimedOut,
    Failed,
    Truncated,
    ClipboardConflict,
}

impl SessionStatus {
    /// States in which no session work is in flight.
    pub fn is_resting(self) -> bool {
        matches!(
            self,
            SessionStatus::Idle
                | SessionStatus::Complete
                | SessionStatus::Cancelled
                | SessionStatus::TimedOut
                | SessionStatus::Failed
                | SessionStatus::Truncated
                | SessionStatus::ClipboardConflict
        )
    }
}

/// Canonical session state machine (Rust owns it; the UI only mirrors it).
/// New sessions (`Capturing`, or `Annotating` for opened/pasted/re-opened images) may start from
/// any state because they bump `generation`, which discards in-flight results.
pub fn is_valid_transition(from: SessionStatus, to: SessionStatus) -> bool {
    use SessionStatus::*;
    if from == to {
        return true;
    }
    match to {
        Capturing | Annotating => true,
        Idle => from.is_resting(),
        Cancelled | Failed => !from.is_resting() || from == ClipboardConflict,
        SelectingRegion => matches!(from, Capturing | Annotating),
        Reviewing => matches!(from, Annotating | SelectingRegion),
        AnalyzingBg => matches!(from, SelectingRegion | Annotating | Reviewing),
        Ready => from == AnalyzingBg,
        Copying => matches!(
            from,
            SelectingRegion | Annotating | Reviewing | AnalyzingBg | Ready | ClipboardConflict
        ),
        Complete => matches!(from, Copying | ClipboardConflict),
        TimedOut | Truncated => from == AnalyzingBg,
        ClipboardConflict => matches!(from, AnalyzingBg | Ready | Copying),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct CaptureFrameMeta {
    pub session_id: String,
    #[ts(type = "number")]
    pub generation: u64,
    pub capture_id: String,
    pub frame_token: String,
    /// `screen` | `clipboard` | `file`
    #[ts(type = "\"screen\" | \"clipboard\" | \"file\"")]
    pub source: String,
    pub width_px: u32,
    pub height_px: u32,
    pub origin_x: i32,
    pub origin_y: i32,
    pub scale_factor: Option<f64>,
    pub windows: Vec<WindowRect>,
}

pub struct StoredFrame {
    pub meta: CaptureFrameMeta,
    pub rgba: Arc<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct LastResultSummary {
    pub capture_id: String,
    pub session_id: Option<String>,
    pub mode0_text: String,
    pub analysis_text: Option<String>,
    pub geometry_json: String,
    pub temp_png_path: Option<String>,
    /// True while an analysis result is held back because the clipboard changed meanwhile.
    pub clipboard_conflict_pending: bool,
    #[ts(type = "number")]
    pub age_seconds: u64,
}

pub struct LastResultEntry {
    pub capture_id: String,
    pub session_id: Option<String>,
    pub mode0_text: String,
    pub analysis_text: Option<String>,
    pub geometry_json: String,
    pub png_bytes: Vec<u8>,
    pub temp_png_path: Option<PathBuf>,
    pub clipboard_conflict_pending: bool,
    pub created_at: Instant,
}

/// A session cancelled with Esc or copied with Mode 0: frame + serialized editor state,
/// re-openable for 5 minutes.
pub struct RecentSession {
    pub frame: StoredFrame,
    pub editor_state_json: String,
    pub copied: bool,
    pub created_at: Instant,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct RecentSessionSummary {
    pub session_id: String,
    pub capture_id: String,
    pub width_px: u32,
    pub height_px: u32,
    #[ts(type = "number")]
    pub age_seconds: u64,
}

/// Overlay -> main editor (`E`) handoff of the in-progress editor state.
pub struct EditorHandoff {
    pub session_id: String,
    pub frame_token: String,
    pub editor_state_json: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum AnalysisBackend {
    Mode1,
    Mode2,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum AnalysisStage {
    Preparing,
    Running,
    Finalizing,
    Ready,
    Copied,
    ClipboardConflict,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct AnalysisProgress {
    pub session_id: String,
    #[ts(type = "number")]
    pub generation: u64,
    pub backend: AnalysisBackend,
    pub host: Option<AgentHostId>,
    pub stage: AnalysisStage,
    #[ts(type = "number")]
    pub elapsed_ms: u64,
    #[ts(type = "number")]
    pub timeout_ms: u64,
    pub error: Option<AppError>,
}

pub struct AnalysisJob {
    pub session_id: String,
    pub generation: u64,
    pub backend: AnalysisBackend,
    pub host: Option<AgentHostId>,
    pub stage: AnalysisStage,
    pub started_at: Instant,
    pub timeout_ms: u64,
    pub cancel: Arc<AtomicBool>,
}

impl AnalysisJob {
    pub fn progress(&self, error: Option<AppError>) -> AnalysisProgress {
        AnalysisProgress {
            session_id: self.session_id.clone(),
            generation: self.generation,
            backend: self.backend,
            host: self.host,
            stage: self.stage,
            elapsed_ms: self.started_at.elapsed().as_millis() as u64,
            timeout_ms: self.timeout_ms,
            error,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct SessionStateSnapshot {
    pub status: SessionStatus,
    pub session_id: Option<String>,
    #[ts(type = "number")]
    pub generation: u64,
    pub has_last_result: bool,
    pub has_recent_session: bool,
    pub analysis: Option<AnalysisProgress>,
    pub active_error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct StartupReport {
    /// `fresh` | `loaded` | `migrated` | `recovered_corrupt` | `newer_schema_protected` | `unreadable`
    pub settings_note: String,
    pub settings_backup_path: Option<String>,
    pub settings_persist_blocked: Option<AppError>,
    pub shortcut_error: Option<AppError>,
    pub autostart_error: Option<AppError>,
    pub started_hidden: bool,
}

pub struct DoctorApproval {
    pub target_key: String,
    pub fingerprint: String,
    pub expires_at: Instant,
}

pub struct AppStateInner {
    pub status: SessionStatus,
    pub session_id: Option<String>,
    pub generation: u64,
    pub settings: SettingsV1,
    pub settings_path: PathBuf,
    pub settings_persist_blocked: Option<AppError>,
    pub temp_dir: PathBuf,
    pub frames: HashMap<String, StoredFrame>,
    pub last_result: Option<LastResultEntry>,
    pub recent_session: Option<RecentSession>,
    pub editor_handoff: Option<EditorHandoff>,
    pub analysis: Option<AnalysisJob>,
    pub overlay: OverlayController,
    pub doctor_approvals: HashMap<String, DoctorApproval>,
    /// One-shot cached prepared external PNG `(token, bytes)` from `preview_external_payload`.
    pub last_preview_png: Option<(String, Vec<u8>)>,
    pub bundle: BundleStore,
    pub startup: StartupReport,
    pub active_error: Option<String>,
}

impl AppStateInner {
    pub fn require_active_frame(&self, capture_id: &str) -> Result<(), AppError> {
        if self.analysis.is_some() || !self.frames.values().any(|f| {
            f.meta.capture_id == capture_id && Some(&f.meta.session_id) == self.session_id.as_ref()
        }) {
            return Err(AppError::new(ErrorCode::SessionExpired, "frame is stale or busy"));
        }
        Ok(())
    }

    pub fn transition(&mut self, to: SessionStatus) -> Result<(), AppError> {
        if !is_valid_transition(self.status, to) {
            return Err(AppError::new(
                ErrorCode::InternalStateError,
                format!("invalid session transition {:?} -> {:?}", self.status, to),
            ));
        }
        self.status = to;
        Ok(())
    }

    /// Starts a new session generation; any in-flight analysis is cancelled and discarded.
    pub fn begin_new_session(&mut self, status: SessionStatus) -> Result<(u64, String), AppError> {
        self.transition(status)?;
        self.cancel_analysis();
        self.generation += 1;
        let session_id = format!("sess_{}", uuid::Uuid::new_v4().simple());
        self.session_id = Some(session_id.clone());
        self.active_error = None;
        self.editor_handoff = None;
        self.last_preview_png = None;
        Ok((self.generation, session_id))
    }

    pub fn cancel_session(&mut self, editor_state_json: Option<String>) -> Result<(), AppError> {
        self.cancel_analysis();
        self.keep_recent(editor_state_json.unwrap_or_else(|| "{}".to_string()), false);
        self.editor_handoff = None;
        self.last_preview_png = None;
        if !self.status.is_resting() {
            self.transition(SessionStatus::Cancelled)?;
        }
        self.generation += 1;
        Ok(())
    }

    pub fn finish_copied_session(&mut self, editor_state_json: Option<String>) {
        self.recent_session = None;
        match editor_state_json {
            Some(editor_state_json) => self.keep_recent(editor_state_json, true),
            None => self.frames.clear(),
        }
        self.last_preview_png = None;
    }

    fn keep_recent(&mut self, editor_state_json: String, copied: bool) {
        if let Some((_, frame)) = self.frames.drain().next() {
            self.recent_session = Some(RecentSession {
                frame,
                editor_state_json,
                copied,
                created_at: Instant::now(),
            });
        }
        self.frames.clear();
    }

    pub fn cancel_analysis(&mut self) -> bool {
        if let Some(job) = self.analysis.take() {
            job.cancel.store(true, Ordering::SeqCst);
            true
        } else {
            false
        }
    }

    pub fn valid_last_result(&mut self) -> Option<&mut LastResultEntry> {
        if self
            .last_result
            .as_ref()
            .map(|r| r.created_at.elapsed() > RECENT_TTL)
            .unwrap_or(false)
        {
            self.last_result = None;
        }
        self.last_result.as_mut()
    }

    pub fn valid_recent_session(&mut self) -> Option<&RecentSession> {
        if self
            .recent_session
            .as_ref()
            .map(|r| r.created_at.elapsed() > RECENT_TTL)
            .unwrap_or(false)
        {
            self.recent_session = None;
        }
        self.recent_session.as_ref()
    }

    pub fn snapshot(&mut self) -> SessionStateSnapshot {
        let has_last_result = self.valid_last_result().is_some();
        let has_recent_session = self.valid_recent_session().is_some();
        SessionStateSnapshot {
            status: self.status,
            session_id: self.session_id.clone(),
            generation: self.generation,
            has_last_result,
            has_recent_session,
            analysis: self.analysis.as_ref().map(|j| j.progress(None)),
            active_error: self.active_error.clone(),
        }
    }
}

pub struct AppState {
    pub inner: Mutex<AppStateInner>,
    /// Guards global-shortcut / tray / button capture triggers from overlapping.
    pub capture_in_flight: AtomicBool,
    /// Set once tray creation succeeds; when false, closing the main window exits instead of hiding.
    pub tray_available: AtomicBool,
}

impl AppState {
    pub fn new(settings: SettingsV1, settings_path: PathBuf, temp_dir: PathBuf) -> Self {
        Self {
            inner: Mutex::new(AppStateInner {
                status: SessionStatus::Idle,
                session_id: None,
                generation: 0,
                settings,
                settings_path,
                settings_persist_blocked: None,
                temp_dir,
                frames: HashMap::new(),
                last_result: None,
                recent_session: None,
                editor_handoff: None,
                analysis: None,
                overlay: OverlayController::new(),
                doctor_approvals: HashMap::new(),
                last_preview_png: None,
                bundle: BundleStore::default(),
                startup: StartupReport::default(),
                active_error: None,
            }),
            capture_in_flight: AtomicBool::new(false),
            tray_available: AtomicBool::new(false),
        }
    }

    pub fn lock(&self) -> Result<MutexGuard<'_, AppStateInner>, AppError> {
        self.inner
            .lock()
            .map_err(|_| AppError::internal("application state lock poisoned"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use SessionStatus::*;

    fn state() -> AppState {
        AppState::new(SettingsV1::default(), PathBuf::from("s.json"), PathBuf::from("tmp"))
    }

    #[test]
    fn state_machine_allows_documented_paths_and_rejects_skips() {
        for (a, b) in [
            (Idle, Capturing),
            (Capturing, SelectingRegion),
            (SelectingRegion, Annotating),
            (Annotating, Reviewing),
            (Reviewing, AnalyzingBg),
            (AnalyzingBg, Ready),
            (Ready, Copying),
            (Copying, Complete),
            (AnalyzingBg, ClipboardConflict),
            (ClipboardConflict, Copying),
            (AnalyzingBg, TimedOut),
            (AnalyzingBg, Truncated),
            (Annotating, Cancelled),
            (Complete, Idle),
            (Complete, Capturing),
            (AnalyzingBg, Annotating),
        ] {
            assert!(is_valid_transition(a, b), "{a:?} -> {b:?} should be valid");
        }
        for (a, b) in [
            (Idle, Copying),
            (Idle, Complete),
            (Annotating, Ready),
            (Complete, Copying),
            (Cancelled, Complete),
            (Annotating, Idle),
            (SelectingRegion, Truncated),
            (Idle, Cancelled),
        ] {
            assert!(!is_valid_transition(a, b), "{a:?} -> {b:?} should be invalid");
        }
    }

    #[test]
    fn new_session_bumps_generation_and_cancels_in_flight_analysis() {
        let st = state();
        let mut inner = st.lock().unwrap();
        let (g1, s1) = inner.begin_new_session(Capturing).unwrap();
        let cancel = Arc::new(AtomicBool::new(false));
        inner.analysis = Some(AnalysisJob {
            session_id: s1.clone(),
            generation: g1,
            backend: AnalysisBackend::Mode1,
            host: None,
            stage: AnalysisStage::Running,
            started_at: Instant::now(),
            timeout_ms: 30_000,
            cancel: cancel.clone(),
        });
        let (g2, s2) = inner.begin_new_session(Annotating).unwrap();
        assert_eq!(g2, g1 + 1);
        assert_ne!(s1, s2);
        assert!(cancel.load(Ordering::SeqCst));
        assert!(inner.analysis.is_none());
        assert!(inner.transition(Complete).is_err());
        assert_eq!(inner.transition(Complete).unwrap_err().code, ErrorCode::InternalStateError);
    }

    #[test]
    fn recent_session_and_last_result_expire_after_ttl() {
        let st = state();
        let mut inner = st.lock().unwrap();
        let meta = CaptureFrameMeta {
            session_id: "s".into(),
            generation: 1,
            capture_id: "c".into(),
            frame_token: "f".into(),
            source: "screen".into(),
            width_px: 1,
            height_px: 1,
            origin_x: 0,
            origin_y: 0,
            scale_factor: Some(1.0),
            windows: vec![],
        };
        inner.recent_session = Some(RecentSession {
            frame: StoredFrame { meta, rgba: Arc::new(vec![0, 0, 0, 255]) },
            editor_state_json: "{}".into(),
            copied: false,
            created_at: Instant::now(),
        });
        assert!(inner.snapshot().has_recent_session);
        if let Some(r) = inner.recent_session.as_mut() {
            r.created_at = Instant::now() - RECENT_TTL - Duration::from_secs(1);
        }
        assert!(!inner.snapshot().has_recent_session);
        assert!(inner.recent_session.is_none());

        inner.last_result = Some(LastResultEntry {
            capture_id: "c".into(),
            session_id: None,
            mode0_text: "t".into(),
            analysis_text: None,
            geometry_json: "{}".into(),
            png_bytes: vec![],
            temp_png_path: None,
            clipboard_conflict_pending: false,
            created_at: Instant::now() - RECENT_TTL - Duration::from_secs(1),
        });
        assert!(inner.valid_last_result().is_none());
    }
}
