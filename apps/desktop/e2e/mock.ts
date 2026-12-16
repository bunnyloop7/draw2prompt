// Vite test entry. No mock code or test switch in the packaged app.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { TAURI_EVENTS as events } from "../src/tauriApi";

const params = new URLSearchParams(location.search);
const overlay = params.has("overlay");
const meta = {
  session_id: "sess_demo", capture_id: "cap_1234567890", frame_token: "frame0", generation: 1, source: "screen",
  width_px: 640, height_px: 360, scale_factor: 1, origin_x: -640, origin_y: 0,
  windows: [{ title: "Demo", x: -20, y: 32, width: 420, height: 260 }]
};
const settings = {
  schema_version: 1, active_host: "codex", output_language: "en", active_profile: "local_cli_agent",
  execution_policy: "confirm_first", last_capture_mode: params.get("mode") ?? "region",
  internal_shortcuts: {}, global_shortcut: "Control+Shift+Alt+D", skill_installed_by_host: {},
  render_memo_labels_on_image: true, wsl_path_conversion: false, edge_snap_strength_pct: 50, launch_on_startup: false,
  default_enter_backend: params.get("backend") ?? "mode0",
  mode1: { provider_kind: "openai_compatible", endpoint_url: "http://127.0.0.1:11434/v1/chat/completions",
    model_id: "vision", is_local_server: true, timeout_ms: 30000, verification: {} },
  mode2: { active_cli: "claude_code", model_id: "demo", timeout_ms: 45000, cli_states: {} }
};
const gates = [null, "codex", "claude_code", "antigravity", "opencode", "kiro"].map(host => {
  const verified = params.has("verified") && (!host || host === "claude_code");
  return {
    backend: host ? "mode2" : "mode1", host,
    adapter_support: !host ? "supported" : host === "claude_code" ? "experimental" : "unsupported",
    connection_status: verified ? "verified" : "unchecked", fingerprint_valid: verified,
    consent_valid: verified, can_run_manually: verified, eligible_default_enter: verified && !host
  };
});
const calls: string[] = [];
let recent: string | null = null;
let handoff: string | null = null;
let last: Record<string, unknown> | null = null;
let finish: (value: object) => void;
let cancelled = false;
let generation = meta.generation;
let lastProgress: object;

async function prepare(token = meta.frame_token, state: string | null = null) {
  meta.frame_token = token;
  await emit(events.overlayPrepare, { meta: { ...meta }, editor_state_json: state });
}
const bridge = {
  settings, calls, gates, prepare, events,
  trigger: () => emit(events.triggerCapture),
  clear: () => emit(events.overlayClear),
  handoff: () => handoff,
  take: (state: string) => { handoff = state; return emit(events.editorOpen); },
  replayProgress: () => emit(events.analysisProgress, lastProgress),
  data: {} as Record<string, unknown>,
  ready: [] as string[],
  error: (code: string) => emit(events.captureError, { code, detail: "sensitive detail and stacktrace" }),
  finish: (conflict = false, code?: string) => {
    const text = "Observed geometry\nModel interpretation";
    if (!code) last = { age_seconds: 0, analysis_text: text, clipboard_conflict_pending: conflict };
    finish({ session_id: meta.session_id, generation, status: conflict ? "CLIPBOARD_CONFLICT" : "READY",
      discarded: cancelled, final_text: code ? null : text, clipboard_written: false, clipboard_conflict: conflict,
      error: code ? { code, detail: "sensitive detail and stacktrace" } : null });
  }
};
Object.assign(window, { bridge });
mockWindows(overlay ? "overlay" : "main");
mockIPC(async (cmd, args) => {
  const a = args as Record<string, any>;
  calls.push(cmd);
  switch (cmd) {
    case "get_settings": return { ...settings };
    case "get_backend_gate_status": return structuredClone(gates);
    case "save_settings": return { ...Object.assign(settings, a.next) };
    case "get_session_state": return { session_id: meta.session_id };
    case "get_startup_report": return {};
    case "get_last_result_summary": return last;
    case "get_recent_session_summary": return recent ? { ...meta, age_seconds: 0 } : null;
    case "start_monitor_capture": return { ...meta };
    case "open_clipboard_image_session": return { ...meta, source: "clipboard" };
    case "open_still_image_bytes": return { ...meta, source: "file" };
    case "get_frame_rgba_binary": {
      const pixels = new Uint8ClampedArray(640 * 360 * 4);
      for (let i = 0; i < pixels.length; i += 4) {
        const x = i / 4 % 640;
        pixels.set(x < 180 ? [50, 150, 120, 255] : [231, 214, 168, 255], i);
      }
      return pixels.buffer;
    }
    case "overlay_attach": return { phase: "prewarmed" };
    case "overlay_report_ready":
      bridge.ready.push(a.frameToken + ":" + a.stage);
      return { frame_token: a.frameToken, phase: a.stage === "frame_decoded" ? a.stage : "visible" };
    case "overlay_report_cleared": return { phase: "prewarmed" };
    case "overlay_set_capture_mode": settings.last_capture_mode = a.mode; return;
    case "overlay_open_editor": handoff = a.editorStateJson; await bridge.clear(); return;
    case "take_editor_handoff": {
      const state = handoff;
      handoff = null;
      return state ? { meta, editor_state_json: state, session_id: meta.session_id } : null;
    }
    case "cancel_current_session": recent = a.editorStateJson; if (overlay) await bridge.clear(); return;
    case "reopen_recent_session": {
      const payload = { meta, editor_state_json: recent, opened_in: "main" };
      recent = null;
      await emit(events.sessionReopen, payload);
      return payload;
    }
    case "commit_mode0_copy":
      bridge.data = a;
      last = { age_seconds: 0, mode0_text: "local" };
      if (overlay) await bridge.clear();
      return { clipboard_written: true, clipboard_conflict: false };
    case "recopy_last_result": bridge.data = a; return;
    case "update_mode1_config":
    case "update_mode2_config":
      Object.assign(cmd.includes("mode1") ? settings.mode1 : settings.mode2, a.config);
      settings.default_enter_backend = "mode0";
      return { ...settings };
    case "save_mode1_api_key":
    case "clear_mode1_api_key": return;
    case "diagnose_mode1_fast":
    case "diagnose_cli_fast": {
      const gate = gates.find(g => g.host === (a?.host ?? null))!;
      gate.connection_status = "binary_found";
      return { ...gate, notes: [] };
    }
    case "request_doctor_approval":
      return { target: a.target, target_identity: "demo", nonce: "single-use", expires_in_sec: 120, model_id: "demo" };
    case "run_doctor_live": {
      const gate = gates.find(g => g.host === a.target.host)!;
      if (a.nonce !== "single-use") throw { code: "APPROVAL_REQUIRED" };
      gate.connection_status = "verified";
      gate.fingerprint_valid = true;
      return { ok: true };
    }
    case "record_provider_consent": {
      const gate = gates.find(g => g.host === a.target.host)!;
      gate.consent_valid = a.accepted;
      gate.can_run_manually = a.accepted;
      gate.eligible_default_enter = a.accepted && gate.fingerprint_valid && !a.target.host;
      return gate;
    }
    case "preview_external_payload":
      bridge.data = a;
      return { png_width: 640, png_height: 360, prompt: a.externalText };
    case "preview_external_png": return Uint8Array.from(a.pngBytes).buffer;
    case "start_background_analysis":
      bridge.data = a;
      cancelled = false;
      lastProgress = { session_id: meta.session_id, generation: ++generation, host: a.request.host,
        backend: a.request.backend, stage: "running", elapsed_ms: 2200, timeout_ms: 30000, error: null };
      await bridge.replayProgress();
      return new Promise(resolve => { finish = resolve; });
    case "cancel_analysis": cancelled = true; bridge.finish(false, "PROVIDER_CANCELLED"); return true;
    case "copy_analysis_result": return "COMPLETE";
    case "set_launch_on_startup": settings.launch_on_startup = a.enabled; return { ...settings };
    case "update_global_shortcut": settings.global_shortcut = a.newShortcut; return { ...settings };
    case "check_for_updates": return { current_version: "1.0.0", latest_version: "1.1.0" };
    default: throw new Error("Unexpected command " + cmd);
  }
}, { shouldMockEvents: true });

void import("../src/main");
