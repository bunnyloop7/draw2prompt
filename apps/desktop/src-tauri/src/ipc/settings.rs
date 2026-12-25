//! Settings, credentials, free diagnosis, approval-gated live doctor, consent, gate status,
//! autostart and manual update check. Verification fields are Rust-owned: the WebView can never
//! write them through `save_settings`.

use super::{guard, ANY_UI, MAIN_ONLY};
use crate::errors::{AppError, ErrorCode};
use crate::providers::cli::{self, CliRun, FastDiagnoseReport};
use crate::providers::gate::{self, evaluate_gate, host_key, BackendGateStatus, FingerprintInput};
use crate::providers::mode1::{self, Mode1ProviderPreset};
use crate::providers::models::{claude_alias_fallback, ModelListResult, ModelListSource};
use crate::state::{AppState, AppStateInner, DoctorApproval, StartupReport, DOCTOR_APPROVAL_TTL};
use crate::storage::{
    delete_secret_from_keyring, load_secret_from_keyring, sanitize_settings, save_secret_to_keyring, save_settings_atomic,
    validate_internal_shortcuts, AdapterSupportTier, AgentHostId, ConnectionStatus,
    DefaultEnterBackend, Mode1Config, Mode1ProviderKind, ProviderVerificationState, SettingsV1,
    UserConsentRecord, CONSENT_POLICY_REVISION, MAX_PROVIDER_TIMEOUT_MS, MIN_PROVIDER_TIMEOUT_MS,
};
use crate::update::{self, UpdateCheckResult};
use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;
use ts_rs::TS;

pub const ALL_CLI_HOSTS: [AgentHostId; 4] = [
    AgentHostId::Codex,
    AgentHostId::ClaudeCode,
    AgentHostId::Antigravity,
    AgentHostId::Opencode,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct ProviderTarget {
    pub backend: crate::state::AnalysisBackend,
    /// Required for Mode 2.
    pub host: Option<AgentHostId>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct Mode1ConfigInput {
    pub provider_kind: Mode1ProviderKind,
    pub endpoint_url: String,
    pub model_id: String,
    pub is_local_server: bool,
    pub timeout_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct Mode2ConfigInput {
    pub active_cli: AgentHostId,
    pub model_id: String,
    pub timeout_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct DoctorApprovalTicket {
    pub nonce: String,
    #[ts(type = "number")]
    pub expires_in_sec: u64,
    pub target: ProviderTarget,
    pub target_identity: String,
    pub model_id: String,
    /// The live doctor makes one real model call and may consume tokens / subscription quota.
    pub may_consume_quota: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct DoctorReport {
    pub ok: bool,
    pub target: ProviderTarget,
    pub connection_status: ConnectionStatus,
    pub evidence: Vec<String>,
    pub error: Option<AppError>,
}

fn epoch_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub fn persist(inner: &AppStateInner) -> Result<(), AppError> {
    if let Some(blocked) = &inner.settings_persist_blocked {
        return Err(blocked.clone());
    }
    save_settings_atomic(&inner.settings_path, &inner.settings)
}

pub fn mode1_auth_kind(cfg: &Mode1Config) -> String {
    let st = &cfg.verification;
    let source = mode1::auth_kind(cfg);
    let stored = if st.api_key_stored { "key" } else { "none" };
    format!("{source}#{stored}#{}#{}", st.api_key_generation, st.api_key_digest)
}

pub fn mode1_fingerprint(cfg: &Mode1Config) -> String {
    let kind = serde_json::to_string(&cfg.provider_kind).unwrap_or_default();
    let auth = mode1_auth_kind(cfg);
    gate::compute_verification_fingerprint(&FingerprintInput {
        backend: "mode1",
        target: &cfg.endpoint_url,
        version: &kind,
        model_id: &cfg.model_id,
        auth_kind: &auth,
        adapter_support: mode1::adapter_support(cfg.provider_kind),
    })
}

/// Credential source of a Mode 2 CLI as recorded by the key commands and the free diagnosis:
/// its own login or the keychain key, plus the key generation and non-secret digest.
pub fn mode2_auth_kind(st: &ProviderVerificationState) -> String {
    let source = if st.api_key_stored { "keychain_key" } else { "cli_own_login" };
    format!("{source}#{}#{}", st.api_key_generation, st.api_key_digest)
}

pub fn mode2_fingerprint(host: AgentHostId, st: &ProviderVerificationState, model_id: &str) -> String {
    let Some(binary) = st.detected_binary_path.as_deref() else { return String::new() };
    let support = cli::adapter_spec(host).map(|s| s.support).unwrap_or(AdapterSupportTier::Unsupported);
    gate::compute_verification_fingerprint(&FingerprintInput {
        backend: "mode2",
        target: binary,
        version: st.detected_cli_version.as_deref().unwrap_or(""),
        model_id,
        auth_kind: &mode2_auth_kind(st),
        adapter_support: support,
    })
}

fn cli_state(settings: &SettingsV1, host: AgentHostId) -> ProviderVerificationState {
    let mut st = settings.mode2.cli_states.get(&host_key(host)).cloned().unwrap_or_default();
    // The static adapter table is authoritative for the support tier.
    st.adapter_support = cli::adapter_spec(host).map(|s| s.support).unwrap_or(AdapterSupportTier::Unsupported);
    st
}

pub fn mode1_gate(settings: &SettingsV1) -> BackendGateStatus {
    let cfg = &settings.mode1;
    let mut st = cfg.verification.clone();
    st.adapter_support = mode1::adapter_support(cfg.provider_kind);
    let mut g = evaluate_gate("mode1", None, &st, &mode1_fingerprint(cfg), &cfg.endpoint_url, &cfg.model_id);
    if let Err(e) = mode1::validate_mode1_endpoint(cfg) {
        g.can_run_manually = false;
        g.eligible_default_enter = false;
        g.reasons.push(e.detail);
    }
    g
}

pub fn mode2_gate(settings: &SettingsV1, host: AgentHostId) -> BackendGateStatus {
    let st = cli_state(settings, host);
    let target = st.detected_binary_path.clone().unwrap_or_default();
    let fp = mode2_fingerprint(host, &st, &settings.mode2.model_id);
    let mut g = evaluate_gate("mode2", Some(host), &st, &fp, &target, &settings.mode2.model_id);
    if let Some(spec) = cli::adapter_spec(host) {
        if spec.support == AdapterSupportTier::Unsupported {
            g.reasons.insert(0, spec.note.to_string());
        }
    }
    g
}

fn reset_verification(st: &mut ProviderVerificationState) {
    st.connection_status = ConnectionStatus::Unchecked;
    st.verification_fingerprint.clear();
    st.user_consent = UserConsentRecord::default();
}

fn validate_mode1_input(cfg: &Mode1Config) -> Result<(), AppError> {
    mode1::validate_mode1_target(cfg).map(|_| ())
}

/// Applies the launch-at-login choice to the OS and returns the OS state actually in effect.
pub fn apply_autostart(app: &AppHandle, enabled: bool) -> Result<bool, AppError> {
    let launcher = app.autolaunch();
    let result = if enabled { launcher.enable() } else { launcher.disable() };
    result.map_err(|e| AppError::new(ErrorCode::AutostartFailed, format!("launch at login: {e}")))?;
    launcher
        .is_enabled()
        .map_err(|e| AppError::new(ErrorCode::AutostartFailed, format!("launch at login state: {e}")))
}

#[tauri::command]
pub fn get_settings(window: WebviewWindow, state: State<'_, AppState>) -> Result<SettingsV1, AppError> {
    guard(&window, ANY_UI)?;
    Ok(state.lock()?.settings.clone())
}

#[tauri::command]
pub fn save_settings(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    next: SettingsV1,
) -> Result<SettingsV1, AppError> {
    guard(&window, MAIN_ONLY)?;
    let mut inner = state.lock()?;
    if let Some(blocked) = &inner.settings_persist_blocked {
        return Err(blocked.clone());
    }
    let current = inner.settings.clone();
    let mut merged = next;
    // Rust-owned fields are never taken from the WebView.
    merged.mode1.verification = current.mode1.verification.clone();
    merged.mode2.cli_states = current.mode2.cli_states.clone();
    merged.global_shortcut = current.global_shortcut.clone();
    merged.agent_handoff_enabled = current.agent_handoff_enabled;

    let m1_changed = merged.mode1.endpoint_url != current.mode1.endpoint_url
        || merged.mode1.model_id != current.mode1.model_id
        || merged.mode1.provider_kind != current.mode1.provider_kind
        || merged.mode1.is_local_server != current.mode1.is_local_server;
    if m1_changed {
        validate_mode1_input(&merged.mode1)?;
        reset_verification(&mut merged.mode1.verification);
    }
    if cli::adapter_spec(merged.mode2.active_cli).is_none() {
        return Err(AppError::new(ErrorCode::CliUnsupported, "selected host has no Mode 2 CLI adapter"));
    }
    if merged.mode2.active_cli != current.mode2.active_cli || merged.mode2.model_id != current.mode2.model_id {
        merged.mode2.model_id = mode2_model_for(
            current.mode2.active_cli,
            &current.mode2.model_id,
            merged.mode2.active_cli,
            &merged.mode2.model_id,
        )?;
    }
    validate_internal_shortcuts(&merged.internal_shortcuts)?;
    sanitize_settings(&mut merged);

    match merged.default_enter_backend {
        DefaultEnterBackend::Mode0 => {}
        DefaultEnterBackend::Mode1 => {
            let g = mode1_gate(&merged);
            if !g.eligible_default_enter {
                return Err(AppError::new(ErrorCode::ApprovalRequired, format!("Mode 1 cannot be the default Enter backend: {}", g.reasons.join("; "))));
            }
        }
        DefaultEnterBackend::Mode2 => {
            let g = mode2_gate(&merged, merged.mode2.active_cli);
            if !g.eligible_default_enter {
                return Err(AppError::new(ErrorCode::ApprovalRequired, format!("Mode 2 cannot be the default Enter backend: {}", g.reasons.join("; "))));
            }
        }
    }

    if merged.launch_on_startup != current.launch_on_startup {
        merged.launch_on_startup = apply_autostart(&app, merged.launch_on_startup)?;
    }
    save_settings_atomic(&inner.settings_path, &merged)?;
    inner.settings = merged.clone();
    Ok(merged)
}

#[tauri::command]
pub fn update_mode1_config(
    window: WebviewWindow,
    state: State<'_, AppState>,
    config: Mode1ConfigInput,
) -> Result<SettingsV1, AppError> {
    guard(&window, MAIN_ONLY)?;
    let mut inner = state.lock()?;
    let mut cfg = inner.settings.mode1.clone();
    let changed = cfg.provider_kind != config.provider_kind
        || cfg.endpoint_url != config.endpoint_url
        || cfg.model_id != config.model_id
        || cfg.is_local_server != config.is_local_server;
    cfg.provider_kind = config.provider_kind;
    cfg.endpoint_url = config.endpoint_url.trim().to_string();
    cfg.model_id = config.model_id.trim().to_string();
    cfg.is_local_server = config.is_local_server;
    cfg.timeout_ms = config.timeout_ms.clamp(MIN_PROVIDER_TIMEOUT_MS, MAX_PROVIDER_TIMEOUT_MS);
    validate_mode1_input(&cfg)?;
    if changed {
        reset_verification(&mut cfg.verification);
        if inner.settings.default_enter_backend == DefaultEnterBackend::Mode1 {
            inner.settings.default_enter_backend = DefaultEnterBackend::Mode0;
        }
    }
    inner.settings.mode1 = cfg;
    persist(&inner)?;
    Ok(inner.settings.clone())
}

/// Mode 2 model ids are CLI-specific: switching the CLI drops the previous CLI's model unless a
/// different one is given, and the id must suit the CLI it is passed to (OpenCode: provider/model).
pub fn mode2_model_for(prev_cli: AgentHostId, prev_model: &str, cli: AgentHostId, model: &str) -> Result<String, AppError> {
    let model = model.trim();
    let model = if cli != prev_cli && model == prev_model.trim() { "" } else { model };
    cli::validate_cli_model(cli, model)?;
    Ok(model.to_string())
}

#[tauri::command]
pub fn update_mode2_config(
    window: WebviewWindow,
    state: State<'_, AppState>,
    config: Mode2ConfigInput,
) -> Result<SettingsV1, AppError> {
    guard(&window, MAIN_ONLY)?;
    if cli::adapter_spec(config.active_cli).is_none() {
        return Err(AppError::new(ErrorCode::CliUnsupported, "selected host has no Mode 2 CLI adapter"));
    }
    let mut inner = state.lock()?;
    let current = &inner.settings.mode2;
    let model = mode2_model_for(current.active_cli, &current.model_id, config.active_cli, &config.model_id)?;
    let changed = inner.settings.mode2.active_cli != config.active_cli || inner.settings.mode2.model_id != model;
    inner.settings.mode2.active_cli = config.active_cli;
    inner.settings.mode2.model_id = model;
    inner.settings.mode2.timeout_ms = config.timeout_ms.clamp(MIN_PROVIDER_TIMEOUT_MS, MAX_PROVIDER_TIMEOUT_MS);
    if changed && inner.settings.default_enter_backend == DefaultEnterBackend::Mode2 {
        inner.settings.default_enter_backend = DefaultEnterBackend::Mode0;
    }
    persist(&inner)?;
    Ok(inner.settings.clone())
}

// A first-time user may need a key to list models before choosing a model ID.
// Only Rust-owned presets can be addressed before saving the configuration.
fn mode1_key_account(current: &Mode1Config, preset_id: Option<&str>) -> Result<String, AppError> {
    let Some(id) = preset_id else { return Ok(mode1::key_account(current)) };
    let cfg = mode1::preset_config(id)
        .ok_or_else(|| AppError::new(ErrorCode::ProviderFailed, "unknown Mode 1 preset"))?;
    mode1::validate_mode1_endpoint(&cfg)?;
    Ok(mode1::key_account(&cfg))
}

fn invalidate_mode1_auth(settings: &mut SettingsV1, account: &str, key: Option<&str>) {
    if account != mode1::key_account(&settings.mode1) {
        return;
    }
    let st = &mut settings.mode1.verification;
    let digest = crate::storage::key_digest(key);
    st.api_key_stored = !digest.is_empty();
    st.api_key_digest = digest;
    st.api_key_generation = st.api_key_generation.wrapping_add(1);
    reset_verification(st);
    if settings.default_enter_backend == DefaultEnterBackend::Mode1 {
        settings.default_enter_backend = DefaultEnterBackend::Mode0;
    }
}

/// Records the Mode 1 key change first (fail closed: if settings cannot be persisted, the keychain
/// is left untouched), then writes or deletes the key.
fn change_mode1_key(
    state: &AppState,
    preset_id: Option<&str>,
    key: Option<&str>,
) -> Result<(), AppError> {
    let mut inner = state.lock()?;
    if preset_id.is_none() && key.is_some() {
        validate_mode1_input(&inner.settings.mode1)?;
    }
    let account = mode1_key_account(&inner.settings.mode1, preset_id)?;
    let mut next = inner.settings.clone();
    invalidate_mode1_auth(&mut next, &account, key);
    if next != inner.settings {
        if let Some(blocked) = &inner.settings_persist_blocked {
            return Err(blocked.clone());
        }
        save_settings_atomic(&inner.settings_path, &next)?;
        inner.settings = next;
    }
    match key {
        Some(k) => save_secret_to_keyring(&account, k),
        None => delete_secret_from_keyring(&account),
    }
}

#[tauri::command]
pub fn save_mode1_api_key(
    window: WebviewWindow, state: State<'_, AppState>, api_key: String, preset_id: Option<String>,
) -> Result<(), AppError> {
    guard(&window, MAIN_ONLY)?;
    let key = api_key.trim();
    if key.is_empty() {
        return Err(AppError::new(ErrorCode::MissingCredential, "API key cannot be empty"));
    }
    change_mode1_key(&state, preset_id.as_deref(), Some(key))
}

#[tauri::command]
pub fn clear_mode1_api_key(
    window: WebviewWindow, state: State<'_, AppState>, preset_id: Option<String>,
) -> Result<(), AppError> {
    guard(&window, MAIN_ONLY)?;
    change_mode1_key(&state, preset_id.as_deref(), None)
}

/// Key presence for a built-in preset or the saved provider + endpoint (never the key).
#[tauri::command]
pub fn has_mode1_api_key(
    window: WebviewWindow, state: State<'_, AppState>, preset_id: Option<String>,
) -> Result<bool, AppError> {
    guard(&window, MAIN_ONLY)?;
    let account = mode1_key_account(&state.lock()?.settings.mode1, preset_id.as_deref())?;
    Ok(load_secret_from_keyring(&account)?.is_some())
}

#[tauri::command]
pub fn get_mode1_provider_presets(window: WebviewWindow) -> Result<Vec<Mode1ProviderPreset>, AppError> {
    guard(&window, MAIN_ONLY)?;
    Ok(mode1::provider_presets())
}

/// Free model listing (no model call). `config` lists a provider/endpoint before it is saved
/// (its model id is ignored); without it the saved configuration is used.
#[tauri::command]
pub async fn list_mode1_models(
    window: WebviewWindow,
    state: State<'_, AppState>,
    config: Option<Mode1ConfigInput>,
) -> Result<ModelListResult, AppError> {
    guard(&window, MAIN_ONLY)?;
    let mut cfg = state.lock()?.settings.mode1.clone();
    if let Some(c) = config {
        cfg.provider_kind = c.provider_kind;
        cfg.endpoint_url = c.endpoint_url.trim().to_string();
        cfg.is_local_server = c.is_local_server;
    }
    mode1::list_mode1_models(&cfg).await
}

fn mode2_host(host: AgentHostId) -> Result<&'static cli::CliAdapterSpec, AppError> {
    cli::adapter_spec(host).ok_or_else(|| AppError::new(ErrorCode::CliUnsupported, "generic host has no Mode 2 adapter"))
}

/// A key printable on one line, without whitespace or control characters, of sane length.
pub fn validate_cli_api_key(key: &str) -> Result<&str, AppError> {
    let key = key.trim();
    if key.is_empty() || key.len() > 4096 || key.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(AppError::new(ErrorCode::MissingCredential, "API key must be one non-empty line without spaces"));
    }
    Ok(key)
}

/// Saving, replacing, or deleting a key switches the CLI's credential state: the new key state,
/// generation, and non-secret digest enter the fingerprint, diagnosis and consent start over, and
/// a Mode 2 default Enter on that CLI falls back to Mode 0.
pub fn invalidate_mode2_auth(settings: &mut SettingsV1, host: AgentHostId, key: Option<&str>) {
    let base = cli_state(settings, host);
    let st = settings.mode2.cli_states.entry(host_key(host)).or_insert(base);
    let digest = crate::storage::key_digest(key);
    st.api_key_stored = !digest.is_empty();
    st.api_key_digest = digest;
    st.api_key_generation = st.api_key_generation.wrapping_add(1);
    reset_verification(st);
    if settings.default_enter_backend == DefaultEnterBackend::Mode2 && settings.mode2.active_cli == host {
        settings.default_enter_backend = DefaultEnterBackend::Mode0;
    }
}

/// Syncs recorded key presence and non-secret digest against the live OS keychain: adding,
/// removing, or replacing the key outside draw2prompt invalidates prior verification and consent.
pub fn sync_key_state(st: &mut ProviderVerificationState, key: Option<&str>) -> bool {
    let digest = crate::storage::key_digest(key);
    let stored = !digest.is_empty();
    if st.api_key_stored == stored && st.api_key_digest == digest {
        return false;
    }
    st.api_key_stored = stored;
    st.api_key_digest = digest;
    st.api_key_generation = st.api_key_generation.wrapping_add(1);
    reset_verification(st);
    true
}

/// Records the key change first (fail closed: if it cannot be persisted the keychain is left
/// untouched), then writes or deletes the key.
fn change_mode2_key(state: &AppState, host: AgentHostId, key: Option<&str>) -> Result<(), AppError> {
    let mut inner = state.lock()?;
    let mut next = inner.settings.clone();
    invalidate_mode2_auth(&mut next, host, key);
    if let Some(blocked) = &inner.settings_persist_blocked {
        return Err(blocked.clone());
    }
    save_settings_atomic(&inner.settings_path, &next)?;
    inner.settings = next;
    match key {
        Some(k) => save_secret_to_keyring(&cli::key_account(host), k),
        None => delete_secret_from_keyring(&cli::key_account(host)),
    }
}

#[tauri::command]
pub fn save_mode2_api_key(
    window: WebviewWindow,
    state: State<'_, AppState>,
    host: AgentHostId,
    api_key: String,
) -> Result<(), AppError> {
    guard(&window, MAIN_ONLY)?;
    mode2_host(host)?;
    let key = validate_cli_api_key(&api_key)?;
    change_mode2_key(&state, host, Some(key))
}

#[tauri::command]
pub fn clear_mode2_api_key(window: WebviewWindow, state: State<'_, AppState>, host: AgentHostId) -> Result<(), AppError> {
    guard(&window, MAIN_ONLY)?;
    mode2_host(host)?;
    change_mode2_key(&state, host, None)
}

#[tauri::command]
pub fn has_mode2_api_key(window: WebviewWindow, host: AgentHostId) -> Result<bool, AppError> {
    guard(&window, MAIN_ONLY)?;
    mode2_host(host)?;
    Ok(load_secret_from_keyring(&cli::key_account(host))?.is_some())
}

/// Free Mode 2 model listing (no model call). With a stored key, codex / Claude Code list the
/// official API catalog that key will use; otherwise the CLI's own list command; otherwise a
/// fallback (Claude Code aliases, or nothing = the CLI's default model).
#[tauri::command]
pub async fn list_mode2_models(window: WebviewWindow, host: AgentHostId) -> Result<ModelListResult, AppError> {
    guard(&window, MAIN_ONLY)?;
    mode2_host(host)?;
    let key = load_secret_from_keyring(&cli::key_account(host))?;
    let mut notes = Vec::new();
    let official = match host {
        AgentHostId::Codex => Some("openai"),
        AgentHostId::ClaudeCode => Some("anthropic"),
        _ => None,
    };
    if let (Some(preset), Some(k)) = (official.and_then(mode1::preset_config), key.as_deref()) {
        match mode1::list_models_with_key(&preset, k).await {
            Ok(mut r) => {
                r.notes.insert(0, "listed from the official API with the stored key".into());
                return Ok(r);
            }
            Err(e) => notes.push(format!("official API listing failed: {}", e.detail)),
        }
    }
    if host != AgentHostId::ClaudeCode {
        let listing = tauri::async_runtime::spawn_blocking(move || cli::list_models_via_cli(host, key.as_deref()))
            .await
            .map_err(|e| AppError::internal(format!("model list task: {e}")))?;
        match listing {
            Ok((models, mut extra)) => {
                notes.append(&mut extra);
                return Ok(ModelListResult { source: ModelListSource::Cli, models, notes });
            }
            Err(e) => notes.push(format!("CLI model list failed: {}", e.detail)),
        }
    }
    let models = if host == AgentHostId::ClaudeCode { claude_alias_fallback() } else { Vec::new() };
    notes.push("fallback: leave the model empty to use the CLI's own default model".into());
    Ok(ModelListResult { source: ModelListSource::Fallback, models, notes })
}

/// Keeps `verified` only when the configuration fingerprint is unchanged.
fn record_preflight(st: &mut ProviderVerificationState, report_status: ConnectionStatus, current_fp: &str) {
    let still_verified = st.connection_status == ConnectionStatus::Verified
        && !current_fp.is_empty()
        && st.verification_fingerprint == current_fp;
    st.connection_status = match report_status {
        ConnectionStatus::BinaryFound if still_verified => ConnectionStatus::Verified,
        other => other,
    };
    if st.connection_status != ConnectionStatus::Verified {
        st.verification_fingerprint.clear();
    }
}

#[tauri::command]
pub async fn diagnose_mode1_fast(window: WebviewWindow, state: State<'_, AppState>) -> Result<FastDiagnoseReport, AppError> {
    guard(&window, MAIN_ONLY)?;
    let cfg = state.lock()?.settings.mode1.clone();
    let mut report = mode1::diagnose_mode1_fast(&cfg).await;
    let key = load_secret_from_keyring(&mode1::key_account(&cfg));
    let mut inner = state.lock()?;
    if inner.settings.mode1 == cfg {
        match key {
            Ok(k) => {
                if sync_key_state(&mut inner.settings.mode1.verification, k.as_deref()) {
                    report.notes.push("the Mode 1 API key was added, removed, or replaced outside draw2prompt: verification starts over".into());
                    if inner.settings.default_enter_backend == DefaultEnterBackend::Mode1 {
                        inner.settings.default_enter_backend = DefaultEnterBackend::Mode0;
                    }
                }
            }
            Err(e) => {
                report.notes.push(format!("OS keychain unreadable: {}", e.detail));
                report.connection_status = ConnectionStatus::Failed;
                report.error_code = Some(e.code);
            }
        }
        let fp = mode1_fingerprint(&inner.settings.mode1);
        record_preflight(&mut inner.settings.mode1.verification, report.connection_status, &fp);
        inner.settings.mode1.verification.adapter_support = report.adapter_support;
        persist(&inner)?;
    }
    Ok(report)
}

#[tauri::command]
pub async fn diagnose_cli_fast(
    window: WebviewWindow,
    state: State<'_, AppState>,
    host: AgentHostId,
) -> Result<FastDiagnoseReport, AppError> {
    guard(&window, MAIN_ONLY)?;
    mode2_host(host)?;
    let (mut report, key) = tauri::async_runtime::spawn_blocking(move || {
        (cli::diagnose_cli_fast(host), load_secret_from_keyring(&cli::key_account(host)))
    })
    .await
    .map_err(|e| AppError::internal(format!("diagnose task: {e}")))?;
    let mut inner = state.lock()?;
    let model = inner.settings.mode2.model_id.clone();
    let mut st = cli_state(&inner.settings, host);
    if st.detected_binary_path != report.binary_path || st.detected_cli_version != report.cli_version {
        reset_verification(&mut st);
    }
    match key {
        Ok(key) => {
            if sync_key_state(&mut st, key.as_deref()) {
                report.notes.push("the CLI API key was added, removed, or replaced outside draw2prompt: verification starts over".into());
                if inner.settings.default_enter_backend == DefaultEnterBackend::Mode2
                    && inner.settings.mode2.active_cli == host
                {
                    inner.settings.default_enter_backend = DefaultEnterBackend::Mode0;
                }
            }
        }
        Err(e) => {
            report.notes.push(format!("OS keychain unreadable, credential source unknown: {}", e.detail));
            report.connection_status = ConnectionStatus::Failed;
            report.error_code = Some(e.code);
        }
    }
    st.detected_binary_path = report.binary_path.clone();
    st.detected_cli_version = report.cli_version.clone();
    st.adapter_support = report.adapter_support;
    let fp = mode2_fingerprint(host, &st, &model);
    record_preflight(&mut st, report.connection_status, &fp);
    inner.settings.mode2.cli_states.insert(host_key(host), st);
    persist(&inner)?;
    Ok(report)
}

fn target_key(target: &ProviderTarget) -> String {
    match target.host {
        Some(h) => format!("{:?}:{}", target.backend, host_key(h)),
        None => format!("{:?}", target.backend),
    }
}

/// (identity, model, fingerprint) of the target as configured right now.
fn current_target(settings: &SettingsV1, target: &ProviderTarget) -> Result<(String, String, String), AppError> {
    match target.backend {
        crate::state::AnalysisBackend::Mode1 => {
            let cfg = &settings.mode1;
            validate_mode1_input(cfg)?;
            Ok((cfg.endpoint_url.clone(), cfg.model_id.clone(), mode1_fingerprint(cfg)))
        }
        crate::state::AnalysisBackend::Mode2 => {
            let host = target
                .host
                .ok_or_else(|| AppError::new(ErrorCode::CliUnsupported, "Mode 2 target needs a host"))?;
            let spec = cli::adapter_spec(host)
                .ok_or_else(|| AppError::new(ErrorCode::CliUnsupported, "no built-in adapter for this host"))?;
            if spec.support == AdapterSupportTier::Unsupported {
                return Err(AppError::new(ErrorCode::CliUnsupported, spec.note));
            }
            let st = cli_state(settings, host);
            let identity = st.detected_binary_path.clone().ok_or_else(|| {
                AppError::new(ErrorCode::ApprovalRequired, "run the free CLI diagnosis first")
            })?;
            let model = settings.mode2.model_id.clone();
            let fp = mode2_fingerprint(host, &st, &model);
            Ok((identity, model, fp))
        }
    }
}

#[tauri::command]
pub fn request_doctor_approval(
    window: WebviewWindow,
    state: State<'_, AppState>,
    target: ProviderTarget,
) -> Result<DoctorApprovalTicket, AppError> {
    guard(&window, MAIN_ONLY)?;
    let mut inner = state.lock()?;
    let (identity, model_id, fingerprint) = current_target(&inner.settings, &target)?;
    let now = Instant::now();
    inner.doctor_approvals.retain(|_, a| a.expires_at > now);
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    inner.doctor_approvals.insert(
        nonce.clone(),
        DoctorApproval {
            target_key: target_key(&target),
            fingerprint,
            expires_at: now + DOCTOR_APPROVAL_TTL,
        },
    );
    Ok(DoctorApprovalTicket {
        nonce,
        expires_in_sec: DOCTOR_APPROVAL_TTL.as_secs(),
        target,
        target_identity: identity,
        model_id,
        may_consume_quota: true,
    })
}

/// Single-use, 2-minute approval nonce bound to the unchanged configuration fingerprint.
pub fn consume_approval(inner: &mut AppStateInner, nonce: &str, target: &ProviderTarget, fingerprint: &str) -> Result<(), AppError> {
    let approval = inner
        .doctor_approvals
        .remove(nonce)
        .ok_or_else(|| AppError::new(ErrorCode::ApprovalRequired, "doctor approval missing or already used"))?;
    if approval.expires_at <= Instant::now() {
        return Err(AppError::new(ErrorCode::ApprovalRequired, "doctor approval expired"));
    }
    if approval.target_key != target_key(target) || approval.fingerprint != fingerprint {
        return Err(AppError::new(ErrorCode::ApprovalRequired, "configuration changed after approval"));
    }
    Ok(())
}

/// `Verified` only when the answer names the colour of the square that was drawn; any other
/// answer marks the target `Failed` with the reason and the start of the answer.
pub fn doctor_verdict(
    st: &mut ProviderVerificationState,
    target: ProviderTarget,
    fingerprint: String,
    color: cli::DoctorColor,
    answer: &str,
    mut evidence: Vec<String>,
) -> DoctorReport {
    let excerpt: String = answer.trim().chars().take(120).collect();
    match cli::check_doctor_answer(color, answer) {
        Ok(()) => {
            evidence.insert(0, format!("synthetic {} square delivered and named in the answer", color.name()));
            evidence.insert(1, format!("answer: {excerpt}"));
            st.connection_status = ConnectionStatus::Verified;
            st.verification_fingerprint = fingerprint;
            DoctorReport { ok: true, target, connection_status: st.connection_status, evidence, error: None }
        }
        Err(reason) => {
            evidence.insert(0, format!("image reading not confirmed: {reason}"));
            evidence.insert(1, format!("answer: {excerpt}"));
            st.connection_status = ConnectionStatus::Failed;
            st.verification_fingerprint.clear();
            let error = AppError::new(ErrorCode::ProviderFailed, format!("{reason}; image delivery not verified"));
            DoctorReport { ok: false, target, connection_status: st.connection_status, evidence, error: Some(error) }
        }
    }
}

#[tauri::command]
pub async fn run_doctor_live(
    window: WebviewWindow,
    state: State<'_, AppState>,
    target: ProviderTarget,
    nonce: String,
) -> Result<DoctorReport, AppError> {
    guard(&window, MAIN_ONLY)?;
    let (settings, fingerprint) = {
        let mut inner = state.lock()?;
        let (_, _, fp) = current_target(&inner.settings, &target)?;
        consume_approval(&mut inner, &nonce, &target, &fp)?;
        (inner.settings.clone(), fp)
    };
    let color = cli::DoctorColor::random();
    let png = cli::synthetic_doctor_png(color);
    let mut evidence = Vec::new();
    let result: Result<String, AppError> = match target.backend {
        crate::state::AnalysisBackend::Mode1 => {
            let cancel = Arc::new(AtomicBool::new(false));
            mode1::run_mode1(&settings.mode1, &png, cli::DOCTOR_PROMPT, cancel).await
        }
        crate::state::AnalysisBackend::Mode2 => {
            let host = target.host.unwrap_or(AgentHostId::Generic);
            let expected = settings.mode2.cli_states.get(&host_key(host)).cloned();
            let model = settings.mode2.model_id.clone();
            let timeout = Duration::from_millis(settings.mode2.timeout_ms as u64);
            let answer = tauri::async_runtime::spawn_blocking(move || {
                let key = load_secret_from_keyring(&cli::key_account(host))?;
                cli::run_cli(
                    &CliRun { host, model_id: &model, timeout, png: &png, prompt: cli::DOCTOR_PROMPT, api_key: key.as_deref() },
                    &AtomicBool::new(false),
                    expected.as_ref(),
                )
            })
            .await
            .map_err(|e| AppError::internal(format!("doctor task: {e}")))?;
            answer.map(|a| {
                evidence.extend(a.evidence);
                a.text
            })
        }
    };
    let mut inner = state.lock()?;
    let (_, _, fp_now) = current_target(&inner.settings, &target)?;
    let unchanged = fp_now == fingerprint;
    let st: &mut ProviderVerificationState = match target.backend {
        crate::state::AnalysisBackend::Mode1 => &mut inner.settings.mode1.verification,
        crate::state::AnalysisBackend::Mode2 => {
            let host = target.host.unwrap_or(AgentHostId::Generic);
            let base = cli_state(&inner.settings, host);
            inner.settings.mode2.cli_states.entry(host_key(host)).or_insert(base)
        }
    };
    let report = match result {
        Ok(answer) if unchanged => doctor_verdict(st, target, fingerprint, color, &answer, evidence),
        Ok(_) => DoctorReport {
            ok: false,
            target,
            connection_status: st.connection_status,
            evidence,
            error: Some(AppError::new(ErrorCode::ApprovalRequired, "configuration changed during the doctor run")),
        },
        Err(e) => {
            st.connection_status = ConnectionStatus::Failed;
            st.verification_fingerprint.clear();
            DoctorReport { ok: false, target, connection_status: st.connection_status, evidence, error: Some(e) }
        }
    };
    persist(&inner)?;
    Ok(report)
}

#[tauri::command]
pub fn record_provider_consent(
    window: WebviewWindow,
    state: State<'_, AppState>,
    target: ProviderTarget,
    accepted: bool,
) -> Result<BackendGateStatus, AppError> {
    guard(&window, MAIN_ONLY)?;
    let mut inner = state.lock()?;
    let (identity, model, _) = current_target(&inner.settings, &target)?;
    let consent = if accepted {
        UserConsentRecord {
            accepted: true,
            policy_revision: CONSENT_POLICY_REVISION.to_string(),
            accepted_endpoint_or_binary: identity,
            accepted_model: model,
            accepted_at_epoch_sec: Some(epoch_secs()),
        }
    } else {
        UserConsentRecord::default()
    };
    match target.backend {
        crate::state::AnalysisBackend::Mode1 => {
            inner.settings.mode1.verification.user_consent = consent;
            if !accepted && inner.settings.default_enter_backend == DefaultEnterBackend::Mode1 {
                inner.settings.default_enter_backend = DefaultEnterBackend::Mode0;
            }
        }
        crate::state::AnalysisBackend::Mode2 => {
            let host = target.host.unwrap_or(AgentHostId::Generic);
            let base = cli_state(&inner.settings, host);
            inner.settings.mode2.cli_states.entry(host_key(host)).or_insert(base).user_consent = consent;
            if !accepted
                && inner.settings.default_enter_backend == DefaultEnterBackend::Mode2
                && inner.settings.mode2.active_cli == host
            {
                inner.settings.default_enter_backend = DefaultEnterBackend::Mode0;
            }
        }
    }
    persist(&inner)?;
    Ok(match target.backend {
        crate::state::AnalysisBackend::Mode1 => mode1_gate(&inner.settings),
        crate::state::AnalysisBackend::Mode2 => mode2_gate(&inner.settings, target.host.unwrap_or(AgentHostId::Generic)),
    })
}

#[tauri::command]
pub fn get_backend_gate_status(window: WebviewWindow, state: State<'_, AppState>) -> Result<Vec<BackendGateStatus>, AppError> {
    guard(&window, ANY_UI)?;
    let inner = state.lock()?;
    let mut out = vec![mode1_gate(&inner.settings)];
    out.extend(ALL_CLI_HOSTS.iter().map(|h| mode2_gate(&inner.settings, *h)));
    Ok(out)
}

#[tauri::command]
pub fn update_global_shortcut(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    new_shortcut: String,
) -> Result<SettingsV1, AppError> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    guard(&window, MAIN_ONLY)?;
    let old_shortcut = {
        let inner = state.lock()?;
        if let Some(blocked) = &inner.settings_persist_blocked {
            return Err(blocked.clone());
        }
        if inner.settings.global_shortcut == new_shortcut {
            return Ok(inner.settings.clone());
        }
        inner.settings.global_shortcut.clone()
    };
    let mgr = app.global_shortcut();
    let _ = mgr.unregister(old_shortcut.as_str());
    if let Err(e) = mgr.register(new_shortcut.as_str()) {
        let _ = mgr.register(old_shortcut.as_str());
        return Err(AppError::new(ErrorCode::HotkeyConflict, format!("shortcut '{new_shortcut}' conflict: {e}")));
    }
    let mut inner = state.lock()?;
    inner.settings.global_shortcut = new_shortcut;
    inner.startup.shortcut_error = None;
    persist(&inner)?;
    Ok(inner.settings.clone())
}

#[tauri::command]
pub fn set_launch_on_startup(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<SettingsV1, AppError> {
    guard(&window, MAIN_ONLY)?;
    let actual = apply_autostart(&app, enabled)?;
    let mut inner = state.lock()?;
    inner.settings.launch_on_startup = actual;
    inner.startup.autostart_error = None;
    persist(&inner)?;
    Ok(inner.settings.clone())
}

#[tauri::command]
pub fn set_agent_handoff_enabled(
    window: WebviewWindow,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<SettingsV1, AppError> {
    guard(&window, MAIN_ONLY)?;
    crate::handoff::set_enabled(&state, enabled)
}

fn mcp_registration_commands() -> Result<Vec<crate::handoff::mcp::McpHostCommand>, AppError> {
    let exe = std::env::current_exe()
        .map_err(|e| AppError::new(ErrorCode::InternalStateError, format!("cannot resolve the executable path: {e}")))?;
    let exe = exe
        .to_str()
        .ok_or_else(|| AppError::new(ErrorCode::InternalStateError, "the executable path is not valid Unicode"))?;
    Ok(crate::handoff::mcp::registration_commands(exe))
}

#[tauri::command]
pub fn get_mcp_registration_commands(window: WebviewWindow) -> Result<Vec<crate::handoff::mcp::McpHostCommand>, AppError> {
    guard(&window, MAIN_ONLY)?;
    mcp_registration_commands()
}

#[tauri::command]
pub fn copy_mcp_registration_command(window: WebviewWindow, host: AgentHostId) -> Result<(), AppError> {
    guard(&window, MAIN_ONLY)?;
    let command = mcp_registration_commands()?
        .into_iter()
        .find(|c| c.host == host)
        .ok_or_else(|| AppError::new(ErrorCode::InternalStateError, "no registration command for this host"))?;
    crate::platform::write_clipboard_text(&command.command)
}

#[tauri::command]
pub async fn check_for_updates(window: WebviewWindow) -> Result<UpdateCheckResult, AppError> {
    guard(&window, MAIN_ONLY)?;
    update::check_for_updates().await
}

#[tauri::command]
pub fn get_startup_report(window: WebviewWindow, state: State<'_, AppState>) -> Result<StartupReport, AppError> {
    guard(&window, MAIN_ONLY)?;
    Ok(state.lock()?.startup.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn inner_with(settings: SettingsV1) -> AppState {
        AppState::new(settings, PathBuf::from("unused.json"), PathBuf::from("tmp"))
    }

    #[test]
    fn preset_keys_match_saved_accounts_and_do_not_switch_the_active_target() {
        let mut s = SettingsV1::default();
        s.default_enter_backend = DefaultEnterBackend::Mode1;
        s.mode1.verification.connection_status = ConnectionStatus::Verified;
        let mut accounts = std::collections::HashSet::new();
        for preset in mode1::provider_presets() {
            let account = mode1_key_account(&s.mode1, Some(&preset.id)).unwrap();
            let saved = mode1::preset_config(&preset.id).unwrap();
            assert_eq!(account, mode1_key_account(&saved, None).unwrap());
            assert!(accounts.insert(account.clone()));
            if !preset.is_local_server {
                let mut copy = s.clone();
                invalidate_mode1_auth(&mut copy, &account, Some("k1"));
                assert_eq!(copy, s);
            }
        }
        assert_eq!(accounts.len(), 6);
        assert!(mode1_key_account(&s.mode1, Some("https://fixture.invalid")).is_err());

        // Changing the active Mode 1 target's key updates digest & generation and invalidates fp.
        let active_account = mode1_key_account(&s.mode1, None).unwrap();
        let fp0 = mode1_fingerprint(&s.mode1);
        invalidate_mode1_auth(&mut s, &active_account, Some("key-alpha"));
        let fp1 = mode1_fingerprint(&s.mode1);
        assert_ne!(fp0, fp1);
        assert!(s.mode1.verification.api_key_stored && !s.mode1.verification.api_key_digest.is_empty());
        assert_eq!(s.default_enter_backend, DefaultEnterBackend::Mode0);
        invalidate_mode1_auth(&mut s, &active_account, Some("key-beta"));
        assert_ne!(fp1, mode1_fingerprint(&s.mode1));
    }

    #[test]
    fn preflight_keeps_verified_only_for_unchanged_fingerprint() {
        let mut st = ProviderVerificationState {
            connection_status: ConnectionStatus::Verified,
            verification_fingerprint: "fp1".into(),
            ..Default::default()
        };
        record_preflight(&mut st, ConnectionStatus::BinaryFound, "fp1");
        assert_eq!(st.connection_status, ConnectionStatus::Verified);
        record_preflight(&mut st, ConnectionStatus::BinaryFound, "fp2");
        assert_eq!(st.connection_status, ConnectionStatus::BinaryFound);
        assert!(st.verification_fingerprint.is_empty());
        record_preflight(&mut st, ConnectionStatus::Failed, "fp2");
        assert_eq!(st.connection_status, ConnectionStatus::Failed);
    }

    #[test]
    fn doctor_approval_is_single_use_bound_and_expiring() {
        let app_state = inner_with(SettingsV1::default());
        let mut inner = app_state.lock().unwrap();
        let target = ProviderTarget { backend: crate::state::AnalysisBackend::Mode1, host: None };
        let insert = |inner: &mut AppStateInner, nonce: &str, fp: &str, ttl: Duration| {
            inner.doctor_approvals.insert(
                nonce.into(),
                DoctorApproval { target_key: target_key(&target), fingerprint: fp.into(), expires_at: Instant::now() + ttl },
            );
        };
        insert(&mut inner, "n1", "fp", DOCTOR_APPROVAL_TTL);
        assert!(consume_approval(&mut inner, "n1", &target, "fp").is_ok());
        assert_eq!(consume_approval(&mut inner, "n1", &target, "fp").unwrap_err().code, ErrorCode::ApprovalRequired);
        insert(&mut inner, "n2", "fp", DOCTOR_APPROVAL_TTL);
        assert!(consume_approval(&mut inner, "n2", &target, "fp-changed").is_err());
        insert(&mut inner, "n3", "fp", Duration::from_millis(0));
        std::thread::sleep(Duration::from_millis(5));
        assert!(consume_approval(&mut inner, "n3", &target, "fp").is_err());
        let other = ProviderTarget { backend: crate::state::AnalysisBackend::Mode2, host: Some(AgentHostId::ClaudeCode) };
        insert(&mut inner, "n4", "fp", DOCTOR_APPROVAL_TTL);
        assert!(consume_approval(&mut inner, "n4", &other, "fp").is_err());
    }

    fn diagnosed_and_consented(s: &mut SettingsV1, host: AgentHostId) {
        let st = ProviderVerificationState {
            connection_status: ConnectionStatus::BinaryFound,
            detected_binary_path: Some(format!("C:/cli/{}.exe", host_key(host))),
            detected_cli_version: Some("1.0.0".into()),
            ..Default::default()
        };
        s.mode2.cli_states.insert(host_key(host), st);
        let target = ProviderTarget { backend: crate::state::AnalysisBackend::Mode2, host: Some(host) };
        let (identity, model, _) = current_target(s, &target).unwrap();
        let st = s.mode2.cli_states.get_mut(&host_key(host)).unwrap();
        st.user_consent = UserConsentRecord {
            accepted: true,
            policy_revision: CONSENT_POLICY_REVISION.into(),
            accepted_endpoint_or_binary: identity,
            accepted_model: model,
            accepted_at_epoch_sec: Some(1),
        };
    }

    #[test]
    fn four_clis_open_after_diagnosis_and_consent_and_defaults_stay_mode0() {
        let s = SettingsV1::default();
        assert_eq!(s.default_enter_backend, DefaultEnterBackend::Mode0);
        for host in ALL_CLI_HOSTS {
            let g = mode2_gate(&s, host);
            assert!(!g.eligible_default_enter && !g.can_run_manually, "{host:?} needs diagnosis + consent first");
            let target = ProviderTarget { backend: crate::state::AnalysisBackend::Mode2, host: Some(host) };
            // No Unsupported refusal for the 4 built-in adapters: only "diagnose first".
            assert_eq!(current_target(&s, &target).unwrap_err().code, ErrorCode::ApprovalRequired, "{host:?}");
        }
        assert!(!mode1_gate(&s).eligible_default_enter);

        for host in ALL_CLI_HOSTS {
            let mut s = SettingsV1::default();
            s.mode2.active_cli = host;
            diagnosed_and_consented(&mut s, host);
            let g = mode2_gate(&s, host);
            assert!(g.can_run_manually && g.eligible_default_enter, "{host:?}: {:?}", g.reasons);
            assert_eq!(g.adapter_support, AdapterSupportTier::Experimental);
            // Other CLIs stay closed.
            for other in ALL_CLI_HOSTS.iter().filter(|h| **h != host) {
                assert!(!mode2_gate(&s, *other).can_run_manually);
            }
            // A model change needs fresh consent.
            s.mode2.model_id = "some-model".into();
            assert!(!mode2_gate(&s, host).eligible_default_enter);
        }
        for omitted in [AgentHostId::Kiro, AgentHostId::Generic] {
            let target = ProviderTarget { backend: crate::state::AnalysisBackend::Mode2, host: Some(omitted) };
            assert_eq!(current_target(&s, &target).unwrap_err().code, ErrorCode::CliUnsupported, "{omitted:?}");
        }
    }

    #[test]
    fn changing_a_cli_key_resets_diagnosis_consent_and_default_enter() {
        let mut s = SettingsV1::default();
        s.mode2.active_cli = AgentHostId::Opencode;
        diagnosed_and_consented(&mut s, AgentHostId::Opencode);
        diagnosed_and_consented(&mut s, AgentHostId::Antigravity);
        s.default_enter_backend = DefaultEnterBackend::Mode2;
        invalidate_mode2_auth(&mut s, AgentHostId::Antigravity, Some("key-agy"));
        assert_eq!(s.default_enter_backend, DefaultEnterBackend::Mode2, "another CLI's key does not touch the active one");
        assert!(!mode2_gate(&s, AgentHostId::Antigravity).can_run_manually);
        invalidate_mode2_auth(&mut s, AgentHostId::Opencode, Some("key-oc"));
        assert_eq!(s.default_enter_backend, DefaultEnterBackend::Mode0);
        let g = mode2_gate(&s, AgentHostId::Opencode);
        assert!(!g.consent_valid && !g.can_run_manually);

        assert_eq!(validate_cli_api_key("  sk-abc123  ").unwrap(), "sk-abc123");
        for bad in ["", "   ", "two words", "line\nbreak", &"x".repeat(4097)] {
            assert_eq!(validate_cli_api_key(bad).unwrap_err().code, ErrorCode::MissingCredential);
        }
    }

    #[test]
    fn a_key_change_changes_the_fingerprint_and_drops_verified() {
        let host = AgentHostId::Codex;
        let mut s = SettingsV1::default();
        s.mode2.active_cli = host;
        diagnosed_and_consented(&mut s, host);
        let verify = |s: &mut SettingsV1| {
            let st = cli_state(s, host);
            let fp = mode2_fingerprint(host, &st, &s.mode2.model_id);
            let entry = s.mode2.cli_states.get_mut(&host_key(host)).unwrap();
            entry.connection_status = ConnectionStatus::Verified;
            entry.verification_fingerprint = fp.clone();
            fp
        };
        let fp_login = verify(&mut s);
        assert!(mode2_gate(&s, host).can_run_manually);

        // Saving a key: new credential source, generation and digest.
        invalidate_mode2_auth(&mut s, host, Some("key-1"));
        let st = cli_state(&s, host);
        assert!(st.api_key_stored && st.api_key_generation == 1 && !st.api_key_digest.is_empty());
        assert_ne!(mode2_fingerprint(host, &st, &s.mode2.model_id), fp_login);
        assert_eq!(st.connection_status, ConnectionStatus::Unchecked);
        assert!(!mode2_gate(&s, host).can_run_manually);

        // Replacing the key with another one changes both generation and digest.
        diagnosed_and_consented_keep_key(&mut s, host);
        let fp_key1 = verify(&mut s);
        invalidate_mode2_auth(&mut s, host, Some("key-2"));
        let st = cli_state(&s, host);
        assert_eq!(st.api_key_generation, 2);
        assert_ne!(mode2_fingerprint(host, &st, &s.mode2.model_id), fp_key1);

        // A stale verified record whose fingerprint predates the key change fails the gate.
        let entry = s.mode2.cli_states.get_mut(&host_key(host)).unwrap();
        entry.connection_status = ConnectionStatus::Verified;
        entry.verification_fingerprint = fp_key1;
        assert!(!mode2_gate(&s, host).can_run_manually);
    }

    fn diagnosed_and_consented_keep_key(s: &mut SettingsV1, host: AgentHostId) {
        let keep = cli_state(s, host);
        diagnosed_and_consented(s, host);
        let st = s.mode2.cli_states.get_mut(&host_key(host)).unwrap();
        st.api_key_stored = keep.api_key_stored;
        st.api_key_generation = keep.api_key_generation;
        st.api_key_digest = keep.api_key_digest;
    }

    #[test]
    fn diagnosis_syncs_a_key_added_removed_or_replaced_outside_the_app() {
        let mut st = ProviderVerificationState {
            connection_status: ConnectionStatus::Verified,
            verification_fingerprint: "fp".into(),
            ..Default::default()
        };
        assert!(!sync_key_state(&mut st, None), "no key before, none now");
        assert_eq!(st.connection_status, ConnectionStatus::Verified);
        assert!(sync_key_state(&mut st, Some("key-a")));
        assert!(st.api_key_stored && st.api_key_generation == 1);
        assert_eq!(st.connection_status, ConnectionStatus::Unchecked);
        assert!(st.verification_fingerprint.is_empty() && !st.user_consent.accepted);
        assert!(!sync_key_state(&mut st, Some("key-a")));
        // Replacing the key value externally while staying stored still triggers invalidation.
        assert!(sync_key_state(&mut st, Some("key-b")));
        assert_eq!(st.api_key_generation, 2);
        assert!(sync_key_state(&mut st, None));
        assert_eq!(st.api_key_generation, 3);
        assert!(!st.api_key_stored && st.api_key_digest.is_empty());
    }

    #[test]
    fn mode2_model_is_dropped_on_a_cli_switch_and_checked_per_cli() {
        use AgentHostId::*;
        // Switching CLI without picking a new model clears the old CLI's model.
        assert_eq!(mode2_model_for(Codex, "gpt-5.5", Opencode, "gpt-5.5").unwrap(), "");
        assert_eq!(mode2_model_for(Codex, " gpt-5.5 ", Antigravity, "gpt-5.5").unwrap(), "");
        // A model chosen together with the switch is kept and checked for the new CLI.
        assert_eq!(mode2_model_for(Codex, "gpt-5.5", Opencode, "anthropic/claude-sonnet-5-5").unwrap(), "anthropic/claude-sonnet-5-5");
        assert_eq!(mode2_model_for(Codex, "gpt-5.5", Opencode, "claude-sonnet").unwrap_err().code, ErrorCode::CliUnsupported);
        assert_eq!(mode2_model_for(Opencode, "", Opencode, "/model").unwrap_err().code, ErrorCode::CliUnsupported);
        assert_eq!(mode2_model_for(Opencode, "", Opencode, "provider/").unwrap_err().code, ErrorCode::CliUnsupported);
        // Same CLI: the model is trimmed and validated; empty means the CLI's default.
        assert_eq!(mode2_model_for(Antigravity, "", Antigravity, "  gemini-4-hydrogen-low  ").unwrap(), "gemini-4-hydrogen-low");
        assert_eq!(mode2_model_for(Opencode, "a/b", Opencode, "").unwrap(), "");
        assert!(mode2_model_for(Codex, "", Codex, "--dangerous").is_err());
    }

    #[test]
    fn doctor_verifies_only_when_the_drawn_colour_is_named() {
        let target = ProviderTarget { backend: crate::state::AnalysisBackend::Mode1, host: None };
        let mut st = ProviderVerificationState::default();
        let r = doctor_verdict(&mut st, target, "fp".into(), cli::DoctorColor::Green, "Green.", vec![]);
        assert!(r.ok && r.error.is_none());
        assert_eq!((st.connection_status, st.verification_fingerprint.as_str()), (ConnectionStatus::Verified, "fp"));
        assert!(r.evidence[0].contains("green") && r.evidence[1] == "answer: Green.");

        let long = format!("I cannot see any image here. {}", "x".repeat(300));
        let r = doctor_verdict(&mut st, target, "fp".into(), cli::DoctorColor::Green, &long, vec!["cli note".into()]);
        assert!(!r.ok);
        assert_eq!(r.connection_status, ConnectionStatus::Failed);
        assert!(st.verification_fingerprint.is_empty());
        let err = r.error.unwrap();
        assert_eq!(err.code, ErrorCode::ProviderFailed);
        assert!(err.detail.contains("green") && err.detail.contains("not verified"), "{}", err.detail);
        assert!(r.evidence[0].starts_with("image reading not confirmed"));
        assert!(r.evidence[1].starts_with("answer: I cannot see") && r.evidence[1].chars().count() <= 128);
        assert_eq!(r.evidence[2], "cli note");

        let r = doctor_verdict(&mut st, target, "fp".into(), cli::DoctorColor::Red, "red, green or blue", vec![]);
        assert!(!r.ok && r.error.unwrap().detail.contains("also names"));
    }
}
