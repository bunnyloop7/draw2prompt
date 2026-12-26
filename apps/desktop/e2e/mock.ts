// Vite test entry. No mock code or test switch in the packaged app.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { TAURI_EVENTS as events, type BackendGateStatus, type Mode1ConfigInput,
  type Mode1ProviderPreset, type ModelListEntry, type ModelListResult } from "../src/tauriApi";

const params = new URLSearchParams(location.search);
const catalogWarning = "OpenCode model catalog unavailable (fixture): image support of 'minimax-m4' is unconfirmed; the request falls back to chat completions";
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
  render_memo_labels_on_image: true, wsl_path_conversion: false, export_resolution_preset: "original",
  coordinate_style: "percent", agent_handoff_enabled: false,
  edge_snap_strength_pct: 50, launch_on_startup: false,
  default_enter_backend: params.get("backend") ?? "mode0",
  mode1: { provider_kind: "openai_compatible" as const, endpoint_url: "http://127.0.0.1:11434/v1/chat/completions",
    model_id: "vision", is_local_server: true, timeout_ms: 30000, verification: {} },
  mode2: { active_cli: "claude_code", model_id: "demo", timeout_ms: 45000, cli_states: {} }
};
const mcpApp = "'/Applications/Demo Tools/draw2prompt.app/Contents/MacOS/draw2prompt'";
const mcpCommands = [
  { host: "codex", command: `codex mcp add draw2prompt -- ${mcpApp} --mcp-stdio` },
  { host: "claude_code", command: `claude mcp add --scope user draw2prompt -- ${mcpApp} --mcp-stdio` },
  { host: "antigravity", command: `agy mcp add draw2prompt -- ${mcpApp} --mcp-stdio` },
  { host: "opencode", command: `opencode mcp add --global draw2prompt -- ${mcpApp} --mcp-stdio` },
  { host: "kiro", command: `kiro-cli mcp add --name draw2prompt --scope global --command ${mcpApp} --args=--mcp-stdio` }
];
const presets: Mode1ProviderPreset[] = [
  { id: "ollama", label: "Ollama (local)", provider_kind: "openai_compatible", is_local_server: true, requires_api_key: false,
    endpoint_url: "http://127.0.0.1:11434/v1/chat/completions", model_prefix: "" },
  { id: "openai", label: "OpenAI", provider_kind: "openai_compatible", is_local_server: false, requires_api_key: true,
    endpoint_url: "https://api.openai.com/v1/chat/completions", model_prefix: "" },
  { id: "gemini", label: "Google Gemini", provider_kind: "gemini", is_local_server: false, requires_api_key: true,
    endpoint_url: "https://generativelanguage.googleapis.com/v1beta", model_prefix: "" },
  { id: "anthropic", label: "Anthropic", provider_kind: "anthropic", is_local_server: false, requires_api_key: true,
    endpoint_url: "https://api.anthropic.com/v1/messages", model_prefix: "" },
  { id: "opencode", label: "OpenCode Zen", provider_kind: "opencode", is_local_server: false, requires_api_key: true,
    endpoint_url: "https://opencode.ai/zen/v1/chat/completions", model_prefix: "opencode/" },
  { id: "opencode_go", label: "OpenCode Go", provider_kind: "opencode_go", is_local_server: false, requires_api_key: true,
    endpoint_url: "https://opencode.ai/zen/go/v1/chat/completions", model_prefix: "opencode-go/" }
];

const gates: BackendGateStatus[] = ([null, "codex", "claude_code", "antigravity", "opencode"] as const).map(host => {
  const verified = params.has("verified") && (!host || host === "claude_code");
  return {
    backend: host ? "mode2" : "mode1", host, adapter_support: host ? "experimental" : "supported",
    connection_status: verified ? "verified" : "unchecked", fingerprint_valid: verified,
    consent_valid: verified, can_run_manually: verified, eligible_default_enter: verified, reasons: []
  };
});

function gate(host: string | null = null) {
  const g = gates.find(item => item.host === host);
  if (!g) throw { code: "CLI_UNSUPPORTED" };
  return g;
}
function evaluate(g: BackendGateStatus) {
  const verified = g.connection_status === "verified" && g.fingerprint_valid;
  g.can_run_manually = g.adapter_support !== "unsupported" && g.consent_valid &&
    (verified || g.connection_status === "binary_found");
  g.eligible_default_enter = g.can_run_manually && (!!g.host || (verified && g.adapter_support === "supported"));
}
function reset(g: BackendGateStatus) {
  g.connection_status = "unchecked";
  g.consent_valid = g.fingerprint_valid = false;
  evaluate(g);
  if (settings.default_enter_backend === g.backend && (!g.host || settings.mode2.active_cli === g.host)) {
    settings.default_enter_backend = "mode0";
  }
}
function account(config: Pick<Mode1ConfigInput, "provider_kind" | "endpoint_url">) {
  return config.provider_kind + ":" + config.endpoint_url;
}
const keys = new Set<string>(); // Presence only. Never retain the value in bridge data or settings.
let approval: { host: string | null; nonce: string } | undefined;
const catalogs: ModelListEntry[] = [
  { id: "opencode/vision", name: "Zen Vision", tier: "zen", supports_image: true },
  { id: "opencode/text-free", name: "Zen Text", tier: "zen_free", supports_image: false },
  { id: "opencode-go/vision", name: "Go Vision", tier: "go", supports_image: true },
  { id: "opencode-go/demo-free", name: "Go Demo", tier: "go_free", supports_image: null }
];
function listModels(id: string, source: ModelListResult["source"]): ModelListResult {
  const models = id === "opencode-cli" ? catalogs : id === "opencode" || id === "opencode_go"
    ? catalogs.filter(m => m.id.startsWith(id === "opencode" ? "opencode/" : "opencode-go/"))
    : [{ id: source === "fallback" ? "sonnet" : id + "-demo", name: "Demo", tier: id === "ollama" ? "local" : null,
        supports_image: null }];
  return { models, source, notes: [] };
}
const calls: string[] = [];
const textDecoder = new TextDecoder();
function unpackEnvelope(raw: unknown) {
  const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
  if (!bytes || bytes.byteLength < 4) throw { code: "INTERNAL_STATE_ERROR" };
  const len = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  const meta = JSON.parse(textDecoder.decode(bytes.subarray(4, 4 + len)));
  return { meta, pngBytes: bytes.slice(4 + len) };
}
let previewCache: { token: string; png: Uint8Array } | null = null;
let recent: string | null = null;
let recentCopied = false;
let handoff: string | null = null;
let last: Record<string, unknown> | null = null;
let finish: (value: object) => void;
let cancelled = false;
let generation = meta.generation;
let lastProgress: object;
type BundleItem = { item_id: string; capture_id: string; width_px: number; height_px: number; shape_count: number;
  png_size: number; geometry_json: string; thumbnail_data_url: string | null };
let bundle: { bundle_id: string; items: BundleItem[]; total_bytes: number; expires_in_seconds: number } | null = null;
let bundleSeq = 0;
function bundleView() {
  if (!bundle?.items.length) return bundle = null;
  bundle.total_bytes = bundle.items.reduce((sum, item) => sum + item.png_size, 0);
  return structuredClone(bundle);
}
function bundleIndex(id: string) {
  const at = bundle?.items.findIndex(item => item.item_id === id) ?? -1;
  if (at < 0) throw { code: "BUNDLE_UNAVAILABLE" };
  return at;
}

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
  recapture: (id: string) => { meta.capture_id = id; meta.frame_token = "frame_" + id; },
  fillBundle: (count: number) => {
    bundle ??= { bundle_id: "bnd_" + ++bundleSeq, items: [], total_bytes: 0, expires_in_seconds: 1800 };
    for (let i = 0; i < count; i++) bundle.items.push({ item_id: "bni_" + ++bundleSeq, capture_id: "cap_fill_" + bundleSeq,
      width_px: 10, height_px: 10, shape_count: 0, png_size: 100, thumbnail_data_url: null, geometry_json: JSON.stringify({ schema_version: 1,
        frame: { source: "screen", width_px: 10, height_px: 10, crop_px: [0, 0, 10, 10], scale_factor: 1 },
        shapes: [], redactions: [], global_memo: "" }) });
  },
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
    case "get_settings": return structuredClone(settings);
    case "get_backend_gate_status": return structuredClone(gates);
    case "save_settings": {
      const b = a.next.default_enter_backend;
      if (b !== "mode0" && !gate(b === "mode2" ? settings.mode2.active_cli : null).eligible_default_enter) {
        throw { code: "APPROVAL_REQUIRED" };
      }
      return structuredClone(Object.assign(settings, a.next, { mode1: settings.mode1, mode2: settings.mode2 }));
    }
    case "get_session_state": return { session_id: meta.session_id };
    case "get_startup_report": return {};
    case "get_last_result_summary": return last;
    case "get_recent_session_summary": return recent ? { ...meta, age_seconds: 0 } : null;
    case "start_monitor_capture": return { ...meta };
    case "open_clipboard_image_session": return { ...meta, source: "clipboard" };
    case "open_still_image_bytes": return { ...meta, source: "file" };
    case "open_still_image_path": bridge.data = { droppedPath: a.path }; return { ...meta, source: "file" };
    case "copy_plain_text": bridge.data = { copiedText: a.text }; return;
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
    case "cancel_current_session": recent = a.editorStateJson; recentCopied = false; if (overlay) await bridge.clear(); return;
    case "reopen_recent_session": {
      if (recentCopied) {
        const old = meta.capture_id;
        meta.capture_id += "_edit";
        recent = recent!.replaceAll(`"captureId":"${old}"`, `"captureId":"${meta.capture_id}"`);
      }
      const payload = { meta: { ...meta }, editor_state_json: recent, opened_in: "main" };
      recent = null;
      await emit(events.sessionReopen, payload);
      return payload;
    }
    case "commit_mode0_copy": {
      const { meta: m, pngBytes } = unpackEnvelope(args);
      bridge.data = { ...m, copyMode: m.copy_mode, pngBytes };
      last = { age_seconds: 0, mode0_text: "local", capture_id: m.capture_id };
      recent = m.editor_state_json;
      recentCopied = true;
      if (overlay) await bridge.clear();
      return { clipboard_written: true, clipboard_conflict: false,
        handoff_error: params.has("handoffError") ? { code: "HANDOFF_STORAGE_FAILED", detail: "sensitive detail and stacktrace" } : null };
    }
    case "recopy_last_result": bridge.data = a; return;
    case "add_to_bundle": {
      const { meta: m, pngBytes } = unpackEnvelope(args);
      if (settings.active_profile !== "local_cli_agent") throw { code: "BUNDLE_UNAVAILABLE" };
      if (m.capture_id !== meta.capture_id) throw { code: "SESSION_EXPIRED" };
      const doc = JSON.parse(m.geometry_json);
      const [width_px, height_px] = doc.frame.export_px ?? doc.frame.crop_px.slice(2);
      const item = { item_id: "bni_" + ++bundleSeq, capture_id: m.capture_id, width_px, height_px,
        shape_count: doc.shapes.length, png_size: pngBytes.byteLength, geometry_json: m.geometry_json,
        thumbnail_data_url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" };
      bundle ??= { bundle_id: "bnd_" + ++bundleSeq, items: [], total_bytes: 0, expires_in_seconds: 1800 };
      const same = bundle.items.findIndex(i => i.capture_id === m.capture_id);
      if (same < 0 && bundle.items.length >= 8) throw { code: "BUNDLE_LIMIT_EXCEEDED", detail: "the bundle already holds 8 images" };
      if (same < 0) bundle.items.push(item);
      else bundle.items[same] = item;
      bridge.data = { bundleAdd: m, pngBytes };
      return bundleView();
    }
    case "get_bundle": return bundleView();
    case "move_bundle_item": {
      const [item] = bundle!.items.splice(bundleIndex(a.itemId), 1);
      bundle!.items.splice(Math.min(a.toIndex, bundle!.items.length), 0, item!);
      return bundleView();
    }
    case "remove_bundle_item": bundle!.items.splice(bundleIndex(a.itemId), 1); return bundleView();
    case "clear_bundle": bundle = null; return;
    case "commit_bundle_copy": {
      const current = bundleView();
      if (!current || current.bundle_id !== a.bundleId || current.items.map(i => i.item_id).join() !== a.itemIds.join()) {
        throw { code: "BUNDLE_UNAVAILABLE" };
      }
      bridge.data = { bundleCopy: { bundleId: a.bundleId, itemIds: a.itemIds, bundleText: a.bundleText,
        captureIds: current.items.map(i => i.capture_id) } };
      bundle = null;
      return { temp_png_path: null, clipboard_written: true, clipboard_conflict: false, handoff_error: null };
    }
    case "get_mode1_provider_presets": return structuredClone(presets);
    case "has_mode1_api_key":
    case "save_mode1_api_key":
    case "clear_mode1_api_key":
    case "has_mode2_api_key":
    case "save_mode2_api_key":
    case "clear_mode2_api_key": {
      const host = cmd.includes("mode2") ? a.host : null;
      const g = gate(host);
      const preset = a.presetId ? presets.find(p => p.id === a.presetId) : settings.mode1;
      if (!preset) throw { code: "PROVIDER_FAILED" };
      const id = host || account(preset);
      if (cmd.startsWith("has")) return keys.has(id);
      if (cmd.startsWith("save")) {
        if (!a.apiKey.trim()) throw { code: "MISSING_CREDENTIAL" };
        keys.add(id);
      } else keys.delete(id);
      if (host || id === account(settings.mode1)) reset(g);
      return;
    }
    case "list_mode1_models": {
      const config = a.config ?? settings.mode1;
      const preset = presets.find(p => account(p) === account(config) && p.is_local_server === config.is_local_server);
      if (!preset) throw { code: "PROVIDER_FAILED" };
      if (!preset.model_prefix && preset.requires_api_key && !keys.has(account(config))) throw { code: "MISSING_CREDENTIAL" };
      return listModels(preset.id, "api");
    }
    case "list_mode2_models": {
      gate(a.host);
      if (params.has("empty")) return { models: [], notes: [], source: "fallback" };
      if (keys.has(a.host) && ["claude_code", "codex"].includes(a.host)) return listModels(a.host, "api");
      return listModels(a.host === "opencode" ? "opencode-cli" : a.host, a.host === "claude_code" ? "fallback" : "cli");
    }
    case "update_mode1_config":
      if (!a.config.model_id) throw { code: "PROVIDER_FAILED" };
      if (account(a.config) !== account(settings.mode1) || a.config.model_id !== settings.mode1.model_id
        || a.config.is_local_server !== settings.mode1.is_local_server) reset(gate());
      Object.assign(settings.mode1, a.config);
      return structuredClone(settings);
    case "update_mode2_config": {
      gate(a.config.active_cli);
      // Like Rust: a CLI switch drops the previous CLI's model; opencode needs provider/model.
      const trimmed = a.config.model_id.trim();
      const model = a.config.active_cli !== settings.mode2.active_cli && trimmed === settings.mode2.model_id.trim() ? "" : trimmed;
      const base = model.replace(/#[A-Za-z0-9_-]+$/, "");
      if (a.config.active_cli === "opencode" && model && (model.length > 128 || !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(base)
        || !base.includes("/") || base.split("/").some((p: string) => !p)))
        throw { code: "CLI_UNSUPPORTED" };
      a.config = { ...a.config, model_id: model };
      if (settings.mode2.model_id !== a.config.model_id) {
        for (const g of gates.filter(item => item.host)) {
          g.consent_valid = g.fingerprint_valid = false;
          evaluate(g);
        }
      }
      if (settings.default_enter_backend === "mode2" && (settings.mode2.active_cli !== a.config.active_cli ||
        settings.mode2.model_id !== a.config.model_id)) settings.default_enter_backend = "mode0";
      Object.assign(settings.mode2, a.config);
      return structuredClone(settings);
    }
    case "diagnose_mode1_fast":
    case "diagnose_cli_fast": {
      const g = gate(a?.host);
      if (g.host && params.has("missingFlags")) {
        g.connection_status = "failed";
        g.fingerprint_valid = false;
        evaluate(g);
        return { ...g, binary_path: "fixture", notes: ["missing isolation flag"] };
      }
      if (!g.host && !settings.mode1.is_local_server && !keys.has(account(settings.mode1))) {
        g.connection_status = "failed";
      } else if (!g.fingerprint_valid) g.connection_status = "binary_found";
      evaluate(g);
      const notes = g.connection_status === "failed" ? ["API key missing"] : [];
      if (!g.host && params.has("catalogDown") && settings.mode1.provider_kind.startsWith("opencode")) notes.push(catalogWarning);
      return { ...g, notes, error_code: g.connection_status === "failed" ? "MISSING_CREDENTIAL" : null };
    }
    case "request_doctor_approval":
      approval = { host: a.target.host, nonce: "single-use-" + calls.length };
      return { target: a.target, target_identity: a.target.host || settings.mode1.endpoint_url,
        nonce: approval.nonce, expires_in_sec: 120, may_consume_quota: true,
        model_id: a.target.host ? settings.mode2.model_id : settings.mode1.model_id };
    case "run_doctor_live": {
      const g = gate(a.target.host);
      if (!approval || a.nonce !== approval.nonce || approval.host !== g.host) throw { code: "APPROVAL_REQUIRED" };
      approval = undefined;
      if (params.has("doctorMismatch")) {
        g.connection_status = "failed";
        g.fingerprint_valid = false;
        evaluate(g);
        return { ok: false, target: a.target, connection_status: "failed",
          evidence: ["image reading not confirmed: the answer does not name the red square of the synthetic image",
            "answer: I cannot see any image"],
          error: { code: "PROVIDER_FAILED", detail: "the answer does not name the red square; image delivery not verified" } };
      }
      g.connection_status = "verified";
      g.fingerprint_valid = true;
      evaluate(g);
      return { ok: true, target: a.target, connection_status: "verified", error: null,
        evidence: ["synthetic red square delivered and named in the answer", "answer: Red"] };
    }
    case "record_provider_consent": {
      const g = gate(a.target.host);
      g.consent_valid = a.accepted;
      if (!a.accepted && settings.default_enter_backend === g.backend && (!g.host || settings.mode2.active_cli === g.host)) {
        settings.default_enter_backend = "mode0";
      }
      evaluate(g);
      return g;
    }
    case "preview_external_payload": {
      const { meta: m, pngBytes } = unpackEnvelope(args);
      const token = "preview-" + calls.length;
      previewCache = { token, png: pngBytes };
      bridge.data = { ...m, pngBytes, previewToken: token };
      return { png_width: 640, png_height: 360, prompt: m.external_text ?? m.mode0_text, preview_token: token,
        warnings: m.backend === "mode1" && params.has("catalogDown") && settings.mode1.provider_kind.startsWith("opencode")
          ? [catalogWarning] : [] };
    }
    case "preview_external_png": {
      if (!previewCache || previewCache.token !== a.previewToken) throw { code: "SESSION_EXPIRED" };
      return previewCache.png.buffer.slice(previewCache.png.byteOffset, previewCache.png.byteOffset + previewCache.png.byteLength);
    }
    case "start_background_analysis": {
      const { meta: m, pngBytes } = unpackEnvelope(args);
      const req = m.request;
      const defaultEnter = !!m.default_enter;
      const g = gate(req.host);
      if (req.backend !== g.backend || !g.can_run_manually || (defaultEnter &&
        (!g.eligible_default_enter || settings.default_enter_backend !== g.backend ||
        (g.host && settings.mode2.active_cli !== g.host)))) throw { code: "APPROVAL_REQUIRED" };
      bridge.data = { request: { ...req, png_bytes: pngBytes }, defaultEnter, pngBytes };
      cancelled = false;
      lastProgress = { session_id: meta.session_id, generation: ++generation, host: req.host,
        backend: req.backend, stage: "running", elapsed_ms: 2200, timeout_ms: 30000, error: null };
      await bridge.replayProgress();
      return new Promise(resolve => { finish = resolve; });
    }
    case "cancel_analysis": cancelled = true; bridge.finish(false, "PROVIDER_CANCELLED"); return true;
    case "copy_analysis_result": return "COMPLETE";
    case "set_launch_on_startup": settings.launch_on_startup = a.enabled; return { ...settings };
    case "set_agent_handoff_enabled": settings.agent_handoff_enabled = a.enabled; return { ...settings };
    case "get_mcp_registration_commands": return mcpCommands;
    case "copy_mcp_registration_command": {
      const entry = mcpCommands.find(c => c.host === a.host);
      if (!entry) throw { code: "INTERNAL_STATE_ERROR" };
      bridge.data = { copiedCommand: entry.command };
      return;
    }
    case "update_global_shortcut": settings.global_shortcut = a.newShortcut; return { ...settings };
    case "check_for_updates": return { current_version: "1.0.0", latest_version: "1.1.0", update_available: true,
      release_url: "https://github.com/bunnyloop7/draw2prompt/releases/tag/v1.1.0" };
    default: throw new Error("Unexpected command " + cmd);
  }
}, { shouldMockEvents: true });

void import("../src/main");
