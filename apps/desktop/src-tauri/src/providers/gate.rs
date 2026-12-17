//! Three-tier gate: adapter support x connection status x user consent, bound to an
//! invalidation fingerprint (target, version, model, auth kind, adapter policy, consent revision).

use crate::errors::{AppError, ErrorCode};
use crate::storage::{
    AdapterSupportTier, AgentHostId, ConnectionStatus, ProviderVerificationState,
    CONSENT_POLICY_REVISION,
};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Bumped whenever adapter argv/isolation policy changes; invalidates every verification.
pub const ADAPTER_POLICY_REVISION: &str = "adapters-2026-12-v2";

/// `^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$` — no leading `-` (flag injection), no shell metacharacters.
pub fn validate_model_id(model_id: &str) -> Result<(), AppError> {
    let bytes = model_id.as_bytes();
    let ok = !bytes.is_empty()
        && bytes.len() <= 128
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(*b, b'.' | b'_' | b':' | b'/' | b'-'));
    if ok {
        Ok(())
    } else {
        Err(AppError::new(
            ErrorCode::CliUnsupported,
            "model_id must match ^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$",
        ))
    }
}

pub struct FingerprintInput<'a> {
    pub backend: &'a str,
    pub target: &'a str,
    pub version: &'a str,
    pub model_id: &'a str,
    pub auth_kind: &'a str,
    pub adapter_support: AdapterSupportTier,
}

pub fn compute_verification_fingerprint(input: &FingerprintInput<'_>) -> String {
    format!(
        "v1|{}|{}|{}|{}|{}|{:?}|{}|{}",
        input.backend,
        input.target.trim(),
        input.version.trim(),
        input.model_id.trim(),
        input.auth_kind,
        input.adapter_support,
        ADAPTER_POLICY_REVISION,
        CONSENT_POLICY_REVISION
    )
}

pub fn host_key(host: AgentHostId) -> String {
    serde_json::to_string(&host)
        .unwrap_or_default()
        .trim_matches('"')
        .to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct BackendGateStatus {
    /// `mode1` or `mode2`
    pub backend: String,
    pub host: Option<AgentHostId>,
    pub adapter_support: AdapterSupportTier,
    pub connection_status: ConnectionStatus,
    pub consent_valid: bool,
    pub fingerprint_valid: bool,
    /// May be the default Enter backend. Mode 1: `supported` + verified live doctor + consent.
    /// Mode 2: any runnable adapter + free diagnosis (or verified doctor) + consent.
    pub eligible_default_enter: bool,
    /// Explicit, user-initiated runs (never default Enter) for supported/experimental adapters.
    pub can_run_manually: bool,
    pub reasons: Vec<String>,
}

pub fn consent_valid(state: &ProviderVerificationState, target: &str, model_id: &str) -> bool {
    let c = &state.user_consent;
    c.accepted
        && c.policy_revision == CONSENT_POLICY_REVISION
        && c.accepted_endpoint_or_binary == target
        && c.accepted_model == model_id
}

pub fn evaluate_gate(
    backend: &str,
    host: Option<AgentHostId>,
    state: &ProviderVerificationState,
    current_fingerprint: &str,
    target: &str,
    model_id: &str,
) -> BackendGateStatus {
    let mut reasons = Vec::new();
    let consent = consent_valid(state, target, model_id);
    let fp_valid = !current_fingerprint.is_empty() && state.verification_fingerprint == current_fingerprint;
    let verified = state.connection_status == ConnectionStatus::Verified && fp_valid;
    // Mode 2 runs only official, locally logged-in CLIs whose installation (path + version) is
    // re-checked before every run, so the free diagnosis plus consent is enough for default Enter.
    // Mode 1 keeps requiring a verified live doctor.
    let preflight_rule = backend == "mode2";
    match state.adapter_support {
        AdapterSupportTier::Supported => {}
        AdapterSupportTier::Experimental if preflight_rule => {
            reasons.push("adapter is experimental: the 7 isolation evidences are not measured yet".into())
        }
        AdapterSupportTier::Experimental => reasons.push("adapter is experimental: manual runs only".into()),
        AdapterSupportTier::Unsupported => reasons.push("adapter is unsupported: execution refused".into()),
    }
    if !consent {
        reasons.push("consent missing or bound to a different target/model/policy revision".into());
    }
    if state.connection_status == ConnectionStatus::Verified && !fp_valid {
        reasons.push("verification fingerprint changed (binary/version/model/endpoint/auth/policy)".into());
    } else if !verified && !preflight_rule {
        reasons.push("approved live doctor has not verified this configuration".into());
    }
    let reachable = state.connection_status == ConnectionStatus::BinaryFound || verified;
    if !reachable {
        reasons.push("free pre-flight diagnosis has not passed".into());
    }
    let runnable = state.adapter_support != AdapterSupportTier::Unsupported;
    let eligible_default_enter = if preflight_rule {
        runnable && reachable && consent
    } else {
        state.adapter_support == AdapterSupportTier::Supported && verified && consent
    };
    BackendGateStatus {
        backend: backend.to_string(),
        host,
        adapter_support: state.adapter_support,
        connection_status: state.connection_status,
        consent_valid: consent,
        fingerprint_valid: fp_valid,
        eligible_default_enter,
        can_run_manually: runnable && consent && reachable,
        reasons,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::UserConsentRecord;

    fn verified_state(fp: &str) -> ProviderVerificationState {
        ProviderVerificationState {
            adapter_support: AdapterSupportTier::Supported,
            connection_status: ConnectionStatus::Verified,
            user_consent: UserConsentRecord {
                accepted: true,
                policy_revision: CONSENT_POLICY_REVISION.into(),
                accepted_endpoint_or_binary: "https://api.example.com/v1".into(),
                accepted_model: "vision-1".into(),
                accepted_at_epoch_sec: Some(1_700_000_000),
            },
            detected_binary_path: None,
            detected_cli_version: None,
            verification_fingerprint: fp.into(),
            ..Default::default()
        }
    }

    fn fp(model: &str, auth: &str, support: AdapterSupportTier) -> String {
        compute_verification_fingerprint(&FingerprintInput {
            backend: "mode1",
            target: "https://api.example.com/v1",
            version: "",
            model_id: model,
            auth_kind: auth,
            adapter_support: support,
        })
    }

    #[test]
    fn rejects_flag_injection_in_model_id() {
        assert!(validate_model_id("gpt-4.1-mini").is_ok());
        assert!(validate_model_id("anthropic/claude-sonnet:latest").is_ok());
        assert!(validate_model_id("--dangerously-skip-permissions").is_err());
        assert!(validate_model_id("-m").is_err());
        assert!(validate_model_id("model;rm -rf /").is_err());
        assert!(validate_model_id("model name").is_err());
        assert!(validate_model_id("").is_err());
        assert!(validate_model_id(&"a".repeat(129)).is_err());
        assert!(validate_model_id(&"a".repeat(128)).is_ok());
    }

    #[test]
    fn three_tier_gate_and_fingerprint_invalidation() {
        let current = fp("vision-1", "keyring", AdapterSupportTier::Supported);
        let st = verified_state(&current);
        let g = evaluate_gate("mode1", None, &st, &current, "https://api.example.com/v1", "vision-1");
        assert!(g.eligible_default_enter && g.can_run_manually, "{:?}", g.reasons);

        // Model / auth / support tier changes all invalidate the verification.
        for changed in [
            fp("vision-2", "keyring", AdapterSupportTier::Supported),
            fp("vision-1", "none_local", AdapterSupportTier::Supported),
            fp("vision-1", "keyring", AdapterSupportTier::Experimental),
        ] {
            let g = evaluate_gate("mode1", None, &st, &changed, "https://api.example.com/v1", "vision-1");
            assert!(!g.eligible_default_enter);
            assert!(!g.fingerprint_valid);
            assert!(!g.can_run_manually);
        }

        // Consent is bound to target + model + policy revision.
        let g = evaluate_gate("mode1", None, &st, &current, "https://other.example.com/v1", "vision-1");
        assert!(!g.consent_valid && !g.eligible_default_enter && !g.can_run_manually);
        let mut old_policy = st.clone();
        old_policy.user_consent.policy_revision = "v0.9".into();
        assert!(!evaluate_gate("mode1", None, &old_policy, &current, "https://api.example.com/v1", "vision-1").consent_valid);

        // Mode 1 experimental: manual only. Unsupported: nothing.
        let mut exp = st.clone();
        exp.adapter_support = AdapterSupportTier::Experimental;
        let g = evaluate_gate("mode1", None, &exp, &current, "https://api.example.com/v1", "vision-1");
        assert!(!g.eligible_default_enter && g.can_run_manually);
        exp.adapter_support = AdapterSupportTier::Unsupported;
        let g = evaluate_gate("mode2", Some(AgentHostId::Codex), &exp, &current, "https://api.example.com/v1", "vision-1");
        assert!(!g.eligible_default_enter && !g.can_run_manually);

        // Mode 1 never accepts the free pre-flight alone for default Enter.
        let mut pre = st.clone();
        pre.connection_status = ConnectionStatus::BinaryFound;
        pre.verification_fingerprint.clear();
        let g = evaluate_gate("mode1", None, &pre, &current, "https://api.example.com/v1", "vision-1");
        assert!(g.can_run_manually && !g.eligible_default_enter);
    }

    #[test]
    fn mode2_default_enter_after_free_diagnosis_and_consent() {
        let target = "C:/cli/claude.exe";
        let mut st = verified_state("");
        st.adapter_support = AdapterSupportTier::Experimental;
        st.connection_status = ConnectionStatus::BinaryFound;
        st.user_consent.accepted_endpoint_or_binary = target.into();
        st.user_consent.accepted_model = String::new();
        let fp_now = "mode2-fp";
        for host in [AgentHostId::Codex, AgentHostId::ClaudeCode, AgentHostId::Antigravity, AgentHostId::Opencode, AgentHostId::Kiro] {
            let g = evaluate_gate("mode2", Some(host), &st, fp_now, target, "");
            assert!(g.can_run_manually && g.eligible_default_enter, "{host:?}: {:?}", g.reasons);
        }
        // Each tier still blocks on its own.
        let mut no_consent = st.clone();
        no_consent.user_consent.accepted = false;
        let mut undiagnosed = st.clone();
        undiagnosed.connection_status = ConnectionStatus::Unchecked;
        let mut failed = st.clone();
        failed.connection_status = ConnectionStatus::Failed;
        let mut stale = st.clone();
        stale.connection_status = ConnectionStatus::Verified;
        stale.verification_fingerprint = "old-fp".into();
        let mut unsupported = st.clone();
        unsupported.adapter_support = AdapterSupportTier::Unsupported;
        for blocked in [no_consent, undiagnosed, failed, stale, unsupported] {
            let g = evaluate_gate("mode2", Some(AgentHostId::Codex), &blocked, fp_now, target, "");
            assert!(!g.eligible_default_enter && !g.can_run_manually, "{blocked:?}");
        }
        // Consent is bound to the binary and the model.
        assert!(!evaluate_gate("mode2", Some(AgentHostId::Codex), &st, fp_now, "C:/other/codex.exe", "").eligible_default_enter);
        assert!(!evaluate_gate("mode2", Some(AgentHostId::Codex), &st, fp_now, target, "gpt-6-luna").eligible_default_enter);
    }

    #[test]
    fn host_keys_match_settings_map_keys() {
        assert_eq!(host_key(AgentHostId::ClaudeCode), "claude_code");
        assert_eq!(host_key(AgentHostId::Kiro), "kiro");
    }
}
