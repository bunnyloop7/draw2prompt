use crate::errors::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use ts_rs::TS;

pub const CURRENT_SETTINGS_SCHEMA_VERSION: u32 = 1;
/// Terms/privacy review revision users consent to. Changing it re-requests consent.
pub const CONSENT_POLICY_REVISION: &str = "v1.0-2026-12";
const KEYRING_SERVICE: &str = "io.github.bunnyloop7.draw2prompt";

pub const MIN_PROVIDER_TIMEOUT_MS: u32 = 5_000;
pub const MAX_PROVIDER_TIMEOUT_MS: u32 = 300_000;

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

/// Host-agent execution policy embedded in Mode 0 output (`confirm_first` default).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, Default)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum ExecutionPolicy {
    #[default]
    ConfirmFirst,
    FastProceed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS, Default)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum ExportResolutionPreset {
    #[default]
    Original,
    #[serde(rename = "logical_1x")]
    Logical1x,
    VisionStandard,
    VisionHigh,
    #[serde(rename = "max_2048")]
    Max2048,
}

impl<'de> Deserialize<'de> for ExportResolutionPreset {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let val = serde_json::Value::deserialize(deserializer)?;
        Ok(match val.as_str() {
            Some("logical_1x") => Self::Logical1x,
            Some("vision_standard" | "max_1568") => Self::VisionStandard,
            Some("vision_high") => Self::VisionHigh,
            Some("max_2048") => Self::Max2048,
            _ => Self::Original,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS, Default)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum CoordinateStyle {
    #[default]
    Percent,
    PercentAndPx,
}

impl<'de> Deserialize<'de> for CoordinateStyle {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        let val = serde_json::Value::deserialize(deserializer)?;
        Ok(match val.as_str() {
            Some("percent_and_px") => Self::PercentAndPx,
            _ => Self::Percent,
        })
    }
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

/// `binary_found` means the free pre-flight found the prerequisites (CLI binary, or for
/// Mode 1 a valid endpoint plus key/local server); `verified` requires an approved live doctor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum ConnectionStatus {
    Unchecked,
    BinaryFound,
    Verified,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(default)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct UserConsentRecord {
    pub accepted: bool,
    pub policy_revision: String,
    pub accepted_endpoint_or_binary: String,
    pub accepted_model: String,
    #[ts(type = "number | null")]
    pub accepted_at_epoch_sec: Option<u64>,
}

impl Default for UserConsentRecord {
    fn default() -> Self {
        Self {
            accepted: false,
            policy_revision: CONSENT_POLICY_REVISION.to_string(),
            accepted_endpoint_or_binary: String::new(),
            accepted_model: String::new(),
            accepted_at_epoch_sec: None,
        }
    }
}

/// Rust-owned verification state. `save_settings` never accepts these fields from the
/// WebView; they change only through diagnose / doctor / consent / CLI key IPC commands.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(default)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct ProviderVerificationState {
    pub adapter_support: AdapterSupportTier,
    pub connection_status: ConnectionStatus,
    pub user_consent: UserConsentRecord,
    pub detected_binary_path: Option<String>,
    pub detected_cli_version: Option<String>,
    pub verification_fingerprint: String,
    /// Mode 1 / Mode 2: whether an OS-keychain API key is stored for this target.
    pub api_key_stored: bool,
    /// Bumped on every key save, replacement, or deletion; part of the verification fingerprint.
    pub api_key_generation: u32,
    /// Non-secret SHA-256 prefix (16 hex chars) of the stored key so external OS-keychain value
    /// replacement invalidates prior verification and consent without persisting the secret.
    pub api_key_digest: String,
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
            api_key_stored: false,
            api_key_generation: 0,
            api_key_digest: String::new(),
        }
    }
}

/// Computes a non-secret 16-hex-char SHA-256 digest of a trimmed API key (empty when absent).
/// Used only to detect key-value replacement in the OS keychain without storing any secret.
pub fn key_digest(secret: Option<&str>) -> String {
    let Some(trimmed) = secret.map(str::trim).filter(|s| !s.is_empty()) else {
        return String::new();
    };
    let mut input = Vec::with_capacity(18 + trimmed.len());
    input.extend_from_slice(b"draw2prompt-key-v1:");
    input.extend_from_slice(trimmed.as_bytes());
    let hash = sha256(&input);
    let mut hex = String::with_capacity(16);
    for b in &hash[..8] {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

pub(crate) fn sha256(data: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());
    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[4 * i], chunk[4 * i + 1], chunk[4 * i + 2], chunk[4 * i + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        for (slot, delta) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
            *slot = slot.wrapping_add(delta);
        }
    }
    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[4 * i..4 * i + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum Mode1ProviderKind {
    OpenaiCompatible,
    Gemini,
    Anthropic,
    /// OpenCode Zen (`https://opencode.ai/zen/v1`, model ids `opencode/*`).
    Opencode,
    /// OpenCode Go subscription (`https://opencode.ai/zen/go/v1`, model ids `opencode-go/*`).
    OpencodeGo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(default)]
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(default)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct Mode2Config {
    pub active_cli: AgentHostId,
    pub model_id: String,
    pub timeout_ms: u32,
    /// Keyed by the snake_case `AgentHostId` (e.g. `claude_code`).
    pub cli_states: BTreeMap<String, ProviderVerificationState>,
}

impl Default for Mode2Config {
    fn default() -> Self {
        Self {
            active_cli: AgentHostId::ClaudeCode,
            model_id: String::new(),
            timeout_ms: 45_000,
            cli_states: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(default)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct SettingsV1 {
    pub schema_version: u32,
    pub last_capture_mode: CaptureRegionMode,
    pub global_shortcut: String,
    pub active_profile: OutputProfileId,
    pub active_host: AgentHostId,
    pub output_language: OutputLanguage,
    pub execution_policy: ExecutionPolicy,
    /// Canvas command id -> `[Mod+][Shift+][Alt+]<KeyboardEvent.code>` bindings overriding defaults.
    pub internal_shortcuts: BTreeMap<String, Vec<String>>,
    pub skill_installed_by_host: HashMap<String, bool>,
    pub render_memo_labels_on_image: bool,
    pub wsl_path_conversion: bool,
    pub export_resolution_preset: ExportResolutionPreset,
    pub coordinate_style: CoordinateStyle,
    pub agent_handoff_enabled: bool,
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
            execution_policy: ExecutionPolicy::ConfirmFirst,
            internal_shortcuts: BTreeMap::new(),
            skill_installed_by_host: HashMap::new(),
            render_memo_labels_on_image: true,
            wsl_path_conversion: false,
            export_resolution_preset: ExportResolutionPreset::Original,
            coordinate_style: CoordinateStyle::Percent,
            agent_handoff_enabled: false,
            edge_snap_strength_pct: 50,
            launch_on_startup: false,
            default_enter_backend: DefaultEnterBackend::Mode0,
            mode1: Mode1Config::default(),
            mode2: Mode2Config::default(),
        }
    }
}

// ---------------------------------------------------------------------------
// Internal (in-overlay) shortcut validation — mirrors packages/core/src/commands/shortcuts.ts
// ---------------------------------------------------------------------------

pub const CANVAS_COMMAND_IDS: &[&str] = &[
    "confirm_copy_primary",
    "confirm_copy_secondary",
    "cancel_overlay",
    "open_editor",
    "edit_selected_memo",
    "cycle_last_shape_kind",
    "delete_selected",
    "undo",
    "redo",
    "set_semantic_1",
    "set_semantic_2",
    "set_semantic_3",
    "set_semantic_4",
    "set_semantic_5",
    "set_semantic_default",
    "toggle_redact_tool",
    "toggle_pin_tool",
    "pick_color",
    "add_to_bundle",
];

pub const REQUIRED_CANVAS_COMMANDS: &[&str] = &["confirm_copy_primary", "cancel_overlay"];

pub fn default_internal_shortcuts() -> BTreeMap<&'static str, Vec<&'static str>> {
    BTreeMap::from([
        ("confirm_copy_primary", vec!["Enter"]),
        ("confirm_copy_secondary", vec!["Shift+Enter"]),
        ("cancel_overlay", vec!["Escape"]),
        ("open_editor", vec!["KeyE"]),
        ("edit_selected_memo", vec!["KeyM"]),
        ("cycle_last_shape_kind", vec!["Tab"]),
        ("delete_selected", vec!["Delete", "Backspace"]),
        ("undo", vec!["Mod+KeyZ"]),
        ("redo", vec!["Mod+Shift+KeyZ", "Mod+KeyY"]),
        ("set_semantic_1", vec!["Digit1"]),
        ("set_semantic_2", vec!["Digit2"]),
        ("set_semantic_3", vec!["Digit3"]),
        ("set_semantic_4", vec!["Digit4"]),
        ("set_semantic_5", vec!["Digit5"]),
        ("set_semantic_default", vec!["Digit0"]),
        ("toggle_redact_tool", vec!["KeyR"]),
        ("toggle_pin_tool", vec!["KeyP"]),
        ("pick_color", vec!["KeyC"]),
        ("add_to_bundle", vec!["KeyB"]),
    ])
}

fn is_valid_key_code(code: &str) -> bool {
    const NAMED: &[&str] = &[
        "Enter", "NumpadEnter", "Escape", "Tab", "Delete", "Backspace", "Space", "Insert", "Home",
        "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Minus",
        "Equal", "BracketLeft", "BracketRight", "Semicolon", "Quote", "Comma", "Period", "Slash",
        "Backslash", "Backquote",
    ];
    if NAMED.contains(&code) {
        return true;
    }
    let one_suffix = |prefix: &str, ok: fn(u8) -> bool| {
        code.strip_prefix(prefix)
            .map(|rest| rest.len() == 1 && ok(rest.as_bytes()[0]))
            .unwrap_or(false)
    };
    if one_suffix("Key", |b| b.is_ascii_uppercase())
        || one_suffix("Digit", |b| b.is_ascii_digit())
        || one_suffix("Numpad", |b| b.is_ascii_digit())
    {
        return true;
    }
    if let Some(n) = code.strip_prefix('F') {
        if !n.is_empty() && !n.starts_with('0') && n.bytes().all(|b| b.is_ascii_digit()) {
            if let Ok(v) = n.parse::<u8>() {
                return (1..=24).contains(&v);
            }
        }
    }
    false
}

/// Normalizes `[Mod+][Shift+][Alt+]<code>` (modifier order-insensitive). `None` if invalid.
pub fn normalize_key_binding(binding: &str) -> Option<String> {
    if binding.is_empty() || binding.len() > 48 {
        return None;
    }
    let mut parts: Vec<&str> = binding.split('+').collect();
    let code = parts.pop()?;
    if !is_valid_key_code(code) {
        return None;
    }
    let (mut m, mut s, mut a) = (false, false, false);
    for p in parts {
        match p {
            "Mod" if !m => m = true,
            "Shift" if !s => s = true,
            "Alt" if !a => a = true,
            _ => return None,
        }
    }
    Some(format!(
        "{}{}{}{}",
        if m { "Mod+" } else { "" },
        if s { "Shift+" } else { "" },
        if a { "Alt+" } else { "" },
        code
    ))
}

/// Rejects unknown commands, malformed bindings, unbinding required commands and conflicts
/// (two commands sharing one binding after merging with defaults).
pub fn validate_internal_shortcuts(overrides: &BTreeMap<String, Vec<String>>) -> Result<(), AppError> {
    let mut merged: BTreeMap<String, Vec<String>> = default_internal_shortcuts()
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.into_iter().map(String::from).collect()))
        .collect();
    for (command, bindings) in overrides {
        if !CANVAS_COMMAND_IDS.contains(&command.as_str()) {
            return Err(AppError::new(
                ErrorCode::HotkeyConflict,
                format!("unknown internal shortcut command '{command}'"),
            ));
        }
        if bindings.is_empty() && REQUIRED_CANVAS_COMMANDS.contains(&command.as_str()) {
            return Err(AppError::new(
                ErrorCode::HotkeyConflict,
                format!("'{command}' must keep at least one key binding"),
            ));
        }
        let mut normalized = Vec::new();
        for b in bindings {
            let n = normalize_key_binding(b).ok_or_else(|| {
                AppError::new(
                    ErrorCode::HotkeyConflict,
                    format!("invalid key binding '{b}' for '{command}' (use [Mod+][Shift+][Alt+]<KeyboardEvent.code>)"),
                )
            })?;
            if !normalized.contains(&n) {
                normalized.push(n);
            }
        }
        merged.insert(command.clone(), normalized);
    }
    let mut owner: HashMap<String, String> = HashMap::new();
    for command in CANVAS_COMMAND_IDS {
        for b in merged.get(*command).into_iter().flatten() {
            if let Some(prev) = owner.get(b) {
                if prev != command {
                    return Err(AppError::new(
                        ErrorCode::HotkeyConflict,
                        format!("key binding '{b}' is assigned to both '{prev}' and '{command}'"),
                    ));
                }
            } else {
                owner.insert(b.clone(), command.to_string());
            }
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Settings load (migration / corruption recovery / newer-schema protection) and atomic save
// ---------------------------------------------------------------------------

/// Clamps values a hand-edited or older settings file may carry out of range.
pub fn sanitize_settings(settings: &mut SettingsV1) {
    settings.schema_version = CURRENT_SETTINGS_SCHEMA_VERSION;
    settings.edge_snap_strength_pct = settings.edge_snap_strength_pct.min(100);
    settings.mode1.timeout_ms = settings
        .mode1
        .timeout_ms
        .clamp(MIN_PROVIDER_TIMEOUT_MS, MAX_PROVIDER_TIMEOUT_MS);
    settings.mode2.timeout_ms = settings
        .mode2
        .timeout_ms
        .clamp(MIN_PROVIDER_TIMEOUT_MS, MAX_PROVIDER_TIMEOUT_MS);
    if settings.global_shortcut.trim().is_empty() {
        settings.global_shortcut = SettingsV1::default().global_shortcut;
    }
    if validate_internal_shortcuts(&settings.internal_shortcuts).is_err() {
        let mut user_keys: std::collections::HashSet<String> = std::collections::HashSet::new();
        for bindings in settings.internal_shortcuts.values() {
            for b in bindings {
                if let Some(n) = normalize_key_binding(b) {
                    user_keys.insert(n);
                }
            }
        }
        for (cmd, defaults) in default_internal_shortcuts() {
            if !settings.internal_shortcuts.contains_key(cmd)
                && !REQUIRED_CANVAS_COMMANDS.contains(&cmd)
                && defaults.iter().any(|d| user_keys.contains(*d))
            {
                settings.internal_shortcuts.insert(cmd.to_string(), Vec::new());
            }
        }
        if validate_internal_shortcuts(&settings.internal_shortcuts).is_err() {
            settings.internal_shortcuts.clear();
        }
    }
    if matches!(settings.mode2.active_cli, AgentHostId::Kiro | AgentHostId::Generic) {
        settings.mode2.active_cli = AgentHostId::ClaudeCode;
        settings.mode2.model_id.clear();
        if settings.default_enter_backend == DefaultEnterBackend::Mode2 {
            settings.default_enter_backend = DefaultEnterBackend::Mode0;
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SettingsLoadNote {
    Fresh,
    Loaded,
    Migrated { from_version: u32, backup: PathBuf },
    RecoveredCorrupt { backup: PathBuf },
    NewerSchemaProtected,
    Unreadable,
}

pub struct SettingsLoad {
    pub settings: SettingsV1,
    pub note: SettingsLoadNote,
    /// When set, `save_settings_atomic` must not run: the on-disk file is newer or unreadable.
    pub persist_blocked: Option<AppError>,
}

fn backup_copy(path: &Path, suffix: &str) -> std::io::Result<PathBuf> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "settings.json".to_string());
    let backup = path.with_file_name(format!("{name}.{suffix}.bak"));
    fs::copy(path, &backup)?;
    Ok(backup)
}

fn epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Contract 10: reject newer schema without touching the file, back up the original before
/// migrating, and back up (never silently discard) corrupt files before falling back to defaults.
pub fn load_settings_with_recovery(path: &Path) -> SettingsLoad {
    if !path.exists() {
        return SettingsLoad {
            settings: SettingsV1::default(),
            note: SettingsLoadNote::Fresh,
            persist_blocked: None,
        };
    }
    let raw = match fs::read_to_string(path) {
        Ok(r) => r,
        Err(e) => {
            return SettingsLoad {
                settings: SettingsV1::default(),
                note: SettingsLoadNote::Unreadable,
                persist_blocked: Some(AppError::new(
                    ErrorCode::SettingsWriteFailed,
                    format!("existing settings file is unreadable ({e}); it will not be overwritten"),
                )),
            }
        }
    };

    let recover_corrupt = || match backup_copy(path, &format!("corrupt-{}", epoch_secs())) {
        Ok(backup) => SettingsLoad {
            settings: SettingsV1::default(),
            note: SettingsLoadNote::RecoveredCorrupt { backup },
            persist_blocked: None,
        },
        Err(e) => SettingsLoad {
            settings: SettingsV1::default(),
            note: SettingsLoadNote::Unreadable,
            persist_blocked: Some(AppError::new(
                ErrorCode::SettingsWriteFailed,
                format!("corrupt settings could not be backed up ({e}); not overwriting"),
            )),
        },
    };

    let mut val: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return recover_corrupt(),
    };
    let version = val
        .get("schema_version")
        .and_then(|v| v.as_u64())
        .unwrap_or(0)
        .min(u32::MAX as u64) as u32;

    if version > CURRENT_SETTINGS_SCHEMA_VERSION {
        return SettingsLoad {
            settings: SettingsV1::default(),
            note: SettingsLoadNote::NewerSchemaProtected,
            persist_blocked: Some(AppError::new(
                ErrorCode::SettingsNewerSchema,
                format!(
                    "settings schema_version {version} is newer than supported {CURRENT_SETTINGS_SCHEMA_VERSION}; file left untouched"
                ),
            )),
        };
    }

    if let Some(flag) = val.get_mut("agent_handoff_enabled").filter(|v| !v.is_boolean()) {
        *flag = serde_json::Value::Bool(false);
    }
    let mut parsed: SettingsV1 = match serde_json::from_value(val) {
        Ok(p) => p,
        Err(_) => return recover_corrupt(),
    };
    sanitize_settings(&mut parsed);

    if version < CURRENT_SETTINGS_SCHEMA_VERSION {
        let backup = match backup_copy(path, &format!("v{version}")) {
            Ok(b) => b,
            Err(e) => {
                return SettingsLoad {
                    settings: parsed,
                    note: SettingsLoadNote::Unreadable,
                    persist_blocked: Some(AppError::new(
                        ErrorCode::SettingsWriteFailed,
                        format!("migration backup failed ({e}); original kept"),
                    )),
                }
            }
        };
        if let Err(e) = save_settings_atomic(path, &parsed) {
            return SettingsLoad {
                settings: parsed,
                note: SettingsLoadNote::Migrated { from_version: version, backup },
                persist_blocked: Some(e),
            };
        }
        return SettingsLoad {
            settings: parsed,
            note: SettingsLoadNote::Migrated { from_version: version, backup },
            persist_blocked: None,
        };
    }

    SettingsLoad {
        settings: parsed,
        note: SettingsLoadNote::Loaded,
        persist_blocked: None,
    }
}

/// Strict loader: newer schema is an error, everything else follows `load_settings_with_recovery`.
pub fn load_settings(path: &Path) -> Result<SettingsV1, AppError> {
    let loaded = load_settings_with_recovery(path);
    match loaded.persist_blocked {
        Some(err) if err.code == ErrorCode::SettingsNewerSchema => Err(err),
        _ => Ok(loaded.settings),
    }
}

/// Writes `bytes` to a unique temp file next to `path`, fsyncs it and atomically renames it over
/// `path` (std::fs::rename replaces existing files on Windows via MoveFileExW/REPLACE_EXISTING).
/// The previous file stays intact if any step fails.
pub fn write_file_atomic(path: &Path, bytes: &[u8]) -> Result<(), AppError> {
    let fail = |what: &str, e: std::io::Error| {
        AppError::new(ErrorCode::SettingsWriteFailed, format!("{what}: {e}"))
    };
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    fs::create_dir_all(&parent).map_err(|e| fail("cannot create settings dir", e))?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "settings.json".to_string());
    let tmp_path = parent.join(format!(".{name}.tmp-{}", uuid::Uuid::new_v4().simple()));
    let write_result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&tmp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(e) = write_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(fail("failed writing temp settings", e));
    }
    if let Err(e) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(fail("atomic settings replace failed", e));
    }
    #[cfg(unix)]
    {
        if let Ok(dir) = fs::File::open(&parent) {
            let _ = dir.sync_all();
        }
    }
    Ok(())
}

pub fn save_settings_atomic(path: &Path, settings: &SettingsV1) -> Result<(), AppError> {
    let serialized = serde_json::to_string_pretty(settings).map_err(|e| {
        AppError::new(
            ErrorCode::SettingsWriteFailed,
            format!("settings serialize error: {e}"),
        )
    })?;
    write_file_atomic(path, serialized.as_bytes())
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

pub fn delete_secret_from_keyring(account: &str) -> Result<(), AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, account).map_err(|e| {
        AppError::new(
            ErrorCode::MissingCredential,
            format!("keyring init failed: {e}"),
        )
    })?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::new(
            ErrorCode::MissingCredential,
            format!("keyring delete failed: {e}"),
        )),
    }
}

pub fn safe_file_stem(raw: &str) -> String {
    let stem: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(64)
        .collect();
    if stem.is_empty() { "capture".to_string() } else { stem }
}

const STALE_TEMP_FILE_AGE: Duration = Duration::from_secs(60 * 60);
pub(crate) const MAX_HANDOFF_RECORD_BYTES: u64 = 16 * 1024 * 1024;

struct RetentionGroup {
    record: Option<PathBuf>,
    references: Vec<String>,
    owned_pngs: Vec<String>,
    modified: SystemTime,
    size: u64,
}

/// Manages annotated temporary PNGs with minimum retention (recent 20 results OR 24 hours)
/// and byte quota so pasted local file paths remain readable across app restarts.
pub struct TempCaptureStore {
    dir: PathBuf,
    min_keep_count: usize,
    min_keep_age: Duration,
    max_total_bytes: u64,
}

impl TempCaptureStore {
    pub fn new(dir: PathBuf) -> Self {
        Self::with_limits(dir, 20, Duration::from_secs(24 * 60 * 60), 200 * 1024 * 1024)
    }

    pub fn with_limits(dir: PathBuf, min_keep_count: usize, min_keep_age: Duration, max_total_bytes: u64) -> Self {
        Self { dir, min_keep_count, min_keep_age, max_total_bytes }
    }

    pub fn save_annotated_png(&self, capture_id: &str, png_bytes: &[u8]) -> Result<PathBuf, AppError> {
        fs::create_dir_all(&self.dir).map_err(|e| {
            AppError::new(
                ErrorCode::ImageInvalidOrTooLarge,
                format!("cannot create temp dir: {e}"),
            )
        })?;
        let file_path = self.dir.join(format!("{}.png", safe_file_stem(capture_id)));
        write_file_atomic(&file_path, png_bytes).map_err(|e| {
            AppError::new(
                ErrorCode::ImageInvalidOrTooLarge,
                format!("failed writing annotated png: {}", e.detail),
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
        let age = |t: SystemTime| now.duration_since(t).unwrap_or(Duration::ZERO);
        let mut removed = 0usize;
        let mut pngs: HashMap<String, (SystemTime, u64)> = HashMap::new();
        let mut records: Vec<(PathBuf, SystemTime, u64, Option<Vec<String>>)> = Vec::new();
        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            let Ok(name) = entry.file_name().into_string() else { continue };
            let meta = entry.metadata()?;
            if !meta.is_file() {
                continue;
            }
            let modified = meta.modified().unwrap_or(UNIX_EPOCH);
            let path = entry.path();
            if name.starts_with('.') && name.contains(".tmp-") {
                if age(modified) > STALE_TEMP_FILE_AGE && fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
            } else if name.ends_with(crate::handoff::HANDOFF_SUFFIX) {
                let references = (meta.len() <= MAX_HANDOFF_RECORD_BYTES)
                    .then(|| fs::read(&path).ok())
                    .flatten()
                    .and_then(|bytes| crate::handoff::referenced_png_files(&bytes));
                records.push((path, modified, meta.len(), references));
            } else if path.extension().and_then(|e| e.to_str()) == Some("png") {
                pngs.insert(name, (modified, meta.len()));
            }
        }

        records.sort_by(|a, b| b.1.cmp(&a.1));
        let mut claimed: HashSet<String> = HashSet::new();
        let mut groups: Vec<RetentionGroup> = Vec::new();
        for (path, modified, size, references) in records {
            let Some(references) = references.filter(|r| r.iter().all(|f| pngs.contains_key(f))) else {
                if fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
                continue;
            };
            let mut group = RetentionGroup { record: Some(path), references: references.clone(), owned_pngs: Vec::new(), modified, size };
            for file in references {
                if claimed.insert(file.clone()) {
                    let (png_modified, png_size) = pngs[&file];
                    group.modified = group.modified.max(png_modified);
                    group.size = group.size.saturating_add(png_size);
                    group.owned_pngs.push(file);
                }
            }
            groups.push(group);
        }
        for (name, (modified, size)) in &pngs {
            if !claimed.contains(name) {
                groups.push(RetentionGroup {
                    record: None,
                    references: Vec::new(),
                    owned_pngs: vec![name.clone()],
                    modified: *modified,
                    size: *size,
                });
            }
        }
        // Newest first
        groups.sort_by(|a, b| b.modified.cmp(&a.modified));

        let mut total_bytes: u64 = 0;
        let mut kept_records: Vec<(PathBuf, Vec<String>)> = Vec::new();
        for (idx, group) in groups.into_iter().enumerate() {
            let within_count = idx < self.min_keep_count;
            let within_age = age(group.modified) < self.min_keep_age;
            let over_quota = total_bytes.saturating_add(group.size) > self.max_total_bytes;

            if over_quota || (!within_count && !within_age) {
                let record_removed = match &group.record {
                    Some(record) => fs::remove_file(record).is_ok(),
                    None => true,
                };
                if record_removed {
                    removed += usize::from(group.record.is_some());
                    for file in &group.owned_pngs {
                        if fs::remove_file(self.dir.join(file)).is_ok() {
                            removed += 1;
                        }
                    }
                    continue;
                }
            }
            total_bytes = total_bytes.saturating_add(group.size);
            if let Some(record) = group.record {
                kept_records.push((record, group.references));
            }
        }
        for (record, references) in kept_records {
            if references.iter().any(|f| !self.dir.join(f).is_file()) && fs::remove_file(&record).is_ok() {
                removed += 1;
            }
        }
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("draw2prompt_{tag}_{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rejects_newer_settings_schema_without_modifying_file() {
        let dir = temp_dir("newer");
        let file = dir.join("settings.json");
        let newer = r#"{"schema_version": 99, "future_field": true}"#;
        fs::write(&file, newer).unwrap();

        let err = load_settings(&file).unwrap_err();
        assert_eq!(err.code, ErrorCode::SettingsNewerSchema);
        let loaded = load_settings_with_recovery(&file);
        assert_eq!(loaded.note, SettingsLoadNote::NewerSchemaProtected);
        assert_eq!(
            loaded.persist_blocked.map(|e| e.code),
            Some(ErrorCode::SettingsNewerSchema)
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), newer);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn saves_and_reloads_settings_atomically_with_policy_and_shortcuts() {
        let dir = temp_dir("save");
        let file = dir.join("settings.json");
        let mut settings = SettingsV1::default();
        assert_eq!(settings.output_language, OutputLanguage::En);
        assert_eq!(settings.execution_policy, ExecutionPolicy::ConfirmFirst);
        assert_eq!(settings.default_enter_backend, DefaultEnterBackend::Mode0);
        assert!(!settings.launch_on_startup);
        settings.last_capture_mode = CaptureRegionMode::Window;
        settings.output_language = OutputLanguage::Ja;
        settings.edge_snap_strength_pct = 75;
        settings.execution_policy = ExecutionPolicy::FastProceed;
        settings
            .internal_shortcuts
            .insert("open_editor".into(), vec!["Shift+KeyE".into()]);

        save_settings_atomic(&file, &settings).unwrap();
        // Second save replaces the existing file in place (no delete-then-rename window).
        settings.edge_snap_strength_pct = 80;
        save_settings_atomic(&file, &settings).unwrap();
        let loaded = load_settings(&file).unwrap();
        assert_eq!(loaded, settings);
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| n != "settings.json")
            .collect();
        assert!(leftovers.is_empty(), "unexpected temp files: {leftovers:?}");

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
        assert_eq!(
            serde_json::to_string(&ExecutionPolicy::FastProceed).unwrap(),
            "\"fast_proceed\""
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn failed_atomic_replace_keeps_previous_file_and_removes_temp() {
        let dir = temp_dir("atomic_fail");
        // Target path is an existing non-empty directory: rename must fail.
        let target = dir.join("settings.json");
        fs::create_dir_all(target.join("child")).unwrap();
        let err = write_file_atomic(&target, b"{}").unwrap_err();
        assert_eq!(err.code, ErrorCode::SettingsWriteFailed);
        assert!(target.join("child").is_dir());
        let temps = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .count();
        assert_eq!(temps, 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_legacy_settings_with_backup_and_fills_new_fields() {
        let dir = temp_dir("migrate");
        let file = dir.join("settings.json");
        // Legacy file: no schema_version, no execution_policy/internal_shortcuts, odd values.
        let legacy = r#"{"last_capture_mode":"fullscreen","output_language":"ko","edge_snap_strength_pct":250,"global_shortcut":""}"#;
        fs::write(&file, legacy).unwrap();
        let loaded = load_settings_with_recovery(&file);
        let SettingsLoadNote::Migrated { from_version, backup } = loaded.note.clone() else {
            panic!("expected migration, got {:?}", loaded.note);
        };
        assert_eq!(from_version, 0);
        assert_eq!(fs::read_to_string(&backup).unwrap(), legacy);
        assert!(loaded.persist_blocked.is_none());
        let s = loaded.settings;
        assert_eq!(s.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        assert_eq!(s.last_capture_mode, CaptureRegionMode::Fullscreen);
        assert_eq!(s.output_language, OutputLanguage::Ko);
        assert_eq!(s.edge_snap_strength_pct, 100);
        assert_eq!(s.execution_policy, ExecutionPolicy::ConfirmFirst);
        assert!(!s.global_shortcut.is_empty());
        let rewritten = load_settings(&file).unwrap();
        assert_eq!(rewritten.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_settings_are_backed_up_instead_of_silently_discarded() {
        let dir = temp_dir("corrupt");
        let file = dir.join("settings.json");
        fs::write(&file, "{ not json").unwrap();
        let loaded = load_settings_with_recovery(&file);
        let SettingsLoadNote::RecoveredCorrupt { backup } = loaded.note else {
            panic!("expected corrupt recovery");
        };
        assert_eq!(fs::read_to_string(backup).unwrap(), "{ not json");
        assert!(loaded.persist_blocked.is_none());
        assert_eq!(loaded.settings, SettingsV1::default());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validates_internal_shortcuts_grammar_required_and_conflicts() {
        let ok = BTreeMap::from([
            ("open_editor".to_string(), vec!["Shift+KeyE".to_string()]),
            ("undo".to_string(), vec!["Alt+Mod+KeyZ".to_string()]),
        ]);
        assert!(validate_internal_shortcuts(&ok).is_ok());
        assert_eq!(normalize_key_binding("Alt+Mod+KeyZ").as_deref(), Some("Mod+Alt+KeyZ"));
        assert_eq!(normalize_key_binding("F12").as_deref(), Some("F12"));
        assert!(normalize_key_binding("Ctrl+KeyE").is_none());
        assert!(normalize_key_binding("ㄷ").is_none());
        assert!(normalize_key_binding("F25").is_none());
        assert!(normalize_key_binding("Mod+Mod+KeyA").is_none());

        let conflict = BTreeMap::from([("edit_selected_memo".to_string(), vec!["KeyE".to_string()])]);
        assert_eq!(
            validate_internal_shortcuts(&conflict).unwrap_err().code,
            ErrorCode::HotkeyConflict
        );
        let unbind_required = BTreeMap::from([("cancel_overlay".to_string(), vec![])]);
        assert!(validate_internal_shortcuts(&unbind_required).is_err());
        let unknown = BTreeMap::from([("format_disk".to_string(), vec!["KeyF".to_string()])]);
        assert!(validate_internal_shortcuts(&unknown).is_err());
        // Unbinding an optional command is allowed.
        let unbind_optional = BTreeMap::from([("toggle_redact_tool".to_string(), vec![])]);
        assert!(validate_internal_shortcuts(&unbind_optional).is_ok());
    }

    #[test]
    fn loads_v1_settings_without_export_preset_or_with_unknown_preset_and_preserves_user_shortcuts() {
        let dir = temp_dir("compat");
        let file = dir.join("settings.json");
        let old_v1 = r#"{"schema_version":1,"output_language":"ko","internal_shortcuts":{"open_editor":["KeyP"]}}"#;
        fs::write(&file, old_v1).unwrap();
        let loaded = load_settings(&file).unwrap();
        assert_eq!(loaded.export_resolution_preset, ExportResolutionPreset::Original);
        assert_eq!(loaded.output_language, OutputLanguage::Ko);
        assert_eq!(loaded.internal_shortcuts.get("open_editor"), Some(&vec!["KeyP".to_string()]));
        assert_eq!(loaded.internal_shortcuts.get("toggle_pin_tool"), Some(&Vec::<String>::new()));

        let unknown_preset = r#"{"schema_version":1,"output_language":"ja","export_resolution_preset":"future_8k"}"#;
        fs::write(&file, unknown_preset).unwrap();
        let loaded2 = load_settings(&file).unwrap();
        assert_eq!(loaded2.export_resolution_preset, ExportResolutionPreset::Original);
        assert_eq!(loaded2.output_language, OutputLanguage::Ja);

        let pre_release = r#"{"schema_version":1,"output_language":"zh","execution_policy":"fast_proceed","export_resolution_preset":"max_1568"}"#;
        fs::write(&file, pre_release).unwrap();
        let loaded3 = load_settings(&file).unwrap();
        assert_eq!(loaded3.export_resolution_preset, ExportResolutionPreset::VisionStandard);
        assert_eq!(loaded3.output_language, OutputLanguage::Zh);
        assert_eq!(loaded3.execution_policy, ExecutionPolicy::FastProceed);
        let rewritten = serde_json::to_value(&loaded3).unwrap();
        assert_eq!(rewritten["export_resolution_preset"], "vision_standard");

        for (raw, preset) in [
            ("vision_standard", ExportResolutionPreset::VisionStandard),
            ("vision_high", ExportResolutionPreset::VisionHigh),
            ("logical_1x", ExportResolutionPreset::Logical1x),
            ("max_2048", ExportResolutionPreset::Max2048),
            ("original", ExportResolutionPreset::Original),
        ] {
            let json = serde_json::to_string(&preset).unwrap();
            assert_eq!(json, format!("\"{raw}\""));
            assert_eq!(serde_json::from_str::<ExportResolutionPreset>(&json).unwrap(), preset);
        }
        for odd in [r#""Max_1568""#, r#""vision""#, "null", "7", r#"{"preset":"vision_high"}"#] {
            assert_eq!(serde_json::from_str::<ExportResolutionPreset>(odd).unwrap(), ExportResolutionPreset::Original);
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn saved_shortcuts_on_the_bundle_default_key_are_kept_and_disable_only_the_bundle_default() {
        let dir = temp_dir("bundle_key");
        let file = dir.join("settings.json");
        let saved = r#"{"schema_version":1,"output_language":"ko","internal_shortcuts":{"toggle_pin_tool":["KeyB"],"pick_color":["Shift+KeyC"]}}"#;
        fs::write(&file, saved).unwrap();
        let loaded = load_settings(&file).unwrap();
        assert_eq!(loaded.output_language, OutputLanguage::Ko);
        assert_eq!(loaded.internal_shortcuts.get("toggle_pin_tool"), Some(&vec!["KeyB".to_string()]));
        assert_eq!(loaded.internal_shortcuts.get("pick_color"), Some(&vec!["Shift+KeyC".to_string()]));
        assert_eq!(loaded.internal_shortcuts.get("add_to_bundle"), Some(&Vec::<String>::new()));
        assert!(validate_internal_shortcuts(&loaded.internal_shortcuts).is_ok());

        fs::write(&file, r#"{"schema_version":1,"internal_shortcuts":{"toggle_pin_tool":["KeyQ"]}}"#).unwrap();
        let free = load_settings(&file).unwrap();
        assert_eq!(free.internal_shortcuts.get("toggle_pin_tool"), Some(&vec!["KeyQ".to_string()]));
        assert!(!free.internal_shortcuts.contains_key("add_to_bundle"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn coordinate_style_defaults_to_percent_and_never_resets_other_settings() {
        let dir = temp_dir("coords");
        let file = dir.join("settings.json");
        let cases = [
            (r#""coordinate_style":"percent_and_px","#, CoordinateStyle::PercentAndPx),
            (r#""coordinate_style":"percent","#, CoordinateStyle::Percent),
            ("", CoordinateStyle::Percent),
            (r#""coordinate_style":"pixels","#, CoordinateStyle::Percent),
            (r#""coordinate_style":"Percent_And_Px","#, CoordinateStyle::Percent),
            (r#""coordinate_style":null,"#, CoordinateStyle::Percent),
            (r#""coordinate_style":3,"#, CoordinateStyle::Percent),
            (r#""coordinate_style":{"style":"percent_and_px"},"#, CoordinateStyle::Percent),
        ];
        for (field, expected) in cases {
            let raw = format!(
                r#"{{"schema_version":1,{field}"output_language":"ko","export_resolution_preset":"vision_high","wsl_path_conversion":true,"internal_shortcuts":{{"open_editor":["KeyP"]}}}}"#
            );
            fs::write(&file, &raw).unwrap();
            let loaded = load_settings_with_recovery(&file);
            assert_eq!(loaded.note, SettingsLoadNote::Loaded, "{field}");
            assert_eq!(loaded.settings.coordinate_style, expected, "{field}");
            assert_eq!(loaded.settings.output_language, OutputLanguage::Ko);
            assert_eq!(loaded.settings.export_resolution_preset, ExportResolutionPreset::VisionHigh);
            assert!(loaded.settings.wsl_path_conversion);
            assert_eq!(loaded.settings.internal_shortcuts.get("open_editor"), Some(&vec!["KeyP".to_string()]));
            assert_eq!(fs::read_to_string(&file).unwrap(), raw);
        }
        assert_eq!(SettingsV1::default().coordinate_style, CoordinateStyle::Percent);
        let mut on = SettingsV1::default();
        on.coordinate_style = CoordinateStyle::PercentAndPx;
        save_settings_atomic(&file, &on).unwrap();
        assert_eq!(serde_json::from_str::<serde_json::Value>(&fs::read_to_string(&file).unwrap()).unwrap()["coordinate_style"], "percent_and_px");
        assert_eq!(load_settings(&file).unwrap().coordinate_style, CoordinateStyle::PercentAndPx);
        assert_eq!(serde_json::to_string(&CoordinateStyle::Percent).unwrap(), r#""percent""#);
        let _ = fs::remove_dir_all(&dir);
    }

    fn set_age(path: &Path, age_secs: u64) {
        let file = fs::File::options().write(true).open(path).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(age_secs)).unwrap();
    }

    fn write_aged(dir: &Path, name: &str, bytes: &[u8], age_secs: u64) {
        fs::write(dir.join(name), bytes).unwrap();
        set_age(&dir.join(name), age_secs);
    }

    fn record_json(pngs: &[&str]) -> String {
        let images: Vec<_> = pngs.iter().map(|p| serde_json::json!({ "png_file": p, "png_size": 1, "png_sha256": "", "geometry": {} })).collect();
        serde_json::json!({ "schema": "draw2prompt/handoff", "handoff_version": 1, "images": images }).to_string()
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut out: Vec<_> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        out.sort();
        out
    }

    #[test]
    fn temp_store_retains_handoff_records_with_their_pngs_as_one_result() {
        let dir = temp_dir("retention_groups");
        let hour = 3600;
        for i in 0..5u64 {
            let age = 2 * hour + i * 60;
            write_aged(&dir, &format!("cap_{i}.png"), &[1, 2, 3], age + 1);
            write_aged(&dir, &format!("cap_{i}.handoff.json"), record_json(&[&format!("cap_{i}.png")]).as_bytes(), age);
        }
        write_aged(&dir, "cap_b1.png", &[1], 2 * hour - 30);
        write_aged(&dir, "cap_b2.png", &[1], 2 * hour - 30);
        write_aged(&dir, "bundle_1.handoff.json", record_json(&["cap_b1.png", "cap_b2.png"]).as_bytes(), 2 * hour - 40);
        write_aged(&dir, "legacy_new.png", &[9], 2 * hour - 10);
        write_aged(&dir, "legacy_old.png", &[9], 3 * hour);

        let store = TempCaptureStore::with_limits(dir.clone(), 3, Duration::from_secs(hour), u64::MAX);
        assert_eq!(store.cleanup_expired().unwrap(), 9);
        assert_eq!(
            names(&dir),
            ["bundle_1.handoff.json", "cap_0.handoff.json", "cap_0.png", "cap_b1.png", "cap_b2.png", "legacy_new.png"]
        );
        assert_eq!(store.cleanup_expired().unwrap(), 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn temp_store_removes_unpaired_corrupt_and_unsafe_records_but_keeps_png_only_results() {
        let dir = temp_dir("retention_unpaired");
        let outside = temp_dir("retention_outside");
        fs::write(outside.join("victim.png"), [7]).unwrap();
        fs::write(dir.join("cap_ok.png"), [1]).unwrap();
        fs::write(dir.join("cap_ok.handoff.json"), record_json(&["cap_ok.png"])).unwrap();
        fs::write(dir.join("cap_missing.handoff.json"), record_json(&["cap_missing.png"])).unwrap();
        fs::write(dir.join("cap_half.png"), [1]).unwrap();
        fs::write(dir.join("bundle_half.handoff.json"), record_json(&["cap_half.png", "cap_gone.png"])).unwrap();
        fs::write(dir.join("cap_corrupt.handoff.json"), "{ not json").unwrap();
        let escape = format!("../{}/victim.png", outside.file_name().unwrap().to_string_lossy());
        fs::write(dir.join("cap_escape.handoff.json"), record_json(&[&escape])).unwrap();
        fs::write(dir.join("cap_legacy.png"), [1]).unwrap();
        write_aged(&dir, ".cap_stale.png.tmp-1", &[1], 2 * 3600);
        fs::write(dir.join(".cap_fresh.handoff.json.tmp-2"), [1]).unwrap();

        let store = TempCaptureStore::new(dir.clone());
        assert_eq!(store.cleanup_expired().unwrap(), 5);
        assert_eq!(
            names(&dir),
            [".cap_fresh.handoff.json.tmp-2", "cap_half.png", "cap_legacy.png", "cap_ok.handoff.json", "cap_ok.png"]
        );
        assert!(outside.join("victim.png").is_file());
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn temp_store_quota_removes_whole_results_and_keeps_legacy_png_retention() {
        let dir = temp_dir("retention_quota");
        write_aged(&dir, "cap_new.png", &[0; 40], 10);
        write_aged(&dir, "cap_new.handoff.json", record_json(&["cap_new.png"]).as_bytes(), 5);
        write_aged(&dir, "cap_mid.png", &[0; 400], 30);
        write_aged(&dir, "cap_mid.handoff.json", record_json(&["cap_mid.png"]).as_bytes(), 20);
        write_aged(&dir, "cap_old.png", &[0; 10], 60);
        let store = TempCaptureStore::with_limits(dir.clone(), 20, Duration::from_secs(24 * 3600), 300);
        assert_eq!(store.cleanup_expired().unwrap(), 2);
        assert_eq!(names(&dir), ["cap_new.handoff.json", "cap_new.png", "cap_old.png"]);

        let legacy = temp_dir("retention_legacy");
        for i in 0..25u64 {
            write_aged(&legacy, &format!("cap_{i:02}.png"), &[1], 2 * 24 * 3600 + i);
        }
        assert_eq!(TempCaptureStore::new(legacy.clone()).cleanup_expired().unwrap(), 5);
        assert_eq!(names(&legacy), (0..20).map(|i| format!("cap_{i:02}.png")).collect::<Vec<_>>());
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&legacy);
    }

    #[test]
    fn agent_handoff_setting_defaults_off_and_odd_values_never_reset_other_settings() {
        let dir = temp_dir("handoff_setting");
        let file = dir.join("settings.json");
        assert!(!SettingsV1::default().agent_handoff_enabled);
        for (field, expected) in [
            ("", false),
            (r#""agent_handoff_enabled":true,"#, true),
            (r#""agent_handoff_enabled":false,"#, false),
            (r#""agent_handoff_enabled":"true","#, false),
            (r#""agent_handoff_enabled":1,"#, false),
            (r#""agent_handoff_enabled":null,"#, false),
            (r#""agent_handoff_enabled":{"on":true},"#, false),
            (r#""future_field":{"x":1},"#, false),
        ] {
            let raw = format!(r#"{{"schema_version":1,{field}"output_language":"ko","coordinate_style":"percent_and_px","internal_shortcuts":{{"open_editor":["KeyP"]}}}}"#);
            fs::write(&file, &raw).unwrap();
            let loaded = load_settings_with_recovery(&file);
            assert_eq!(loaded.note, SettingsLoadNote::Loaded, "{field}");
            assert_eq!(loaded.settings.agent_handoff_enabled, expected, "{field}");
            assert_eq!(loaded.settings.output_language, OutputLanguage::Ko);
            assert_eq!(loaded.settings.coordinate_style, CoordinateStyle::PercentAndPx);
            assert_eq!(loaded.settings.internal_shortcuts.get("open_editor"), Some(&vec!["KeyP".to_string()]));
            assert_eq!(fs::read_to_string(&file).unwrap(), raw);
        }
        let mut on = SettingsV1::default();
        on.agent_handoff_enabled = true;
        save_settings_atomic(&file, &on).unwrap();
        let saved: serde_json::Value = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(saved["agent_handoff_enabled"], true);
        assert!(load_settings(&file).unwrap().agent_handoff_enabled);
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
