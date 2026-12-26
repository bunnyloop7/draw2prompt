import {
  computeExportDimensions, createCanvasSession, exportSessionGeometry, formatMode0Output,
  renderExportCanvas, TEMP_PNG_PATH_PLACEHOLDER, maskSensitiveText, type CanvasSessionState,
  type CropPx, type CaptureRegionMode, type EdgeSnapSource, type PointPx, type RawPoint
} from "@draw2prompt/core";
import type { SettingsV1Dto, CaptureFrameMetaDto, BackendGateStatus, DefaultEnterBackend } from "../tauriApi";

export type Preferences = Pick<SettingsV1Dto, "last_capture_mode" | "output_language" | "active_profile" |
  "active_host" | "internal_shortcuts" | "execution_policy" | "render_memo_labels_on_image" |
  "edge_snap_strength_pct" | "skill_installed_by_host" | "wsl_path_conversion" | "export_resolution_preset" |
  "coordinate_style">;
export type Backend = Exclude<DefaultEnterBackend, "mode0">;
export interface Frame {
  meta: CaptureFrameMetaDto;
  source: HTMLCanvasElement;
  session: CanvasSessionState;
  selecting: boolean;
}
export type ChangePrefs = (patch: Partial<Preferences>) => void;
export const hosts = {
  codex: "Codex", claude_code: "Claude Code", antigravity: "Antigravity",
  opencode: "OpenCode", kiro: "Kiro", generic: "Generic"
};

export function gateFor(s: SettingsV1Dto, gates: BackendGateStatus[], backend: Backend) {
  return gates.find(g => g.backend === backend && g.host === (backend === "mode2" ? s.mode2.active_cli : null));
}

export function gateLock(g: BackendGateStatus | undefined, primary: boolean) {
  if (!g || (g.adapter_support !== "supported" && g.adapter_support !== "experimental")) return "disabled";
  if (primary && g.backend === "mode1" && g.adapter_support !== "supported") return "needSupported";
  const verified = g.connection_status === "verified" && g.fingerprint_valid;
  if (!verified && g.connection_status !== "binary_found") return "needDiagnosis";
  if (primary && g.backend === "mode1" && !verified) return "needDoctor";
  if (!g.consent_valid) return "needConsent";
  if (!g.can_run_manually || (primary && !g.eligible_default_enter)) return "disabled";
  return null;
}

export function permitted(g: BackendGateStatus | undefined, primary: boolean) {
  return gateLock(g, primary) === null;
}

export function activeBackend(s: SettingsV1Dto, gates: BackendGateStatus[]) {
  const b = s.default_enter_backend;
  return b !== "mode0" && permitted(gateFor(s, gates, b), true) ? b : "mode0";
}

export function targetId(s: SettingsV1Dto, backend: Backend) {
  const cfg = backend === "mode1" ? [s.mode1.provider_kind, s.mode1.endpoint_url, s.mode1.is_local_server]
    : [s.mode2.active_cli, s.mode2.cli_states[s.mode2.active_cli]?.detected_binary_path,
      s.mode2.cli_states[s.mode2.active_cli]?.detected_cli_version];
  return JSON.stringify([backend, ...cfg, s[backend].model_id, s.active_profile, s.output_language]);
}

export function makeFrame(meta: Frame["meta"], source: HTMLCanvasElement, mode: CaptureRegionMode): Frame {
  const { source: kind, width_px, height_px, scale_factor } = meta;
  return { meta, source, selecting: mode !== "fullscreen", session: createCanvasSession(meta.capture_id, {
    source: kind, width_px, height_px, scale_factor, crop_px: [0, 0, width_px, height_px]
  }) };
}

export function crop(frame: Frame, rect: CropPx): Frame {
  const { captureId, frame: info } = frame.session;
  return { ...frame, selecting: false, session: createCanvasSession(captureId, { ...info, crop_px: rect }) };
}

let lastRegion: { width: number; height: number; rect: CropPx } | undefined;

export function rememberRegion(f: Frame, rect: CropPx) {
  if (f.meta.source === "screen") lastRegion = { width: f.meta.width_px, height: f.meta.height_px, rect };
}

export function recallRegion(f: Frame): CropPx | null {
  return f.meta.source === "screen" && lastRegion?.width === f.meta.width_px && lastRegion.height === f.meta.height_px
    ? lastRegion.rect : null;
}

export function rectBetween(a: RawPoint, b: RawPoint): CropPx {
  const x = Math.floor(Math.min(a.x, b.x)), y = Math.floor(Math.min(a.y, b.y));
  return [x, y, Math.ceil(Math.max(a.x, b.x)) - x, Math.ceil(Math.max(a.y, b.y)) - y];
}

export function windowAt(m: Frame["meta"], p: RawPoint): CropPx | null {
  const win = m.windows.find(w => p.x >= w.x && p.y >= w.y && p.x < w.x + w.width && p.y < w.y + w.height);
  if (!win) return null;
  const x = Math.max(0, win.x), y = Math.max(0, win.y);
  return [x, y, Math.min(m.width_px, win.x + win.width) - x, Math.min(m.height_px, win.y + win.height) - y];
}

export function snapSource(frame: Frame, strengthPct: number): EdgeSnapSource {
  const [x, y, width, height] = frame.session.frame.crop_px;
  // addStrokeShape reads the pixels only if the stroke is actually a closed lasso.
  return { width, height, strengthPct, get rgba() {
    return frame.source.getContext("2d")!.getImageData(x, y, width, height).data;
  } };
}

export function hitTest(s: CanvasSessionState, [x, y]: PointPx, margin: number, exclude?: string) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.lineWidth = margin * 2;
  ctx.lineCap = "round";
  for (const shape of [...s.shapes].reverse()) {
    if (shape.id === exclude) continue;
    const points = shape.displayPointsPx;
    if (!points.length) continue;
    if (shape.kind === "point") {
      const [px, py] = points[0]!;
      if (Math.hypot(x - px, y - py) <= Math.max(margin * 1.8, 14)) return shape.id;
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(...points[0]!);
    for (const p of points.slice(1)) ctx.lineTo(...p);
    const closed = shape.kind !== "arrow" && shape.kind !== "line";
    if (closed) ctx.closePath();
    if ((closed && ctx.isPointInPath(x, y)) || ctx.isPointInStroke(x, y)) return shape.id;
  }
  return null;
}

export function formatted(session: CanvasSessionState, prefs: Preferences, purpose: "preview" | "local" | "external") {
  const host = prefs.active_host;
  const text = formatMode0Output(exportSessionGeometry(session, prefs.export_resolution_preset), {
    profile: prefs.active_profile, host, language: prefs.output_language,
    executionPolicy: prefs.execution_policy, skillInstalled: !!prefs.skill_installed_by_host[host],
    coordinateStyle: prefs.coordinate_style,
    purpose: purpose === "external" ? "external" : "clipboard",
    imagePath: purpose === "local" ? TEMP_PNG_PATH_PLACEHOLDER : null, wslPath: prefs.wsl_path_conversion
  });
  return purpose === "local" ? text : safeText(text);
}

export function safeText(text: string) {
  return maskSensitiveText(text).replaceAll(TEMP_PNG_PATH_PLACEHOLDER, "…");
}

export async function exportPng(frame: Frame, prefs: Preferences) {
  const s = frame.session;
  const exportPx = computeExportDimensions(s.frame.crop_px, s.frame.scale_factor, prefs.export_resolution_preset);
  const off = renderExportCanvas(frame.source, s.frame.crop_px, exportPx, s.shapes, s.redactions, {
    renderMemoLabels: prefs.render_memo_labels_on_image
  });
  if (off instanceof HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) => off.toBlob(
      blob => blob ? resolve(blob) : reject({ code: "IMAGE_INVALID_OR_TOO_LARGE" }), "image/png"));
  }
  return off.convertToBlob({ type: "image/png" });
}

export async function payload(frame: Frame, prefs: Preferences) {
  const blob = await exportPng(frame, prefs);
  return {
    mode0Text: formatted(frame.session, prefs, "local"),
    externalText: formatted(frame.session, prefs, "external"),
    geometryJson: JSON.stringify(exportSessionGeometry(frame.session, prefs.export_resolution_preset)),
    pngBytes: new Uint8Array(await blob.arrayBuffer())
  };
}
