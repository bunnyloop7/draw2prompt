use crate::errors::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use ts_rs::TS;

pub const CURRENT_SETTINGS_SCHEMA_VERSION: u32 = 1;
const KEYRING_SERVICE: &str = "io.github.bunnyloop7.draw2prompt";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum CaptureRegionMode {
    Region,
    Window,
    Fullscreen,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum OutputProfileId {
    LocalCliAgent,
    GuiWebVlm,
    VideoImageTool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum AgentHostId {
    Codex,
    ClaudeCode,
    Antigravity,
    Opencode,
    Kiro,
    Generic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum OutputLanguage {
    En,
    Zh,
    Ja,
    Ko,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum DefaultEnterBackend {
    Mode0,
    Mode1,
    Mode2,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum AdapterSupportTier {
    Supported,
    Experimental,
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum ConnectionStatus {
    Unchecked,
    BinaryFound,
    Verified,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct UserConsentRecord {
    pub accepted: bool,
    pub policy_revision: String,
    pub accepted_endpoint_or_binary: String,
    pub accepted_model: String,
    pub accepted_at_epoch_sec: Option<u64>,
}

impl Default for UserConsentRecord {
    fn default() -> Self {
        Self {
            accepted: false,
            policy_revision: "v1.0-2026-12".to_string(),
            accepted_endpoint_or_binary: String::new(),
            accepted_model: String::new(),
            accepted_at_epoch_sec: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct ProviderVerificationState {
    pub adapter_support: AdapterSupportTier,
    pub connection_status: ConnectionStatus,
    pub user_consent: UserConsentRecord,
    pub detected_binary_path: Option<String>,
    pub detected_cli_version: Option<String>,
    pub verification_fingerprint: String,
}

impl Default for ProviderVerificationState {
    fn default() -> Self {
        Self {
            adapter_support: AdapterSupportTier::Experimental,
            connection_status: ConnectionStatus::Unchecked,
            user_consent: UserConsentRecord::default(),
            detected_binary_path: None,
            detected_cli_version: None,
            verification_fingerprint: String::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum Mode1ProviderKind {
    OpenaiCompatible,
    Gemini,
    Anthropic,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct Mode1Config {
    pub provider_kind: Mode1ProviderKind,
    pub endpoint_url: String,
    pub model_id: String,
    pub is_local_server: bool,
    pub timeout_ms: u32,
    pub verification: ProviderVerificationState,
}

impl Default for Mode1Config {
    fn default() -> Self {
        Self {
            provider_kind: Mode1ProviderKind::OpenaiCompatible,
            endpoint_url: "http://127.0.0.1:11434/v1/chat/completions".to_string(),
            model_id: "llava".to_string(),
            is_local_server: true,
            timeout_ms: 30_000,
            verification: ProviderVerificationState {
                adapter_support: AdapterSupportTier::Supported,
                ..Default::default()
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct Mode2Config {
    pub active_cli: AgentHostId,
    pub model_id: String,
    pub timeout_ms: u32,
    pub cli_states: HashMap<String, ProviderVerificationState>,
}

impl Default for Mode2Config {
    fn default() -> Self {
        Self {
            active_cli: AgentHostId::Codex,
            model_id: String::new(),
            timeout_ms: 45_000,
            cli_states: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct SettingsV1 {
    pub schema_version: u32,
    pub last_capture_mode: CaptureRegionMode,
    pub global_shortcut: String,
    pub active_profile: OutputProfileId,
    pub active_host: AgentHostId,
    pub output_language: OutputLanguage,
    pub skill_installed_by_host: HashMap<String, bool>,
    pub render_memo_labels_on_image: bool,
    pub wsl_path_conversion: bool,
    pub edge_snap_strength_pct: u8,
    pub launch_on_startup: bool,
    pub default_enter_backend: DefaultEnterBackend,
    pub mode1: Mode1Config,
    pub mode2: Mode2Config,
}

impl Default for SettingsV1 {
    fn default() -> Self {
        let default_shortcut = if cfg!(target_os = "macos") {
            "Command+Shift+Alt+D".to_string()
        } else {
            "Control+Shift+Alt+D".to_string()
        };
        Self {
            schema_version: CURRENT_SETTINGS_SCHEMA_VERSION,
            last_capture_mode: CaptureRegionMode::Region,
            global_shortcut: default_shortcut,
            active_profile: OutputProfileId::LocalCliAgent,
            active_host: AgentHostId::Codex,
            output_language: OutputLanguage::En,
            skill_installed_by_host: HashMap::new(),
            render_memo_labels_on_image: true,
            wsl_path_conversion: false,
            edge_snap_strength_pct: 50,
            launch_on_startup: false,
            default_enter_backend: DefaultEnterBackend::Mode0,
            mode1: Mode1Config::default(),
            mode2: Mode2Config::default(),
        }
    }
}

pub fn load_settings(path: &Path) -> Result<SettingsV1, AppError> {
    if !path.exists() {
        return Ok(SettingsV1::default());
    }
    let raw = fs::read_to_string(path).map_err(|e| {
        AppError::new(
            ErrorCode::SettingsNewerSchema,
            format!("failed reading settings: {e}"),
        )
    })?;
    let val: serde_json::Value = serde_json::from_str(&raw).map_err(|e| {
        AppError::new(
            ErrorCode::SettingsNewerSchema,
            format!("invalid settings json: {e}"),
        )
    })?;
    let version = val
        .get("schema_version")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    if version > CURRENT_SETTINGS_SCHEMA_VERSION {
        return Err(AppError::new(
            ErrorCode::SettingsNewerSchema,
            format!(
                "settings schema_version {} is newer than supported {}",
                version, CURRENT_SETTINGS_SCHEMA_VERSION
            ),
        ));
    }
    let parsed: SettingsV1 = serde_json::from_value(val).unwrap_or_default();
    Ok(parsed)
}

/// Atomic write: write temp file -> fsync -> atomic rename (preserving existing file on failure).
pub fn save_settings_atomic(path: &Path, settings: &SettingsV1) -> Result<(), AppError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            AppError::new(
                ErrorCode::SettingsNewerSchema,
                format!("cannot create settings dir: {e}"),
            )
        })?;
    }
    let serialized = serde_json::to_string_pretty(settings).map_err(|e| {
        AppError::new(
            ErrorCode::SettingsNewerSchema,
            format!("settings serialize error: {e}"),
        )
    })?;

    let tmp_path = path.with_extension("json.tmp");
    {
        let mut file = fs::File::create(&tmp_path).map_err(|e| {
            AppError::new(
                ErrorCode::SettingsNewerSchema,
                format!("cannot create temp settings file: {e}"),
            )
        })?;
        file.write_all(serialized.as_bytes()).map_err(|e| {
            AppError::new(
                ErrorCode::SettingsNewerSchema,
                format!("failed writing temp settings: {e}"),
            )
        })?;
        file.sync_all().map_err(|e| {
            AppError::new(
                ErrorCode::SettingsNewerSchema,
                format!("fsync failed for temp settings: {e}"),
            )
        })?;
    }

    // On Windows, rename fails if destination already exists; swap via backup safely.
    if path.exists() {
        let backup = path.with_extension("json.bak");
        let _ = fs::copy(path, &backup);
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp_path, path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        AppError::new(
            ErrorCode::SettingsNewerSchema,
            format!("atomic settings replace failed: {e}"),
        )
    })?;
    Ok(())
}

pub fn save_secret_to_keyring(account: &str, secret: &str) -> Result<(), AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, account).map_err(|e| {
        AppError::new(
            ErrorCode::MissingCredential,
            format!("keyring init failed: {e}"),
        )
    })?;
    entry.set_password(secret).map_err(|e| {
        AppError::new(
            ErrorCode::MissingCredential,
            format!("keyring write failed: {e}"),
        )
    })
}

pub fn load_secret_from_keyring(account: &str) -> Result<Option<String>, AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, account).map_err(|e| {
        AppError::new(
            ErrorCode::MissingCredential,
            format!("keyring init failed: {e}"),
        )
    })?;
    match entry.get_password() {
        Ok(val) if !val.trim().is_empty() => Ok(Some(val)),
        Ok(_) => Ok(None),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::new(
            ErrorCode::MissingCredential,
            format!("keyring read failed: {e}"),
        )),
    }
}

/// Manages annotated temporary PNGs with minimum retention (recent 20 files OR 24 hours)
/// and byte quota so pasted local file paths remain readable across app restarts.
pub struct TempCaptureStore {
    dir: PathBuf,
    min_keep_count: usize,
    min_keep_age: Duration,
    max_total_bytes: u64,
}

impl TempCaptureStore {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            min_keep_count: 20,
            min_keep_age: Duration::from_secs(24 * 60 * 60),
            max_total_bytes: 200 * 1024 * 1024,
        }
    }

    pub fn save_annotated_png(&self, capture_id: &str, png_bytes: &[u8]) -> Result<PathBuf, AppError> {
        fs::create_dir_all(&self.dir).map_err(|e| {
            AppError::new(
                ErrorCode::ImageInvalidOrTooLarge,
                format!("cannot create temp dir: {e}"),
            )
        })?;
        let safe_id: String = capture_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .take(64)
            .collect();
        let file_path = self.dir.join(format!("{}.png", if safe_id.is_empty() { "capture" } else { &safe_id }));
        fs::write(&file_path, png_bytes).map_err(|e| {
            AppError::new(
                ErrorCode::ImageInvalidOrTooLarge,
                format!("failed writing annotated png: {e}"),
            )
        })?;
        let _ = self.cleanup_expired();
        Ok(file_path)
    }

    pub fn cleanup_expired(&self) -> Result<usize, std::io::Error> {
        if !self.dir.exists() {
            return Ok(0);
        }
        let now = SystemTime::now();
        let mut entries: Vec<(PathBuf, SystemTime, u64)> = Vec::new();
        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("png") {
                continue;
            }
            let meta = entry.metadata()?;
            let modified = meta.modified().unwrap_or(UNIX_EPOCH);
            entries.push((path, modified, meta.len()));
        }
        // Newest first
        entries.sort_by(|a, b| b.1.cmp(&a.1));

        let mut total_bytes: u64 = 0;
        let mut removed = 0usize;
        for (idx, (path, modified, size)) in entries.into_iter().enumerate() {
            let age = now.duration_since(modified).unwrap_or(Duration::ZERO);
            let within_count = idx < self.min_keep_count;
            let within_age = age < self.min_keep_age;
            let over_quota = total_bytes.saturating_add(size) > self.max_total_bytes;

            if over_quota || (!within_count && !within_age) {
                if fs::remove_file(&path).is_ok() {
                    removed += 1;
                    continue;
                }
            }
            total_bytes = total_bytes.saturating_add(size);
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_newer_settings_schema_without_modifying_file() {
        let dir = std::env::temp_dir().join(format!("draw2prompt_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");
        let newer = r#"{"schema_version": 99, "future_field": true}"#;
        fs::write(&file, newer).unwrap();

        let err = load_settings(&file).unwrap_err();
        assert_eq!(err.code, ErrorCode::SettingsNewerSchema);
        assert_eq!(fs::read_to_string(&file).unwrap(), newer);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn saves_and_reloads_settings_atomically() {
        let dir = std::env::temp_dir().join(format!("draw2prompt_test_{}", uuid::Uuid::new_v4()));
        let file = dir.join("settings.json");
        let mut settings = SettingsV1::default();
        assert_eq!(settings.output_language, OutputLanguage::En);
        settings.last_capture_mode = CaptureRegionMode::Window;
        settings.output_language = OutputLanguage::Ja;
        settings.edge_snap_strength_pct = 75;

        save_settings_atomic(&file, &settings).unwrap();
        let loaded = load_settings(&file).unwrap();
        assert_eq!(loaded.last_capture_mode, CaptureRegionMode::Window);
        assert_eq!(loaded.output_language, OutputLanguage::Ja);
        assert_eq!(loaded.edge_snap_strength_pct, 75);

        for (lang, expected) in [
            (OutputLanguage::En, "\"en\""),
            (OutputLanguage::Zh, "\"zh\""),
            (OutputLanguage::Ja, "\"ja\""),
            (OutputLanguage::Ko, "\"ko\""),
        ] {
            let serialized = serde_json::to_string(&lang).unwrap();
            assert_eq!(serialized, expected);
            let roundtrip: OutputLanguage = serde_json::from_str(&serialized).unwrap();
            assert_eq!(roundtrip, lang);
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn temp_store_preserves_recent_png_files_within_retention() {
        let dir = std::env::temp_dir().join(format!("draw2prompt_tmp_{}", uuid::Uuid::new_v4()));
        let store = TempCaptureStore::new(dir.clone());
        let saved = store.save_annotated_png("cap_1", &[1, 2, 3, 4]).unwrap();
        assert!(saved.exists());
        assert_eq!(store.cleanup_expired().unwrap(), 0);
        assert!(saved.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
