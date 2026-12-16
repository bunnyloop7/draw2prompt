use crate::platform::WindowRect;
use crate::storage::SettingsV1;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use ts_rs::TS;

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

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct CaptureFrameMeta {
    pub session_id: String,
    pub generation: u64,
    pub capture_id: String,
    pub frame_token: String,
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
    pub rgba: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct LastResultSummary {
    pub capture_id: String,
    pub mode0_text: String,
    pub analysis_text: Option<String>,
    pub geometry_json: String,
    pub temp_png_path: Option<String>,
    pub age_seconds: u64,
}

pub struct LastResultEntry {
    pub capture_id: String,
    pub mode0_text: String,
    pub analysis_text: Option<String>,
    pub geometry_json: String,
    pub png_bytes: Vec<u8>,
    pub temp_png_path: Option<PathBuf>,
    pub created_at: Instant,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct SessionStateSnapshot {
    pub status: SessionStatus,
    pub session_id: Option<String>,
    pub generation: u64,
    pub has_last_result: bool,
    pub active_error: Option<String>,
}

pub struct AppStateInner {
    pub status: SessionStatus,
    pub session_id: Option<String>,
    pub generation: u64,
    pub settings: SettingsV1,
    pub settings_path: PathBuf,
    pub temp_dir: PathBuf,
    pub frames: HashMap<String, StoredFrame>,
    pub last_result: Option<LastResultEntry>,
    pub analysis_start_clip_seq: Option<u32>,
    pub active_error: Option<String>,
}

pub struct AppState {
    pub inner: Mutex<AppStateInner>,
}

const LAST_RESULT_TTL: Duration = Duration::from_secs(5 * 60);

impl AppState {
    pub fn new(settings: SettingsV1, settings_path: PathBuf, temp_dir: PathBuf) -> Self {
        Self {
            inner: Mutex::new(AppStateInner {
                status: SessionStatus::Idle,
                session_id: None,
                generation: 0,
                settings,
                settings_path,
                temp_dir,
                frames: HashMap::new(),
                last_result: None,
                analysis_start_clip_seq: None,
                active_error: None,
            }),
        }
    }

    pub fn get_valid_last_result(inner: &mut AppStateInner) -> Option<&LastResultEntry> {
        let expired = inner
            .last_result
            .as_ref()
            .map(|r| r.created_at.elapsed() > LAST_RESULT_TTL)
            .unwrap_or(false);
        if expired {
            inner.last_result = None;
        }
        inner.last_result.as_ref()
    }
}
