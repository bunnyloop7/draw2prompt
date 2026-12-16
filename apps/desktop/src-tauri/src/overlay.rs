//! Pre-warmed overlay lifecycle (Contract: data delivery and compositing are separate steps).
//!
//! The overlay webview stays created but parked: cloaked (Windows DWM cloak) or alpha 0 (macOS),
//! click-through and never focused, so WebView2/WKWebView keep running instead of being throttled
//! as a hidden window. A capture hands the frame to the parked overlay; the window is revealed only
//! after the overlay reports that the *current* frame token is decoded **and** composited. Hiding
//! cloaks first and clears afterwards, so a previous frame is never visible (no ghosting). If the
//! overlay misses the deadline it is destroyed and re-created.

use crate::errors::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use ts_rs::TS;

pub const OVERLAY_READY_TIMEOUT: Duration = Duration::from_millis(1_500);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum OverlayPhase {
    /// No attached overlay webview (not created yet, or being re-created).
    Cold,
    /// Attached, parked and ready for the next frame.
    Prewarmed,
    /// Frame stored; overlay asked to fetch and decode it.
    Preparing,
    FrameDecoded,
    Composited,
    Visible,
    /// Cloaked; waiting for the overlay to clear its canvas.
    Clearing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum OverlayReadyStage {
    FrameDecoded,
    Composited,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadyDecision {
    /// Composited for the current token in time: reveal the window now.
    Reveal,
    /// Progress acknowledged; keep waiting.
    Wait,
    /// Report for an old token or after a timeout: ignore it.
    Stale,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct OverlayStatus {
    pub phase: OverlayPhase,
    pub attached: bool,
    pub frame_token: Option<String>,
    #[ts(type = "number")]
    pub instance: u64,
}

#[derive(Debug, Clone)]
pub struct OverlayController {
    phase: OverlayPhase,
    attached: bool,
    token: Option<String>,
    deadline: Option<Instant>,
    instance: u64,
}

impl Default for OverlayController {
    fn default() -> Self {
        Self::new()
    }
}

impl OverlayController {
    pub fn new() -> Self {
        Self {
            phase: OverlayPhase::Cold,
            attached: false,
            token: None,
            deadline: None,
            instance: 0,
        }
    }

    pub fn phase(&self) -> OverlayPhase {
        self.phase
    }

    pub fn instance(&self) -> u64 {
        self.instance
    }

    pub fn current_token(&self) -> Option<&str> {
        self.token.as_deref()
    }

    pub fn status(&self) -> OverlayStatus {
        OverlayStatus {
            phase: self.phase,
            attached: self.attached,
            frame_token: self.token.clone(),
            instance: self.instance,
        }
    }

    /// The overlay page finished loading and parked itself.
    pub fn attach(&mut self) {
        self.attached = true;
        if matches!(self.phase, OverlayPhase::Cold) {
            self.phase = OverlayPhase::Prewarmed;
        }
    }

    /// True when a capture can be routed through the pre-warmed overlay.
    pub fn can_begin(&self) -> bool {
        self.attached
            && matches!(
                self.phase,
                OverlayPhase::Prewarmed | OverlayPhase::Clearing | OverlayPhase::Visible
            )
    }

    /// Starts a frame handoff. A still-clearing overlay is fine: the window stays cloaked until
    /// the new token is composited, so the old canvas can never show.
    pub fn begin(&mut self, token: &str, now: Instant, timeout: Duration) -> Result<(), AppError> {
        if !self.can_begin() {
            return Err(AppError::new(
                ErrorCode::OverlayNotReady,
                format!("overlay not ready (phase {:?}, attached {})", self.phase, self.attached),
            ));
        }
        self.phase = OverlayPhase::Preparing;
        self.token = Some(token.to_string());
        self.deadline = Some(now + timeout);
        Ok(())
    }

    pub fn report(&mut self, token: &str, stage: OverlayReadyStage, now: Instant) -> ReadyDecision {
        if self.token.as_deref() != Some(token) {
            return ReadyDecision::Stale;
        }
        if self.deadline.map(|d| now > d).unwrap_or(false) {
            return ReadyDecision::Stale;
        }
        match (self.phase, stage) {
            (OverlayPhase::Preparing, OverlayReadyStage::FrameDecoded) => {
                self.phase = OverlayPhase::FrameDecoded;
                ReadyDecision::Wait
            }
            (OverlayPhase::FrameDecoded, OverlayReadyStage::Composited) => {
                self.phase = OverlayPhase::Composited;
                ReadyDecision::Reveal
            }
            _ => ReadyDecision::Stale,
        }
    }

    pub fn mark_visible(&mut self, token: &str) -> bool {
        if self.token.as_deref() == Some(token) && self.phase == OverlayPhase::Composited {
            self.phase = OverlayPhase::Visible;
            self.deadline = None;
            true
        } else {
            false
        }
    }

    /// Cloak-first hide. Returns true when the window must be cloaked/parked now.
    pub fn begin_hide(&mut self) -> bool {
        if matches!(self.phase, OverlayPhase::Cold) {
            return false;
        }
        self.phase = OverlayPhase::Clearing;
        self.token = None;
        self.deadline = None;
        true
    }

    pub fn report_cleared(&mut self) {
        if self.phase == OverlayPhase::Clearing {
            self.phase = OverlayPhase::Prewarmed;
        }
    }

    /// Called by the deadline watcher. True when `token` timed out and the overlay must be
    /// destroyed and re-created (the controller is reset to `Cold`).
    pub fn check_timeout(&mut self, token: &str, now: Instant) -> bool {
        let pending = matches!(
            self.phase,
            OverlayPhase::Preparing | OverlayPhase::FrameDecoded | OverlayPhase::Composited
        );
        let expired = self.deadline.map(|d| now >= d).unwrap_or(false);
        if self.token.as_deref() == Some(token) && pending && expired {
            self.reset_for_recreate();
            true
        } else {
            false
        }
    }

    pub fn reset_for_recreate(&mut self) {
        self.phase = OverlayPhase::Cold;
        self.attached = false;
        self.token = None;
        self.deadline = None;
        self.instance = self.instance.wrapping_add(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready() -> OverlayController {
        let mut c = OverlayController::new();
        c.attach();
        c
    }

    #[test]
    fn begin_requires_attached_prewarmed_overlay() {
        let mut c = OverlayController::new();
        let err = c.begin("t1", Instant::now(), OVERLAY_READY_TIMEOUT).unwrap_err();
        assert_eq!(err.code, ErrorCode::OverlayNotReady);
        c.attach();
        assert_eq!(c.phase(), OverlayPhase::Prewarmed);
        assert!(c.begin("t1", Instant::now(), OVERLAY_READY_TIMEOUT).is_ok());
        // A second begin while preparing is refused (one handoff at a time).
        assert!(c.begin("t2", Instant::now(), OVERLAY_READY_TIMEOUT).is_err());
    }

    #[test]
    fn reveals_only_after_current_token_is_composited() {
        let mut c = ready();
        let now = Instant::now();
        c.begin("t1", now, OVERLAY_READY_TIMEOUT).unwrap();
        assert_eq!(c.report("t1", OverlayReadyStage::Composited, now), ReadyDecision::Stale);
        assert_eq!(c.report("t1", OverlayReadyStage::FrameDecoded, now), ReadyDecision::Wait);
        assert_eq!(c.report("t0", OverlayReadyStage::Composited, now), ReadyDecision::Stale);
        assert_eq!(c.phase(), OverlayPhase::FrameDecoded);
        assert_eq!(c.report("t1", OverlayReadyStage::Composited, now), ReadyDecision::Reveal);
        assert!(c.mark_visible("t1"));
        assert_eq!(c.phase(), OverlayPhase::Visible);
        // Duplicate composite report after reveal is ignored.
        assert_eq!(c.report("t1", OverlayReadyStage::Composited, now), ReadyDecision::Stale);
    }

    #[test]
    fn hide_cloaks_first_and_old_frame_reports_become_stale() {
        let mut c = ready();
        let now = Instant::now();
        c.begin("t1", now, OVERLAY_READY_TIMEOUT).unwrap();
        c.report("t1", OverlayReadyStage::FrameDecoded, now);
        c.report("t1", OverlayReadyStage::Composited, now);
        assert!(c.mark_visible("t1"));
        assert!(c.begin_hide());
        assert_eq!(c.phase(), OverlayPhase::Clearing);
        assert_eq!(c.current_token(), None);
        assert_eq!(c.report("t1", OverlayReadyStage::Composited, now), ReadyDecision::Stale);
        // Next capture may start before the clear ack; reveal still waits for the new composite.
        c.begin("t2", now, OVERLAY_READY_TIMEOUT).unwrap();
        assert_eq!(c.phase(), OverlayPhase::Preparing);
        c.report_cleared(); // late ack must not disturb the new handoff
        assert_eq!(c.phase(), OverlayPhase::Preparing);
        c.report("t2", OverlayReadyStage::FrameDecoded, now);
        assert_eq!(c.report("t2", OverlayReadyStage::Composited, now), ReadyDecision::Reveal);
    }

    #[test]
    fn deadline_miss_resets_for_recreation() {
        let mut c = ready();
        let start = Instant::now();
        c.begin("t1", start, Duration::from_millis(10)).unwrap();
        assert!(!c.check_timeout("t1", start));
        let later = start + Duration::from_millis(20);
        assert_eq!(c.report("t1", OverlayReadyStage::Composited, later), ReadyDecision::Stale);
        let before = c.instance();
        assert!(c.check_timeout("t1", later));
        assert_eq!(c.phase(), OverlayPhase::Cold);
        assert!(!c.status().attached);
        assert_eq!(c.instance(), before + 1);
        assert!(!c.can_begin());
        c.attach();
        assert!(c.can_begin());
    }

    #[test]
    fn timeout_watcher_ignores_completed_or_superseded_tokens() {
        let mut c = ready();
        let start = Instant::now();
        c.begin("t1", start, Duration::from_millis(10)).unwrap();
        c.report("t1", OverlayReadyStage::FrameDecoded, start);
        c.report("t1", OverlayReadyStage::Composited, start);
        assert!(c.mark_visible("t1"));
        assert!(!c.check_timeout("t1", start + Duration::from_secs(1)));
        c.begin_hide();
        c.begin("t2", start, Duration::from_millis(10)).unwrap();
        assert!(!c.check_timeout("t1", start + Duration::from_secs(1)));
    }
}
