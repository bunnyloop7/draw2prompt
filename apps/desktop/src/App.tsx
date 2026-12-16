import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  addRedactionBox,
  addStrokeShape,
  createCanvasSession,
  cycleShapeKind,
  deleteSelectedItem,
  exportSessionGeometry,
  formatMode0Output,
  isImeComposing,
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

export function App(): React.ReactElement {
  const [tab, setTab] = useState<ViewTab>("canvas");
  const [settings, setSettings] = useState<SettingsV1Dto | null>(null);
  const [frameMeta, setFrameMeta] = useState<CaptureFrameMetaDto | null>(null);
  const [selectingRegion, setSelectingRegion] = useState(false);
  const [hoveredWindow, setHoveredWindow] = useState<WindowRectDto | null>(null);
  const [lastResult, setLastResult] = useState<LastResultSummaryDto | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("Mode 0 · 외부 전송 OFF");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [shortcutInput, setShortcutInput] = useState("");
  const [diagnoseReport, setDiagnoseReport] = useState<FastDiagnoseReportDto | null>(null);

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
    void (async () => {
      try {
        const s = await tauriApi.getSettings();
        setSettings(s);
        setShortcutInput(s.global_shortcut);
        const last = await tauriApi.getLastResultSummary();
        setLastResult(last);
      } catch {
        setStatusMsg("설정 로드 대기(브라우저 미리보기 모드)");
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
      setStatusMsg(`캡처 완료 (${meta.width_px}×${meta.height_px}, 창 ${meta.windows.length}개)`);
    } catch (err) {
      setStatusMsg(`캡처 오류: ${String(err)}`);
    }
  }

  async function handleOpenClipboard(): Promise<void> {
    try {
      const meta = await tauriApi.openClipboardImage();
      await loadFrameIntoSource(meta);
      setStatusMsg(`클립보드 이미지 로드 (${meta.width_px}×${meta.height_px})`);
    } catch (err) {
      setStatusMsg(`클립보드 오류: ${String(err)}`);
    }
  }

  async function handleOpenStillImageFile(file: File): Promise<void> {
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      const meta = await tauriApi.openStillImageBytes(bytes);
      await loadFrameIntoSource(meta);
      setStatusMsg(`이미지 파일 로드 (${meta.width_px}×${meta.height_px})`);
    } catch (err) {
      setStatusMsg(`파일 열기 오류: ${String(err)}`);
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
      language: settings?.output_language ?? "ko",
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
      setStatusMsg(
        res.clipboard_conflict
          ? "클립보드가 변경되어 자동 덮어쓰기를 중단했습니다 (직전 결과 복사 가능)"
          : "Mode 1 분석 완료 · 클립보드 복사됨"
      );
    } else if (backend === "mode2") {
      const res = await tauriApi.runMode2BackgroundAnalysis({
        captureId: doc.capture_id,
        mode0Text,
        geometryJson: JSON.stringify(doc),
        pngBytes
      });
      setStatusMsg(
        res.clipboard_conflict
          ? "클립보드가 변경되어 자동 덮어쓰기를 중단했습니다 (직전 결과 복사 가능)"
          : "Mode 2 구독 CLI 분석 완료 · 클립보드 복사됨"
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
      setStatusMsg(copyAsImage ? "주석 PNG 복사 완료" : "Mode 0 구조화 텍스트 복사 완료");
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
  }, [tab, session, settings, selectingRegion]);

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
          <button onClick={() => void handleStartCapture()}>화면 캡처</button>
          <button onClick={() => void handleOpenClipboard()}>클립보드 열기</button>
          <label className="pill" style={{ cursor: "pointer" }}>
            파일 열기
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
            onChange={(e) =>
              void updateCaptureMode(e.target.value as SettingsV1Dto["last_capture_mode"])
            }
          >
            <option value="region">사각 영역 (기본)</option>
            <option value="window">창 영역</option>
            <option value="fullscreen">화면 전체</option>
          </select>
          <button
            className={tab === "canvas" ? "active" : ""}
            onClick={() => setTab("canvas")}
          >
            에디터
          </button>
          <button
            className={tab === "settings" ? "active" : ""}
            onClick={() => setTab("settings")}
          >
            설정 (Mode 0/1/2)
          </button>
        </div>
      </header>

      {tab === "canvas" ? (
        <main className="workspace">
          <section className="canvas-col">
            <div className="subbar">
              {(
                [
                  ["unspecified", "0 기본"],
                  ["target", "1 대상"],
                  ["subject_motion", "2 피사체 이동"],
                  ["camera_motion", "3 카메라"],
                  ["composition", "4 구도"]
                ] as const
              ).map(([role, label]) => (
                <button
                  key={role}
                  className={session.activeSemantic === role ? "active" : ""}
                  onClick={() =>
                    setSession((s) => ({ ...s, activeSemantic: role, activeTool: "draw" }))
                  }
                >
                  {label}
                </button>
              ))}
              <button
                className={session.activeTool === "redact" ? "active" : ""}
                onClick={() =>
                  setSession((s) => ({
                    ...s,
                    activeTool: s.activeTool === "redact" ? "draw" : "redact"
                  }))
                }
              >
                가리기 (R)
              </button>
              <button onClick={() => setSession((s) => undoSession(s))}>Undo</button>
              <button onClick={() => setSession((s) => redoSession(s))}>Redo</button>
              {selectedShape && (
                <>
                  {(["arrow", "lasso", "line", "rect", "ellipse"] as ShapeKind[]).map((k) => (
                    <button
                      key={k}
                      className={selectedShape.kind === k ? "active" : ""}
                      onClick={() => setSession((s) => setShapeKind(s, selectedShape.id, k))}
                    >
                      {k}
                    </button>
                  ))}
                  {selectedShape.kind === "lasso" && (
                    <button onClick={applyEdgeSnapToSelected}>
                      국소 에지 스냅 ({settings?.edge_snap_strength_pct ?? 50}%)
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
                placeholder="전체 메모 (한글 IME 조합 중 Enter 안전)"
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
                Enter · 기본 복사
              </button>
              <button onClick={() => void commitCopy(true)}>
                Shift+Enter · 대체/Mode 0 복사
              </button>
            </div>
          </section>

          <aside className="side">
            {lastResult && (
              <div className="card">
                <h4>직전 결과 다시 복사 ({lastResult.age_seconds}s 전)</h4>
                <div className="row">
                  <button onClick={() => void tauriApi.recopyLastResult(false)}>
                    텍스트 재복사
                  </button>
                  <button onClick={() => void tauriApi.recopyLastResult(true)}>
                    PNG 재복사
                  </button>
                </div>
              </div>
            )}

            <div className="card">
              <h4>도형 & 메모 / 대상 연결</h4>
              {session.shapes.map((shape) => (
                <div key={shape.id} className="shape-item">
                  <div className="row between">
                    <strong>
                      #{shape.n} [{shape.kind}] ({shape.semantic})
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
                      삭제
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder={`#${shape.n} 메모`}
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
                        <option value="">시작 연결 없음</option>
                        {session.shapes
                          .filter((c) => c.id !== shape.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              시작 #{c.n}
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
                        <option value="">도착 연결 없음</option>
                        {session.shapes
                          .filter((c) => c.id !== shape.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              도착 #{c.n}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="card">
              <h4>Mode 0 미리보기</h4>
              <pre>{mode0Preview}</pre>
            </div>

            <div className="card">
              <h4>Geometry JSON v1</h4>
              <pre>{JSON.stringify(doc, null, 2)}</pre>
            </div>
          </aside>
        </main>
      ) : (
        <section className="settings-page">
          {settings && (
            <>
              <div className="card">
                <h3>출력 프로파일 · 에이전트 · 언어</h3>
                <div className="grid2">
                  <label>
                    프로파일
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
                      <option value="local_cli_agent">로컬 코딩 에이전트</option>
                      <option value="gui_web_vlm">GUI / 웹 / 채팅 VLM</option>
                      <option value="video_image_tool">영상·이미지 툴</option>
                    </select>
                  </label>
                  <label>
                    주력 에이전트 5종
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
                    출력 언어
                    <select
                      value={settings.output_language}
                      onChange={async (e) => {
                        const saved = await tauriApi.saveSettings({
                          ...settings,
                          output_language: e.target.value as SettingsV1Dto["output_language"]
                        });
                        setSettings(saved);
                      }}
                    >
                      <option value="ko">한국어 (ko)</option>
                      <option value="en">English (en)</option>
                    </select>
                  </label>
                  <label>
                    에지 스냅 강도 ({settings.edge_snap_strength_pct}%)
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
                <h3>전역 단축키 · 스킬 토글 · 기본 Enter 백엔드</h3>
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
                        setStatusMsg(`전역 단축키 변경됨: ${saved.global_shortcut}`);
                      } catch (err) {
                        setStatusMsg(`단축키 충돌(기존 유지): ${String(err)}`);
                      }
                    }}
                  >
                    단축키 적용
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
                    현재 호스트({settings.active_host}) 스킬 설치됨 (접두어 포함)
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
                    WSL 경로 변환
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
                    이미지에 메모 라벨 표시
                  </label>
                </div>
                <div className="row">
                  <span>기본 Enter 백엔드:</span>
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
                        setStatusMsg(`기본 Enter 백엔드 변경: ${saved.default_enter_backend}`);
                      } catch (err) {
                        setStatusMsg(`전환 거부(연결·검증·동의 필요): ${String(err)}`);
                      }
                    }}
                  >
                    <option value="mode0">Mode 0 — 오프라인 즉시 복사 (기본)</option>
                    <option value="mode1">Mode 1 — BYOK API / Ollama (검증 후 활성)</option>
                    <option value="mode2">Mode 2 — 구독 CLI 5종 (연결·검증·동의 후 활성)</option>
                  </select>
                </div>
              </div>

              <div className="card">
                <h3>Mode 1 (BYOK API / Ollama) — OS 키체인 저장</h3>
                <div className="row">
                  <input
                    type="password"
                    placeholder="API 키 입력 (평문 설정 파일에 저장되지 않음)"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                  />
                  <button
                    onClick={async () => {
                      await tauriApi.saveMode1ApiKey(apiKeyInput);
                      setApiKeyInput("");
                      setStatusMsg("API 키를 OS 키체인에 안전 저장했습니다");
                    }}
                  >
                    키체인 저장
                  </button>
                </div>
              </div>

              <div className="card">
                <h3>Mode 2 (구독 CLI 5종 Opt-in · 연결 및 검증 후 기본 Enter 선택)</h3>
                <p className="muted">
                  OAuth/auth 토큰 추출을 금지하며, 약관 확인 및 무료 사전 진단 + 격리 검증 통과 후에만 기본 Enter 백엔드로 활성화할 수 있습니다.
                </p>
                <div className="row">
                  <button
                    onClick={async () => {
                      const rep = await tauriApi.diagnoseCliFast(settings.active_host);
                      setDiagnoseReport(rep);
                    }}
                  >
                    무료 사전 진단 (diagnose-fast)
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
