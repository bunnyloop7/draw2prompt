import { invoke } from "@tauri-apps/api/core";
import type { AdapterSupportTier } from "./types/generated/AdapterSupportTier";
import type { AgentHostId } from "./types/generated/AgentHostId";
import type { AnalysisBackend } from "./types/generated/AnalysisBackend";
import type { AnalysisOutcome } from "./types/generated/AnalysisOutcome";
import type { AnalysisRequest } from "./types/generated/AnalysisRequest";
import type { BackendGateStatus } from "./types/generated/BackendGateStatus";
import type { BundleSnapshot } from "./types/generated/BundleSnapshot";
import type { CaptureFrameMeta } from "./types/generated/CaptureFrameMeta";
import type { CommitResultPayload } from "./types/generated/CommitResultPayload";
import type { ConnectionStatus } from "./types/generated/ConnectionStatus";
import type { DefaultEnterBackend } from "./types/generated/DefaultEnterBackend";
import type { DoctorApprovalTicket } from "./types/generated/DoctorApprovalTicket";
import type { DoctorReport } from "./types/generated/DoctorReport";
import type { EditorHandoffPayload } from "./types/generated/EditorHandoffPayload";
import type { ExportResolutionPreset } from "./types/generated/ExportResolutionPreset";
import type { ExternalPayloadPreview } from "./types/generated/ExternalPayloadPreview";
import type { FastDiagnoseReport } from "./types/generated/FastDiagnoseReport";
import type { LastResultSummary } from "./types/generated/LastResultSummary";
import type { McpHostCommand } from "./types/generated/McpHostCommand";
import type { Mode1ConfigInput } from "./types/generated/Mode1ConfigInput";
import type { Mode1ProviderKind } from "./types/generated/Mode1ProviderKind";
import type { Mode1ProviderPreset } from "./types/generated/Mode1ProviderPreset";
import type { Mode2ConfigInput } from "./types/generated/Mode2ConfigInput";
import type { ModelListEntry } from "./types/generated/ModelListEntry";
import type { ModelListResult } from "./types/generated/ModelListResult";
import type { ModelListSource } from "./types/generated/ModelListSource";
import type { OverlayReadyStage } from "./types/generated/OverlayReadyStage";
import type { OverlayStatus } from "./types/generated/OverlayStatus";
import type { ProviderTarget } from "./types/generated/ProviderTarget";
import type { ProviderVerificationState } from "./types/generated/ProviderVerificationState";
import type { RecentSessionPayload } from "./types/generated/RecentSessionPayload";
import type { RecentSessionSummary } from "./types/generated/RecentSessionSummary";
import type { SessionStateSnapshot } from "./types/generated/SessionStateSnapshot";
import type { SessionStatus } from "./types/generated/SessionStatus";
import type { SettingsV1 } from "./types/generated/SettingsV1";
import type { StartupReport } from "./types/generated/StartupReport";
import type { UpdateCheckResult } from "./types/generated/UpdateCheckResult";
import type { UserConsentRecord } from "./types/generated/UserConsentRecord";
import type { WindowRect } from "./types/generated/WindowRect";

// All DTOs come from the Rust definitions via ts-rs (src/types/generated). The `*Dto` names are
// kept as aliases so existing UI code keeps compiling.
export type WindowRectDto = WindowRect;
export type CaptureFrameMetaDto = CaptureFrameMeta;
export type SettingsV1Dto = SettingsV1;
export type FastDiagnoseReportDto = FastDiagnoseReport;
export type CommitResultDto = CommitResultPayload;
export type LastResultSummaryDto = LastResultSummary;
export type {
  AdapterSupportTier,
  AgentHostId,
  AnalysisOutcome,
  AnalysisRequest,
  BackendGateStatus,
  BundleSnapshot,
  ConnectionStatus,
  DefaultEnterBackend,
  DoctorApprovalTicket,
  DoctorReport,
  EditorHandoffPayload,
  ExportResolutionPreset,
  ExternalPayloadPreview,
  McpHostCommand,
  Mode1ConfigInput,
  Mode1ProviderKind,
  Mode1ProviderPreset,
  Mode2ConfigInput,
  ModelListEntry,
  ModelListResult,
  ModelListSource,
  OverlayReadyStage,
  OverlayStatus,
  ProviderTarget,
  ProviderVerificationState,
  RecentSessionPayload,
  RecentSessionSummary,
  SessionStateSnapshot,
  SessionStatus,
  StartupReport,
  UpdateCheckResult,
  UserConsentRecord
};

/** Backend → WebView events (see src-tauri/src/lifecycle.rs). */
export const TAURI_EVENTS = {
  triggerCapture: "draw2prompt://trigger-capture",
  captureError: "draw2prompt://capture-error",
  overlayPrepare: "draw2prompt://overlay-prepare",
  overlayClear: "draw2prompt://overlay-clear",
  captureReady: "draw2prompt://capture-ready",
  editorOpen: "draw2prompt://editor-open",
  sessionReopen: "draw2prompt://session-reopen",
  analysisProgress: "draw2prompt://analysis-progress",
  updateRequested: "draw2prompt://update-check-requested"
} as const;

const textEncoder = new TextEncoder();

/** Packs `[u32_le meta_len][UTF-8 JSON meta][raw binary bytes]` for Tauri v2 raw-body IPC. */
function packBinaryEnvelope(meta: unknown, bytes: Uint8Array): Uint8Array {
  const header = textEncoder.encode(JSON.stringify(meta));
  const out = new Uint8Array(4 + header.byteLength + bytes.byteLength);
  new DataView(out.buffer).setUint32(0, header.byteLength, true);
  out.set(header, 4);
  out.set(bytes, 4 + header.byteLength);
  return out;
}

interface ExternalPayloadInput {
  mode0Text: string;
  externalText?: string;
  geometryJson: string;
  pngBytes: Uint8Array;
  /** Target the preview is for: Mode 1 adds the OpenCode catalog's image-support check. */
  backend?: AnalysisBackend;
}

export const tauriApi = {
  // Session / capture
  getSessionState: () => invoke<SessionStateSnapshot>("get_session_state"),
  startMonitorCapture: () => invoke<CaptureFrameMetaDto>("start_monitor_capture"),
  getFrameRgbaBinary: (frameToken: string) =>
    invoke<ArrayBuffer>("get_frame_rgba_binary", { frameToken }),
  openClipboardImage: () => invoke<CaptureFrameMetaDto>("open_clipboard_image_session"),
  openStillImageBytes: (bytes: Uint8Array) =>
    invoke<CaptureFrameMetaDto>("open_still_image_bytes", bytes),
  openStillImagePath: (path: string) =>
    invoke<CaptureFrameMetaDto>("open_still_image_path", { path }),
  copyPlainText: (text: string) => invoke<void>("copy_plain_text", { text }),
  commitMode0Copy: (payload: {
    captureId: string;
    mode0Text: string;
    geometryJson: string;
    pngBytes: Uint8Array;
    copyMode: "text" | "image";
    saveTempFile: boolean;
    editorStateJson: string | null;
  }) =>
    invoke<CommitResultDto>(
      "commit_mode0_copy",
      packBinaryEnvelope(
        {
          capture_id: payload.captureId,
          mode0_text: payload.mode0Text,
          geometry_json: payload.geometryJson,
          copy_mode: payload.copyMode,
          save_temp_file: payload.saveTempFile,
          editor_state_json: payload.editorStateJson
        },
        payload.pngBytes
      )
    ),
  getLastResultSummary: () => invoke<LastResultSummaryDto | null>("get_last_result_summary"),
  recopyLastResult: (asImage: boolean) => invoke<void>("recopy_last_result", { asImage }),
  addToBundle: (payload: { captureId: string; geometryJson: string; pngBytes: Uint8Array }) =>
    invoke<BundleSnapshot>(
      "add_to_bundle",
      packBinaryEnvelope({ capture_id: payload.captureId, geometry_json: payload.geometryJson }, payload.pngBytes)
    ),
  getBundle: () => invoke<BundleSnapshot | null>("get_bundle"),
  moveBundleItem: (itemId: string, toIndex: number) =>
    invoke<BundleSnapshot | null>("move_bundle_item", { itemId, toIndex }),
  removeBundleItem: (itemId: string) => invoke<BundleSnapshot | null>("remove_bundle_item", { itemId }),
  clearBundle: () => invoke<void>("clear_bundle"),
  commitBundleCopy: (payload: { bundleId: string; itemIds: string[]; bundleText: string }) =>
    invoke<CommitResultDto>("commit_bundle_copy", payload),
  /** Esc: keeps the frame + serialized editor state for 5 minutes (re-open). */
  cancelSession: (editorStateJson?: string) =>
    invoke<void>("cancel_current_session", { editorStateJson }),
  reopenRecentSession: () => invoke<RecentSessionPayload>("reopen_recent_session"),
  getRecentSessionSummary: () =>
    invoke<RecentSessionSummary | null>("get_recent_session_summary"),

  // Overlay lifecycle (overlay window only, except status / handoff take)
  overlayAttach: () => invoke<OverlayStatus>("overlay_attach"),
  overlaySetCaptureMode: (mode: SettingsV1["last_capture_mode"]) =>
    invoke<void>("overlay_set_capture_mode", { mode }),
  overlayReportReady: (frameToken: string, stage: OverlayReadyStage) =>
    invoke<OverlayStatus>("overlay_report_ready", { frameToken, stage }),
  overlayReportCleared: () => invoke<OverlayStatus>("overlay_report_cleared"),
  getOverlayStatus: () => invoke<OverlayStatus>("get_overlay_status"),
  overlayOpenEditor: (editorStateJson: string) =>
    invoke<void>("overlay_open_editor", { editorStateJson }),
  takeEditorHandoff: () => invoke<EditorHandoffPayload | null>("take_editor_handoff"),

  // Settings (main window only for writes)
  getSettings: () => invoke<SettingsV1Dto>("get_settings"),
  saveSettings: (next: SettingsV1Dto) => invoke<SettingsV1Dto>("save_settings", { next }),
  updateGlobalShortcut: (newShortcut: string) =>
    invoke<SettingsV1Dto>("update_global_shortcut", { newShortcut }),
  setLaunchOnStartup: (enabled: boolean) =>
    invoke<SettingsV1Dto>("set_launch_on_startup", { enabled }),
  setAgentHandoffEnabled: (enabled: boolean) =>
    invoke<SettingsV1Dto>("set_agent_handoff_enabled", { enabled }),
  getMcpRegistrationCommands: () => invoke<McpHostCommand[]>("get_mcp_registration_commands"),
  copyMcpRegistrationCommand: (host: AgentHostId) => invoke<void>("copy_mcp_registration_command", { host }),
  getStartupReport: () => invoke<StartupReport>("get_startup_report"),
  checkForUpdates: () => invoke<UpdateCheckResult>("check_for_updates"),

  // Mode 1 / Mode 2 configuration, diagnosis, doctor, consent, gate
  saveMode1ApiKey: (apiKey: string, presetId?: string) => invoke<void>("save_mode1_api_key", { apiKey, presetId }),
  clearMode1ApiKey: (presetId?: string) => invoke<void>("clear_mode1_api_key", { presetId }),
  hasMode1ApiKey: (presetId?: string) => invoke<boolean>("has_mode1_api_key", { presetId }),
  getMode1ProviderPresets: () => invoke<Mode1ProviderPreset[]>("get_mode1_provider_presets"),
  /** Free model list (no generation call). Omit `config` to use the saved Mode 1 settings. */
  listMode1Models: (config?: Mode1ConfigInput) =>
    invoke<ModelListResult>("list_mode1_models", { config }),
  updateMode1Config: (config: Mode1ConfigInput) =>
    invoke<SettingsV1Dto>("update_mode1_config", { config }),
  updateMode2Config: (config: Mode2ConfigInput) =>
    invoke<SettingsV1Dto>("update_mode2_config", { config }),
  /** Mode 2 CLI key (OS keychain): injected only into that CLI's own key variables. */
  saveMode2ApiKey: (host: AgentHostId, apiKey: string) =>
    invoke<void>("save_mode2_api_key", { host, apiKey }),
  clearMode2ApiKey: (host: AgentHostId) => invoke<void>("clear_mode2_api_key", { host }),
  hasMode2ApiKey: (host: AgentHostId) => invoke<boolean>("has_mode2_api_key", { host }),
  /** Free model list from the CLI (or its official API when a key is saved), with fallbacks. */
  listMode2Models: (host: AgentHostId) => invoke<ModelListResult>("list_mode2_models", { host }),
  diagnoseMode1Fast: () => invoke<FastDiagnoseReportDto>("diagnose_mode1_fast"),
  diagnoseCliFast: (host: AgentHostId) =>
    invoke<FastDiagnoseReportDto>("diagnose_cli_fast", { host }),
  /** Live doctor makes one real model call (may consume quota): approval first, 2 min, single use. */
  requestDoctorApproval: (target: ProviderTarget) =>
    invoke<DoctorApprovalTicket>("request_doctor_approval", { target }),
  runDoctorLive: (target: ProviderTarget, nonce: string) =>
    invoke<DoctorReport>("run_doctor_live", { target, nonce }),
  recordProviderConsent: (target: ProviderTarget, accepted: boolean) =>
    invoke<BackendGateStatus>("record_provider_consent", { target, accepted }),
  getBackendGateStatus: () => invoke<BackendGateStatus[]>("get_backend_gate_status"),

  // Background analysis
  startBackgroundAnalysis: (request: AnalysisRequest, pngBytes: Uint8Array, defaultEnter = false) =>
    invoke<AnalysisOutcome>(
      "start_background_analysis",
      packBinaryEnvelope({ request, default_enter: defaultEnter }, pngBytes)
    ),
  cancelAnalysis: () => invoke<boolean>("cancel_analysis"),
  copyAnalysisResult: () => invoke<SessionStatus>("copy_analysis_result"),
  previewExternalPayload: (payload: ExternalPayloadInput) =>
    invoke<ExternalPayloadPreview>(
      "preview_external_payload",
      packBinaryEnvelope(
        {
          mode0_text: payload.mode0Text,
          external_text: payload.externalText ?? null,
          geometry_json: payload.geometryJson,
          backend: payload.backend ?? null
        },
        payload.pngBytes
      )
    ),
  previewExternalPng: (previewToken: string) =>
    invoke<ArrayBuffer>("preview_external_png", { previewToken })
};
