//! Manual (user-initiated) update check against GitHub Releases. Nothing is downloaded or
//! installed; the UI only shows the release page link.

use crate::errors::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use ts_rs::TS;

pub const RELEASES_API: &str = "https://api.github.com/repos/bunnyloop7/draw2prompt/releases/latest";
pub const RELEASES_PAGE_PREFIX: &str = "https://github.com/bunnyloop7/draw2prompt/releases/";

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_url: Option<String>,
}

/// Parses `v1.2.3` / `1.2.3` / `1.2.3-rc.1` (pre-release sorts before the release).
pub fn parse_version(v: &str) -> Option<(u64, u64, u64, bool)> {
    let v = v.trim().trim_start_matches(['v', 'V']);
    let (core, pre) = match v.split_once('-') {
        Some((c, _)) => (c, true),
        None => (v, false),
    };
    let core = core.split('+').next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch, !pre))
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_version(latest), parse_version(current)) {
        (Some(l), Some(c)) => l > c,
        _ => false,
    }
}

pub fn interpret_release(current: &str, status: u16, body: &str) -> Result<UpdateCheckResult, AppError> {
    if status == 404 {
        return Ok(UpdateCheckResult {
            current_version: current.to_string(),
            latest_version: None,
            update_available: false,
            release_url: None,
        });
    }
    if !(200..300).contains(&status) {
        return Err(AppError::new(ErrorCode::UpdateCheckFailed, format!("GitHub API HTTP {status}")));
    }
    let v: serde_json::Value = serde_json::from_str(body)
        .map_err(|e| AppError::new(ErrorCode::UpdateCheckFailed, format!("invalid release JSON: {e}")))?;
    let tag = v
        .get("tag_name")
        .and_then(|t| t.as_str())
        .filter(|t| parse_version(t).is_some())
        .ok_or_else(|| AppError::new(ErrorCode::UpdateCheckFailed, "release has no semantic version tag"))?;
    let url = v
        .get("html_url")
        .and_then(|u| u.as_str())
        .filter(|u| u.starts_with(RELEASES_PAGE_PREFIX))
        .map(str::to_string);
    Ok(UpdateCheckResult {
        current_version: current.to_string(),
        latest_version: Some(tag.to_string()),
        update_available: is_newer(tag, current),
        release_url: url,
    })
}

pub async fn check_for_updates() -> Result<UpdateCheckResult, AppError> {
    let current = env!("CARGO_PKG_VERSION");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent("draw2prompt-update-check")
        .build()
        .map_err(|e| AppError::new(ErrorCode::UpdateCheckFailed, format!("http client: {e}")))?;
    let resp = client
        .get(RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| AppError::new(ErrorCode::UpdateCheckFailed, format!("update check failed: {e}")))?;
    let status = resp.status().as_u16();
    let body = resp
        .text()
        .await
        .map_err(|e| AppError::new(ErrorCode::UpdateCheckFailed, format!("update check body: {e}")))?;
    interpret_release(current, status, &body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semantic_versions() {
        assert!(is_newer("v1.0.1", "1.0.0"));
        assert!(is_newer("1.1.0", "1.0.9"));
        assert!(is_newer("2.0.0", "1.99.99"));
        assert!(!is_newer("v1.0.0", "1.0.0"));
        assert!(!is_newer("1.0.0-rc.1", "1.0.0"));
        assert!(is_newer("1.0.0", "1.0.0-rc.2"));
        assert!(!is_newer("garbage", "1.0.0"));
        assert_eq!(parse_version("1.2"), Some((1, 2, 0, true)));
        assert_eq!(parse_version("1.2.3.4"), None);
    }

    #[test]
    fn interprets_release_payloads_and_rejects_foreign_urls() {
        let ok = r#"{"tag_name":"v1.2.0","html_url":"https://github.com/bunnyloop7/draw2prompt/releases/tag/v1.2.0"}"#;
        let r = interpret_release("1.0.0", 200, ok).unwrap();
        assert!(r.update_available);
        assert_eq!(r.latest_version.as_deref(), Some("v1.2.0"));
        assert!(r.release_url.is_some());
        let foreign = r#"{"tag_name":"v9.0.0","html_url":"https://evil.example.com/x"}"#;
        assert!(interpret_release("1.0.0", 200, foreign).unwrap().release_url.is_none());
        let none = interpret_release("1.0.0", 404, "").unwrap();
        assert!(!none.update_available && none.latest_version.is_none());
        assert_eq!(interpret_release("1.0.0", 500, "").unwrap_err().code, ErrorCode::UpdateCheckFailed);
        assert!(interpret_release("1.0.0", 200, r#"{"tag_name":"nightly"}"#).is_err());
    }
}
