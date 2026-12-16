import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  addRedactionBox,
  addStrokeShape,
  createCanvasSession,
  cycleShapeKind,
  DEFAULT_LANGUAGE,
  deleteSelectedItem,
  exportSessionGeometry,
  formatMode0Output,
  getUiMessages,
  isImeComposing,
  LANGUAGE_OPTIONS,
  normalizeLanguage,
  redoSession,
  renderAnnotations,
  resolveShortcutCommand,
  SEMANTIC_COLORS,
  setGlobalMemo,
  setManualShapeLinks,
  setShapeKind,
  snapLassoToEdges,
  undoSession,
  updateShapeMemo,
  type CanvasSessionState,
  type CropPx,
  type OutputLanguage,
  type RawPoint,
  type SemanticRole,
  type ShapeKind
} from "@draw2prompt/core";
import {
  tauriApi,
  type CaptureFrameMetaDto,
  type FastDiagnoseReportDto,
  type LastResultSummaryDto,
  type SettingsV1Dto,
  type WindowRectDto
} from "./tauriApi";

type ViewTab = "canvas" | "settings";
const STORAGE_LANG_KEY = "draw2prompt.language";

function readInitialLanguage(): OutputLanguage {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("lang");
    if (fromQuery) return normalizeLanguage(fromQuery);
    const saved = localStorage.getItem(STORAGE_LANG_KEY);
    if (saved) return normalizeLanguage(saved);
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_LANGUAGE;
}

export function App(): React.ReactElement {
  const [tab, setTab] = useState<ViewTab>("canvas");
  const [settings, setSettings] = useState<SettingsV1Dto | null>(null);
  const [uiLang, setUiLang] = useState<OutputLanguage>(() => readInitialLanguage());
  const [frameMeta, setFrameMeta] = useState<CaptureFrameMetaDto | null>(null);
  const [selectingRegion, setSelectingRegion] = useState(false);
  const [hoveredWindow, setHoveredWindow] = useState<WindowRectDto | null>(null);
  const [lastResult, setLastResult] = useState<LastResultSummaryDto | null>(null);
  const [customStatusMsg, setCustomStatusMsg] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [shortcutInput, setShortcutInput] = useState("");
  const [diagnoseReport, setDiagnoseReport] = useState<FastDiagnoseReportDto | null>(null);

  const lang: OutputLanguage = normalizeLanguage(settings?.output_language ?? uiLang);
  const ui = getUiMessages(lang);
  const statusMsg = customStatusMsg ?? ui.statusMode0Offline;

  const [session, setSession] = useState<CanvasSessionState>(() =>
    createCanvasSession("cap_init", {
      source: "file",
      width_px: 1280,
      height_px: 720,
      crop_px: [0, 0, 1280, 720],
      scale_factor: null
    })
  );

  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement>(document.createElement("canvas"));
  const liveStrokeRef = useRef<RawPoint[]>([]);
  const dragStartRef = useRef<[number, number] | null>(null);
  const dragCurrRef = useRef<[number, number] | null>(null);
  const [renderTick, setRenderTick] = useState(0);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    void (async () => {
      try {
        const s = await tauriApi.getSettings();
        setSettings(s);
        setUiLang(normalizeLanguage(s.output_language));
        setShortcutInput(s.global_shortcut);
        const last = await tauriApi.getLastResultSummary();
        setLastResult(last);
      } catch {
        setCustomStatusMsg(getUiMessages(readInitialLanguage()).statusBrowserPreview);
      }
    })();

    let unlisten: (() => void) | null = null;
    void listen("draw2prompt://trigger-capture", () => {
      void handleStartCapture();
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  async function handleChangeLanguage(nextLang: OutputLanguage): Promise<void> {
    setUiLang(nextLang);
    setCustomStatusMsg(null);
    try {
      localStorage.setItem(STORAGE_LANG_KEY, nextLang);
    } catch {
      // Ignore storage access errors
    }
    if (settings) {
      const saved = await tauriApi.saveSettings({
        ...settings,
        output_language: nextLang
      });
      setSettings(saved);
    }
  }

  async function loadFrameIntoSource(meta: CaptureFrameMetaDto): Promise<void> {
    const rawBuf = await tauriApi.getFrameRgbaBinary(meta.frame_token);
    const clamped = new Uint8ClampedArray(rawBuf);
    const imgData = new ImageData(clamped, meta.width_px, meta.height_px);
    const bmp = await createImageBitmap(imgData);
    const src = sourceCanvasRef.current;
    src.width = meta.width_px;
    src.height = meta.height_px;
    src.getContext("2d")!.drawImage(bmp, 0, 0);
    bmp.close();

    setFrameMeta(meta);
    const mode = settings?.last_capture_mode ?? "region";
    setSelectingRegion(meta.source === "screen" && mode !== "fullscreen");
    setSession(
      createCanvasSession(meta.capture_id, {
        source: meta.source,
        width_px: meta.width_px,
        height_px: meta.height_px,
        crop_px: [0, 0, meta.width_px, meta.height_px],
        scale_factor: meta.scale_factor
      })
    );
    setTab("canvas");
    setRenderTick((t) => t + 1);
  }

  async function handleStartCapture(): Promise<void> {
    try {
      const meta = await tauriApi.startMonitorCapture();
      await loadFrameIntoSource(meta);
      setCustomStatusMsg(ui.statusCaptureDone(meta.width_px, meta.height_px, meta.windows.length));
    } catch (err) {
      setCustomStatusMsg(ui.statusCaptureError(String(err)));
    }
  }

  async function handleOpenClipboard(): Promise<void> {
    try {
      const meta = await tauriApi.openClipboardImage();
      await loadFrameIntoSource(meta);
      setCustomStatusMsg(ui.statusClipboardLoaded(meta.width_px, meta.height_px));
    } catch (err) {
      setCustomStatusMsg(ui.statusClipboardError(String(err)));
    }
  }

  async function handleOpenStillImageFile(file: File): Promise<void> {
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      const meta = await tauriApi.openStillImageBytes(bytes);
      await loadFrameIntoSource(meta);
      setCustomStatusMsg(ui.statusFileLoaded(meta.width_px, meta.height_px));
    } catch (err) {
      setCustomStatusMsg(ui.statusFileError(String(err)));
    }
  }

  function applyCrop(crop: CropPx): void {
    setSelectingRegion(false);
    setHoveredWindow(null);
    dragStartRef.current = null;
    dragCurrRef.current = null;
    setSession((prev) =>
      createCanvasSession(prev.captureId, {
        ...prev.frame,
        crop_px: crop
      })
    );
  }

  function applyEdgeSnapToSelected(): void {
    const selected = session.shapes.find((s) => s.id === session.selectedShapeId);
    if (!selected || selected.kind !== "lasso") return;
    const [cx, cy, cw, ch] = session.frame.crop_px;
    const srcCtx = sourceCanvasRef.current.getContext("2d");
    if (!srcCtx || cw < 3 || ch < 3) return;
    const imgData = srcCtx.getImageData(cx, cy, cw, ch);
    const snapped = snapLassoToEdges(selected.rawPoints, imgData.data, cw, ch, {
      strengthPct: settings?.edge_snap_strength_pct ?? 50
    });
    setSession((prev) => ({
      ...prev,
      shapes: prev.shapes.map((s) =>
        s.id === selected.id ? { ...s, displayPointsPx: snapped } : s
      )
    }));
  }

  // Render canvas whenever state updates
  useEffect(() => {
    const canvas = stageCanvasRef.current;
    const src = sourceCanvasRef.current;
    if (!canvas || src.width === 0 || src.height === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const [cx, cy, cw, ch] = session.frame.crop_px;
    if (selectingRegion) {
      canvas.width = src.width;
      canvas.height = src.height;
      ctx.drawImage(src, 0, 0);
      ctx.fillStyle = "rgba(2, 6, 23, 0.45)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (settings?.last_capture_mode === "window" && hoveredWindow) {
        const w = hoveredWindow;
        ctx.drawImage(src, w.x, w.y, w.width, w.height, w.x, w.y, w.width, w.height);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 4;
        ctx.strokeRect(w.x, w.y, w.width, w.height);
      } else if (dragStartRef.current && dragCurrRef.current) {
        const rx = Math.min(dragStartRef.current[0], dragCurrRef.current[0]);
        const ry = Math.min(dragStartRef.current[1], dragCurrRef.current[1]);
        const rw = Math.abs(dragCurrRef.current[0] - dragStartRef.current[0]);
        const rh = Math.abs(dragCurrRef.current[1] - dragStartRef.current[1]);
        if (rw > 1 && rh > 1) {
          ctx.drawImage(src, rx, ry, rw, rh, rx, ry, rw, rh);
          ctx.strokeStyle = "#38bdf8";
          ctx.lineWidth = 3;
          ctx.strokeRect(rx, ry, rw, rh);
        }
      }
      return;
    }

    canvas.width = cw;
    canvas.height = ch;
    ctx.drawImage(src, cx, cy, cw, ch, 0, 0, cw, ch);
    renderAnnotations(ctx, cw, ch, session.shapes, session.redactions, {
      renderMemoLabels: settings?.render_memo_labels_on_image ?? true,
      selectedShapeId: session.selectedShapeId,
      selectedRedactionId: session.selectedRedactionId
    });

    const live = liveStrokeRef.current;
    if (live.length > 1) {
      ctx.save();
      ctx.strokeStyle = SEMANTIC_COLORS[session.activeSemantic];
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(live[0]!.x, live[0]!.y);
      for (let i = 1; i < live.length; i++) ctx.lineTo(live[i]!.x, live[i]!.y);
      ctx.stroke();
      ctx.restore();
    }
  }, [session, selectingRegion, hoveredWindow, settings, renderTick]);

  async function renderCleanPngBytes(): Promise<number[]> {
    const [cx, cy, cw, ch] = session.frame.crop_px;
    const off = new OffscreenCanvas(cw, ch);
    const octx = off.getContext("2d")!;
    octx.drawImage(sourceCanvasRef.current, cx, cy, cw, ch, 0, 0, cw, ch);
    renderAnnotations(octx, cw, ch, session.shapes, session.redactions, {
      renderMemoLabels: settings?.render_memo_labels_on_image ?? true
    });
    const blob = await off.convertToBlob({ type: "image/png" });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }

  function currentMode0Text(): string {
    const doc = exportSessionGeometry(session);
    const host = settings?.active_host ?? "codex";
    return formatMode0Output(doc, {
      profile: settings?.active_profile ?? "local_cli_agent",
      host,
      language: lang,
      skillInstalled: Boolean(settings?.skill_installed_by_host[host]),
      imagePath: "__TEMP_PNG_PATH__",
      wslPath: settings?.wsl_path_conversion ?? false
    });
  }

  async function commitCopy(secondary: boolean): Promise<void> {
    if (selectingRegion) {
      applyCrop([0, 0, sourceCanvasRef.current.width, sourceCanvasRef.current.height]);
      return;
    }
    const doc = exportSessionGeometry(session);
    const mode0Text = currentMode0Text();
    const pngBytes = await renderCleanPngBytes();

    const backend = secondary ? "mode0" : (settings?.default_enter_backend ?? "mode0");
    if (backend === "mode1") {
      const res = await tauriApi.runMode1BackgroundAnalysis({
        captureId: doc.capture_id,
        mode0Text,
        geometryJson: JSON.stringify(doc),
        pngBytes
      });
      setCustomStatusMsg(
        res.clipboard_conflict ? ui.statusClipboardConflict : ui.statusMode1Copied
      );
    } else if (backend === "mode2") {
      const res = await tauriApi.runMode2BackgroundAnalysis({
        captureId: doc.capture_id,
        mode0Text,
        geometryJson: JSON.stringify(doc),
        pngBytes
      });
      setCustomStatusMsg(
        res.clipboard_conflict ? ui.statusClipboardConflict : ui.statusMode2Copied
      );
    } else {
      const profile = settings?.active_profile ?? "local_cli_agent";
      const copyAsImage =
        (profile === "gui_web_vlm" && !secondary) ||
        (profile !== "gui_web_vlm" && secondary);
      await tauriApi.commitMode0Copy({
        captureId: doc.capture_id,
        mode0Text,
        geometryJson: JSON.stringify(doc),
        pngBytes,
        copyMode: copyAsImage ? "image" : "text",
        saveTempFile: profile === "local_cli_agent"
      });
      setCustomStatusMsg(copyAsImage ? ui.statusPngCopied : ui.statusMode0Copied);
    }

    const summary = await tauriApi.getLastResultSummary();
    setLastResult(summary);
  }

  // Global keyboard shortcuts (event.code + IME safe)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (tab !== "canvas") return;
      const cmd = resolveShortcutCommand(e, session.inputMode);
      if (!cmd) return;
      if (cmd === "confirm_copy_primary") {
        e.preventDefault();
        void commitCopy(false);
      } else if (cmd === "confirm_copy_secondary") {
        e.preventDefault();
        void commitCopy(true);
      } else if (cmd === "cycle_last_shape_kind") {
        e.preventDefault();
        setSession((s) => cycleShapeKind(s));
      } else if (cmd === "undo") {
        e.preventDefault();
        setSession((s) => undoSession(s));
      } else if (cmd === "redo") {
        e.preventDefault();
        setSession((s) => redoSession(s));
      } else if (cmd === "delete_selected") {
        e.preventDefault();
        setSession((s) => deleteSelectedItem(s));
      } else if (cmd === "toggle_redact_tool") {
        setSession((s) => ({
          ...s,
          activeTool: s.activeTool === "redact" ? "draw" : "redact"
        }));
      } else if (cmd === "cancel_overlay") {
        void tauriApi.cancelSession();
      } else {
        const semMap: Partial<Record<typeof cmd, SemanticRole>> = {
          set_semantic_default: "unspecified",
          set_semantic_1: "target",
          set_semantic_2: "subject_motion",
          set_semantic_3: "camera_motion",
          set_semantic_4: "composition"
        };
        const sem = semMap[cmd];
        if (sem) {
          setSession((s) => ({ ...s, activeSemantic: sem, activeTool: "draw" }));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab, session, settings, selectingRegion, lang]);

  function coordsFromPointer(e: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const canvas = stageCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) / rect.width) * canvas.width,
      ((e.clientY - rect.top) / rect.height) * canvas.height
    ];
  }

  async function updateCaptureMode(mode: SettingsV1Dto["last_capture_mode"]): Promise<void> {
    if (!settings) return;
    const next = { ...settings, last_capture_mode: mode };
    const saved = await tauriApi.saveSettings(next);
    setSettings(saved);
    if (mode === "fullscreen") {
      applyCrop([0, 0, sourceCanvasRef.current.width, sourceCanvasRef.current.height]);
    } else {
      setSelectingRegion(true);
    }
  }

  const doc = exportSessionGeometry(session);
  const mode0Preview = currentMode0Text();
  const selectedShape = session.shapes.find((s) => s.id === session.selectedShapeId);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="row">
          <strong>draw2prompt v1.0</strong>
          <span className="pill">{statusMsg}</span>
        </div>
        <div className="row">
          <button onClick={() => void handleStartCapture()}>{ui.screenCapture}</button>
          <button onClick={() => void handleOpenClipboard()}>{ui.openClipboard}</button>
          <label className="pill" style={{ cursor: "pointer" }}>
            {ui.openFile}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/bmp"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleOpenStillImageFile(f);
              }}
            />
          </label>
          <select
            value={settings?.last_capture_mode ?? "region"}
            title={ui.captureModeTitle}
            onChange={(e) =>
              void updateCaptureMode(e.target.value as SettingsV1Dto["last_capture_mode"])
            }
          >
            <option value="region">{ui.captureModeRegion}</option>
            <option value="window">{ui.captureModeWindow}</option>
            <option value="fullscreen">{ui.captureModeFullscreen}</option>
          </select>
          <select
            aria-label={ui.languageLabel}
            title={ui.languageLabel}
            value={lang}
            onChange={(e) => void handleChangeLanguage(normalizeLanguage(e.target.value))}
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.nativeLabel}
              </option>
            ))}
          </select>
          <button
            className={tab === "canvas" ? "active" : ""}
            onClick={() => setTab("canvas")}
          >
            {ui.editorTab}
          </button>
          <button
            className={tab === "settings" ? "active" : ""}
            onClick={() => setTab("settings")}
          >
            {ui.settingsTab}
          </button>
        </div>
      </header>

      {tab === "canvas" ? (
        <main className="workspace">
          <section className="canvas-col">
            <div className="subbar">
              {(
                [
                  "unspecified",
                  "target",
                  "subject_motion",
                  "camera_motion",
                  "composition"
                ] as const
              ).map((role) => (
                <button
                  key={role}
                  className={session.activeSemantic === role ? "active" : ""}
                  onClick={() =>
                    setSession((s) => ({ ...s, activeSemantic: role, activeTool: "draw" }))
                  }
                >
                  {ui.semanticButtons[role]}
                </button>
              ))}
              <button
                className={session.activeTool === "redact" ? "active" : ""}
                title={ui.redactTitle}
                onClick={() =>
                  setSession((s) => ({
                    ...s,
                    activeTool: s.activeTool === "redact" ? "draw" : "redact"
                  }))
                }
              >
                {ui.redactBtn}
              </button>
              <button onClick={() => setSession((s) => undoSession(s))}>{ui.undo}</button>
              <button onClick={() => setSession((s) => redoSession(s))}>{ui.redo}</button>
              {selectedShape && (
                <>
                  {(["arrow", "lasso", "line", "rect", "ellipse"] as ShapeKind[]).map((k) => (
                    <button
                      key={k}
                      className={selectedShape.kind === k ? "active" : ""}
                      onClick={() => setSession((s) => setShapeKind(s, selectedShape.id, k))}
                    >
                      {ui.shapeKinds[k]}
                    </button>
                  ))}
                  {selectedShape.kind === "lasso" && (
                    <button onClick={applyEdgeSnapToSelected}>
                      {ui.edgeSnapBtn(settings?.edge_snap_strength_pct ?? 50)}
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="canvas-box">
              <canvas
                ref={stageCanvasRef}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const pt = coordsFromPointer(e);
                  if (selectingRegion) {
                    if (settings?.last_capture_mode === "window" && hoveredWindow) {
                      applyCrop([
                        hoveredWindow.x,
                        hoveredWindow.y,
                        hoveredWindow.width,
                        hoveredWindow.height
                      ]);
                      return;
                    }
                    dragStartRef.current = pt;
                    dragCurrRef.current = pt;
                    setRenderTick((t) => t + 1);
                    return;
                  }
                  if (session.activeTool === "redact") {
                    dragStartRef.current = pt;
                    dragCurrRef.current = pt;
                    return;
                  }
                  liveStrokeRef.current = [{ x: pt[0], y: pt[1], altHeld: e.altKey }];
                  setRenderTick((t) => t + 1);
                }}
                onPointerMove={(e) => {
                  const pt = coordsFromPointer(e);
                  if (selectingRegion) {
                    if (settings?.last_capture_mode === "window" && frameMeta) {
                      const hit =
                        frameMeta.windows.find(
                          (w) =>
                            pt[0] >= w.x &&
                            pt[0] <= w.x + w.width &&
                            pt[1] >= w.y &&
                            pt[1] <= w.y + w.height
                        ) ?? null;
                      setHoveredWindow(hit);
                    } else if (dragStartRef.current) {
                      dragCurrRef.current = pt;
                      setRenderTick((t) => t + 1);
                    }
                    return;
                  }
                  if (dragStartRef.current) {
                    dragCurrRef.current = pt;
                    setRenderTick((t) => t + 1);
                    return;
                  }
                  if (liveStrokeRef.current.length > 0) {
                    liveStrokeRef.current.push({ x: pt[0], y: pt[1], altHeld: e.altKey });
                    setRenderTick((t) => t + 1);
                  }
                }}
                onPointerUp={() => {
                  if (selectingRegion && dragStartRef.current && dragCurrRef.current) {
                    const rx = Math.round(
                      Math.min(dragStartRef.current[0], dragCurrRef.current[0])
                    );
                    const ry = Math.round(
                      Math.min(dragStartRef.current[1], dragCurrRef.current[1])
                    );
                    const rw = Math.round(
                      Math.abs(dragCurrRef.current[0] - dragStartRef.current[0])
                    );
                    const rh = Math.round(
                      Math.abs(dragCurrRef.current[1] - dragStartRef.current[1])
                    );
                    if (rw >= 16 && rh >= 16) applyCrop([rx, ry, rw, rh]);
                    return;
                  }
                  if (dragStartRef.current && dragCurrRef.current) {
                    const rx = Math.min(dragStartRef.current[0], dragCurrRef.current[0]);
                    const ry = Math.min(dragStartRef.current[1], dragCurrRef.current[1]);
                    const rw = Math.abs(dragCurrRef.current[0] - dragStartRef.current[0]);
                    const rh = Math.abs(dragCurrRef.current[1] - dragStartRef.current[1]);
                    dragStartRef.current = null;
                    dragCurrRef.current = null;
                    setSession((s) => addRedactionBox(s, [rx, ry, rw, rh]));
                    return;
                  }
                  if (liveStrokeRef.current.length > 1) {
                    const pts = liveStrokeRef.current;
                    liveStrokeRef.current = [];
                    setSession((s) => addStrokeShape(s, pts));
                  }
                }}
              />
            </div>

            <div className="bottombar">
              <input
                type="text"
                placeholder={ui.globalMemoPlaceholder}
                value={session.globalMemo ?? ""}
                onFocus={() => setSession((s) => ({ ...s, inputMode: "text_edit" }))}
                onBlur={() => setSession((s) => ({ ...s, inputMode: "canvas" }))}
                onChange={(e) => setSession((s) => setGlobalMemo(s, e.target.value))}
                onKeyDown={(e) => {
                  if (isImeComposing(e.nativeEvent)) return;
                  if (e.code === "Enter" && !(e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
              />
              <button className="primary" onClick={() => void commitCopy(false)}>
                {ui.copyPrimaryBtn}
              </button>
              <button onClick={() => void commitCopy(true)}>
                {ui.copySecondaryDesktopBtn}
              </button>
            </div>
          </section>

          <aside className="side">
            {lastResult && (
              <div className="card">
                <h4>{ui.recopyLastTitle(lastResult.age_seconds)}</h4>
                <div className="row">
                  <button onClick={() => void tauriApi.recopyLastResult(false)}>
                    {ui.recopyTextBtn}
                  </button>
                  <button onClick={() => void tauriApi.recopyLastResult(true)}>
                    {ui.recopyPngBtn}
                  </button>
                </div>
              </div>
            )}

            <div className="card">
              <h4>{ui.shapesCardTitle}</h4>
              {session.shapes.map((shape) => (
                <div key={shape.id} className="shape-item">
                  <div className="row between">
                    <strong>
                      #{shape.n} [{ui.shapeKinds[shape.kind]}] ({ui.semanticNames[shape.semantic]})
                    </strong>
                    <button
                      onClick={() =>
                        setSession((s) =>
                          deleteSelectedItem({
                            ...s,
                            selectedShapeId: shape.id,
                            selectedRedactionId: null
                          })
                        )
                      }
                    >
                      {ui.deleteBtn}
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder={ui.shapeMemoPlaceholder(shape.n)}
                    defaultValue={shape.memo ?? ""}
                    onFocus={() =>
                      setSession((s) => ({
                        ...s,
                        inputMode: "text_edit",
                        selectedShapeId: shape.id
                      }))
                    }
                    onBlur={(e) => {
                      const val = e.currentTarget.value;
                      setSession((s) => ({
                        ...updateShapeMemo(s, shape.id, val),
                        inputMode: "canvas"
                      }));
                    }}
                  />
                  {(shape.kind === "arrow" || shape.kind === "line") && (
                    <div className="row">
                      <select
                        value={shape.fromIds[0] ?? ""}
                        onChange={(e) =>
                          setSession((s) =>
                            setManualShapeLinks(
                              s,
                              shape.id,
                              e.target.value ? [e.target.value] : [],
                              shape.toIds
                            )
                          )
                        }
                      >
                        <option value="">{ui.fromLinkNone}</option>
                        {session.shapes
                          .filter((c) => c.id !== shape.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {ui.fromLinkTarget(c.n)}
                            </option>
                          ))}
                      </select>
                      <select
                        value={shape.toIds[0] ?? ""}
                        onChange={(e) =>
                          setSession((s) =>
                            setManualShapeLinks(
                              s,
                              shape.id,
                              shape.fromIds,
                              e.target.value ? [e.target.value] : []
                            )
                          )
                        }
                      >
                        <option value="">{ui.toLinkNone}</option>
                        {session.shapes
                          .filter((c) => c.id !== shape.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {ui.toLinkTarget(c.n)}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="card">
              <h4>{ui.mode0PreviewTitle}</h4>
              <pre>{mode0Preview}</pre>
            </div>

            <div className="card">
              <h4>{ui.geometryJsonTitle}</h4>
              <pre>{JSON.stringify(doc, null, 2)}</pre>
            </div>
          </aside>
        </main>
      ) : (
        <section className="settings-page">
          {settings && (
            <>
              <div className="card">
                <h3>{ui.settingsProfileCardTitle}</h3>
                <div className="grid2">
                  <label>
                    {ui.profileLabel}
                    <select
                      value={settings.active_profile}
                      onChange={async (e) => {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          active_profile: e.target.value as SettingsV1Dto["active_profile"]
                        });
                        setSettings(saved);
                      }}
                    >
                      <option value="local_cli_agent">{ui.profileLocalCli}</option>
                      <option value="gui_web_vlm">{ui.profileGuiWeb}</option>
                      <option value="video_image_tool">{ui.profileVideoImage}</option>
                    </select>
                  </label>
                  <label>
                    {ui.hostTop5Label}
                    <select
                      value={settings.active_host}
                      onChange={async (e) => {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          active_host: e.target.value as SettingsV1Dto["active_host"]
                        });
                        setSettings(saved);
                      }}
                    >
                      <option value="codex">Codex ($drawprompt)</option>
                      <option value="claude_code">Claude Code (/drawprompt)</option>
                      <option value="antigravity">Antigravity</option>
                      <option value="opencode">OpenCode</option>
                      <option value="kiro">Kiro</option>
                    </select>
                  </label>
                  <label>
                    {ui.languageLabel}
                    <select
                      value={settings.output_language}
                      onChange={(e) =>
                        void handleChangeLanguage(normalizeLanguage(e.target.value))
                      }
                    >
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.optionLabel}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {ui.edgeSnapStrengthLabel(settings.edge_snap_strength_pct)}
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.edge_snap_strength_pct}
                      onChange={async (e) => {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          edge_snap_strength_pct: Number(e.target.value)
                        });
                        setSettings(saved);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="card">
                <h3>{ui.settingsShortcutCardTitle}</h3>
                <div className="row" style={{ marginBottom: 8 }}>
                  <input
                    type="text"
                    value={shortcutInput}
                    onChange={(e) => setShortcutInput(e.target.value)}
                    placeholder="Control+Shift+Alt+D"
                  />
                  <button
                    onClick={async () => {
                      try {
                        const saved = await tauriApi.updateGlobalShortcut(shortcutInput);
                        setSettings(saved);
                        setCustomStatusMsg(ui.statusShortcutUpdated(saved.global_shortcut));
                      } catch (err) {
                        setCustomStatusMsg(ui.statusShortcutConflict(String(err)));
                      }
                    }}
                  >
                    {ui.applyShortcutBtn}
                  </button>
                </div>
                <div className="row" style={{ marginBottom: 8 }}>
                  <label>
                    <input
                      type="checkbox"
                      checked={Boolean(settings.skill_installed_by_host[settings.active_host])}
                      onChange={async (e) => {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          skill_installed_by_host: {
                            ...settings.skill_installed_by_host,
                            [settings.active_host]: e.target.checked
                          }
                        });
                        setSettings(saved);
                      }}
                    />{" "}
                    {ui.skillInstalledForHost(settings.active_host)}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={settings.wsl_path_conversion}
                      onChange={async (e) => {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          wsl_path_conversion: e.target.checked
                        });
                        setSettings(saved);
                      }}
                    />{" "}
                    {ui.wslPathLabel}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={settings.render_memo_labels_on_image}
                      onChange={async (e) => {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          render_memo_labels_on_image: e.target.checked
                        });
                        setSettings(saved);
                      }}
                    />{" "}
                    {ui.renderMemoLabelsLabel}
                  </label>
                </div>
                <div className="row">
                  <span>{ui.defaultEnterBackendLabel}</span>
                  <select
                    value={settings.default_enter_backend}
                    onChange={async (e) => {
                      try {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          default_enter_backend: e.target
                            .value as SettingsV1Dto["default_enter_backend"]
                        });
                        setSettings(saved);
                        setCustomStatusMsg(
                          ui.statusDefaultEnterChanged(saved.default_enter_backend)
                        );
                      } catch (err) {
                        setCustomStatusMsg(ui.statusDefaultEnterRejected(String(err)));
                      }
                    }}
                  >
                    <option value="mode0">{ui.backendMode0Option}</option>
                    <option value="mode1">{ui.backendMode1Option}</option>
                    <option value="mode2">{ui.backendMode2Option}</option>
                  </select>
                </div>
              </div>

              <div className="card">
                <h3>{ui.mode1CardTitle}</h3>
                <div className="row">
                  <input
                    type="password"
                    placeholder={ui.apiKeyPlaceholder}
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                  />
                  <button
                    onClick={async () => {
                      await tauriApi.saveMode1ApiKey(apiKeyInput);
                      setApiKeyInput("");
                      setCustomStatusMsg(ui.statusApiKeySaved);
                    }}
                  >
                    {ui.saveKeychainBtn}
                  </button>
                </div>
              </div>

              <div className="card">
                <h3>{ui.mode2CardTitle}</h3>
                <p className="muted">{ui.mode2Notice}</p>
                <div className="row">
                  <button
                    onClick={async () => {
                      const rep = await tauriApi.diagnoseCliFast(settings.active_host);
                      setDiagnoseReport(rep);
                    }}
                  >
                    {ui.diagnoseFastBtn}
                  </button>
                </div>
                {diagnoseReport && (
                  <pre>{JSON.stringify(diagnoseReport, null, 2)}</pre>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
