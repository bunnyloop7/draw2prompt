import { invoke } from "@tauri-apps/api/core";

export interface WindowRectDto {
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CaptureFrameMetaDto {
  session_id: string;
  generation: number;
  capture_id: string;
  frame_token: string;
  source: "screen" | "clipboard" | "file";
  width_px: number;
  height_px: number;
  origin_x: number;
  origin_y: number;
  scale_factor: number | null;
  windows: WindowRectDto[];
}

export type DefaultEnterBackend = "mode0" | "mode1" | "mode2";
export type AdapterSupportTier = "supported" | "experimental" | "unsupported";
export type ConnectionStatus = "unchecked" | "binary_found" | "verified" | "failed";

export interface UserConsentRecord {
  accepted: boolean;
  policy_revision: string;
  accepted_endpoint_or_binary: string;
  accepted_model: string;
  accepted_at_epoch_sec: number | null;
}

export interface ProviderVerificationState {
  adapter_support: AdapterSupportTier;
  connection_status: ConnectionStatus;
  user_consent: UserConsentRecord;
  detected_binary_path: string | null;
  detected_cli_version: string | null;
  verification_fingerprint: string;
}

export interface SettingsV1Dto {
  schema_version: number;
  last_capture_mode: "region" | "window" | "fullscreen";
  global_shortcut: string;
  active_profile: "local_cli_agent" | "gui_web_vlm" | "video_image_tool";
  active_host: "codex" | "claude_code" | "antigravity" | "opencode" | "kiro" | "generic";
  output_language: "en" | "zh" | "ja" | "ko";
  skill_installed_by_host: Record<string, boolean>;
  render_memo_labels_on_image: boolean;
  wsl_path_conversion: boolean;
  edge_snap_strength_pct: number;
  launch_on_startup: boolean;
  default_enter_backend: DefaultEnterBackend;
  mode1: {
    provider_kind: "openai_compatible" | "gemini" | "anthropic";
    endpoint_url: string;
    model_id: string;
    is_local_server: boolean;
    timeout_ms: number;
    verification: ProviderVerificationState;
  };
  mode2: {
    active_cli: "codex" | "claude_code" | "antigravity" | "opencode" | "kiro" | "generic";
    model_id: string;
    timeout_ms: number;
    cli_states: Record<string, ProviderVerificationState>;
  };
}

export interface FastDiagnoseReportDto {
  binary_path: string | null;
  cli_version: string | null;
  adapter_support: AdapterSupportTier;
  connection_status: ConnectionStatus;
  notes: string[];
}

export interface CommitResultDto {
  temp_png_path: string | null;
  clipboard_written: boolean;
  clipboard_conflict: boolean;
}

export interface LastResultSummaryDto {
  capture_id: string;
  mode0_text: string;
  analysis_text: string | null;
  geometry_json: string;
  temp_png_path: string | null;
  age_seconds: number;
}

export const tauriApi = {
  getSettings: () => invoke<SettingsV1Dto>("get_settings"),
  saveSettings: (next: SettingsV1Dto) => invoke<SettingsV1Dto>("save_settings", { next }),
  saveMode1ApiKey: (apiKey: string) => invoke<void>("save_mode1_api_key", { apiKey }),
  startMonitorCapture: () => invoke<CaptureFrameMetaDto>("start_monitor_capture"),
  getFrameRgbaBinary: (frameToken: string) =>
    invoke<ArrayBuffer>("get_frame_rgba_binary", { frameToken }),
  openClipboardImage: () => invoke<CaptureFrameMetaDto>("open_clipboard_image_session"),
  openStillImageBytes: (bytes: number[]) =>
    invoke<CaptureFrameMetaDto>("open_still_image_bytes", { bytes }),
  commitMode0Copy: (payload: {
    captureId: string;
    mode0Text: string;
    geometryJson: string;
    pngBytes: number[];
    copyMode: "text" | "image";
    saveTempFile: boolean;
  }) => invoke<CommitResultDto>("commit_mode0_copy", payload),
  runMode1BackgroundAnalysis: (payload: {
    captureId: string;
    mode0Text: string;
    geometryJson: string;
    pngBytes: number[];
  }) => invoke<CommitResultDto>("run_mode1_background_analysis", payload),
  runMode2BackgroundAnalysis: (payload: {
    captureId: string;
    mode0Text: string;
    geometryJson: string;
    pngBytes: number[];
  }) => invoke<CommitResultDto>("run_mode2_background_analysis", payload),
  updateGlobalShortcut: (newShortcut: string) =>
    invoke<SettingsV1Dto>("update_global_shortcut", { newShortcut }),
  getLastResultSummary: () => invoke<LastResultSummaryDto | null>("get_last_result_summary"),
  recopyLastResult: (asImage: boolean) => invoke<void>("recopy_last_result", { asImage }),
  cancelSession: () => invoke<void>("cancel_current_session"),
  diagnoseCliFast: (host: SettingsV1Dto["active_host"]) =>
    invoke<FastDiagnoseReportDto>("diagnose_cli_fast", { host }),
  recordConsentTimestamp: () => invoke<number>("record_user_consent_timestamp")
};
