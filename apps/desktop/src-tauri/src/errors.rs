use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Canonical user-facing error codes. Every variant must have an `en`/`zh`/`ja`/`ko`
/// entry in `packages/core/src/errors/catalog.ts` (verified 1:1 by the core test suite).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum ErrorCode {
    ScreenPermissionDenied,
    ScreenPermissionRestartRequired,
    HotkeyConflict,
    ClipboardBusy,
    ClipboardConflict,
    ImageInvalidOrTooLarge,
    MissingCredential,
    CliNotFound,
    CliUnsupported,
    CliUnverified,
    ProviderTimeout,
    ProviderTruncated,
    ProviderCancelled,
    ProcessCleanupFailed,
    SettingsNewerSchema,
    SettingsWriteFailed,
    SessionExpired,
    OverlayNotReady,
    UpdateCheckFailed,
    AutostartFailed,
    InternalStateError,
    ProviderFailed,
    ApprovalRequired,
    HandoffStorageFailed,
    BundleLimitExceeded,
    BundleUnavailable,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct AppError {
    pub code: ErrorCode,
    pub detail: String,
}

impl AppError {
    pub fn new(code: ErrorCode, detail: impl Into<String>) -> Self {
        Self {
            code,
            detail: mask_secrets(&detail.into()),
        }
    }

    /// Poisoned locks and other impossible states surface as INTERNAL_STATE_ERROR.
    pub fn internal(detail: impl Into<String>) -> Self {
        Self::new(ErrorCode::InternalStateError, detail)
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?}: {}", self.code, self.detail)
    }
}

impl std::error::Error for AppError {}

fn is_secret_token(token: &str) -> bool {
    // `key=AIza...`, `?key=...&x`, `api_key:sk-...` — check every assignment/query segment too.
    token.split(['=', ':', '&', '?']).any(is_secret_segment)
}

fn is_secret_segment(token: &str) -> bool {
    let t = token.trim_matches(|c: char| matches!(c, '"' | '\'' | ',' | ';' | '(' | ')' | '[' | ']'));
    let long = t.len() >= 20;
    (long && (t.starts_with("sk-") || t.starts_with("ghp_") || t.starts_with("gho_")
        || t.starts_with("ghu_") || t.starts_with("ghs_") || t.starts_with("ghr_")
        || t.starts_with("xoxb-") || t.starts_with("xoxp-")))
        || (t.starts_with("AIza") && t.len() >= 35)
        || (t.starts_with("AKIA") && t.len() == 20 && t.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()))
}

/// Conservative redaction so API keys, bearer tokens and private keys never leak into
/// error payloads, logs or previews.
pub fn mask_secrets(input: &str) -> String {
    let mut text = input.to_string();
    // Private key blocks (may span many lines).
    while let Some(start) = text.find("-----BEGIN ") {
        let Some(rel_end) = text[start..].find("PRIVATE KEY-----") else { break };
        let after_header = start + rel_end + "PRIVATE KEY-----".len();
        let end = match text[after_header..].find("PRIVATE KEY-----") {
            Some(e) => after_header + e + "PRIVATE KEY-----".len(),
            None => text.len(),
        };
        text.replace_range(start..end, "***PRIVATE_KEY_REDACTED***");
    }

    let mut out = String::with_capacity(text.len());
    let mut redact_next = false;
    let mut chars = text.char_indices().peekable();
    while let Some((start, ch)) = chars.peek().copied() {
        if ch.is_whitespace() {
            let mut end = start;
            while let Some((i, c)) = chars.peek().copied() {
                if !c.is_whitespace() {
                    break;
                }
                end = i + c.len_utf8();
                chars.next();
            }
            out.push_str(&text[start..end]);
            continue;
        }
        let mut end = start;
        while let Some((i, c)) = chars.peek().copied() {
            if c.is_whitespace() {
                break;
            }
            end = i + c.len_utf8();
            chars.next();
        }
        let token = &text[start..end];
        if redact_next {
            out.push_str("***REDACTED***");
            redact_next = false;
            continue;
        }
        if token.eq_ignore_ascii_case("bearer") {
            out.push_str(token);
            redact_next = true;
            continue;
        }
        if is_secret_token(token) {
            out.push_str("***REDACTED***");
        } else {
            out.push_str(token);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_api_keys_bearer_tokens_and_private_keys() {
        let key = format!("sk-proj-{}", "a".repeat(30));
        let google = format!("AIza{}", "B".repeat(35));
        // Built at runtime so the repository secret scanner does not flag this fixture.
        let kind = "RSA PRIVATE KEY";
        let pem = format!("-----BEGIN {kind}-----\nMIIabc\n-----END {kind}-----");
        let masked = mask_secrets(&format!(
            "failed with {key} header Bearer abcdefghijklmnop1234 g={google} {pem} done"
        ));
        assert!(!masked.contains(&"a".repeat(30)));
        assert!(!masked.contains("abcdefghijklmnop1234"));
        assert!(!masked.contains(&"B".repeat(35)));
        assert!(!masked.contains("MIIabc"));
        assert!(masked.contains("***REDACTED***"));
        assert!(masked.contains("***PRIVATE_KEY_REDACTED***"));
        assert!(masked.ends_with("done"));
    }

    #[test]
    fn error_codes_serialize_as_screaming_snake_case() {
        assert_eq!(
            serde_json::to_string(&ErrorCode::ScreenPermissionRestartRequired).unwrap(),
            "\"SCREEN_PERMISSION_RESTART_REQUIRED\""
        );
        assert_eq!(
            serde_json::to_string(&ErrorCode::ApprovalRequired).unwrap(),
            "\"APPROVAL_REQUIRED\""
        );
    }
}
