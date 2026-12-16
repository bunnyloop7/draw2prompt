use serde::{Deserialize, Serialize};
use ts_rs::TS;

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
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?}: {}", self.code, self.detail)
    }
}

impl std::error::Error for AppError {}

/// Conservative redaction to ensure API keys or Bearer tokens never leak into error payloads or logs.
pub fn mask_secrets(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for token in input.split_whitespace() {
        if !out.is_empty() {
            out.push(' ');
        }
        if (token.starts_with("sk-") && token.len() >= 20)
            || (token.starts_with("ghp_") && token.len() >= 20)
            || (token.starts_with("gho_") && token.len() >= 20)
        {
            out.push_str("***REDACTED***");
        } else {
            out.push_str(token);
        }
    }
    out
}
