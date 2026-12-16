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
  undoSession,
  updateShapeMemo,
  type AgentHostId,
  type CanvasSessionState,
  type CaptureRegionMode,
  type CropPx,
  type OutputLanguage,
  type OutputProfileId,
  type RawPoint,
  type SemanticRole,
  type ShapeKind
} from "@draw2prompt/core";

const STORAGE_CAPTURE_MODE_KEY = "draw2prompt.lastCaptureMode";

const canvas = document.getElementById("stageCanvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const fileInput = document.getElementById("fileInput") as HTMLInputElement;
const demoBtn = document.getElementById("demoBtn") as HTMLButtonElement;
const captureModeSelect = document.getElementById("captureModeSelect") as HTMLSelectElement;
const recropBtn = document.getElementById("recropBtn") as HTMLButtonElement;
const redactBtn = document.getElementById("redactBtn") as HTMLButtonElement;
const undoBtn = document.getElementById("undoBtn") as HTMLButtonElement;
const redoBtn = document.getElementById("redoBtn") as HTMLButtonElement;
const cropHint = document.getElementById("cropHint") as HTMLDivElement;
const chipBar = document.getElementById("chipBar") as HTMLSpanElement;
const globalMemoInput = document.getElementById("globalMemoInput") as HTMLInputElement;
const copyPrimaryBtn = document.getElementById("copyPrimaryBtn") as HTMLButtonElement;
const copySecondaryBtn = document.getElementById("copySecondaryBtn") as HTMLButtonElement;
const downloadPngBtn = document.getElementById("downloadPngBtn") as HTMLButtonElement;
const profileSelect = document.getElementById("profileSelect") as HTMLSelectElement;
const hostSelect = document.getElementById("hostSelect") as HTMLSelectElement;
const langSelect = document.getElementById("langSelect") as HTMLSelectElement;
const skillToggle = document.getElementById("skillToggle") as HTMLInputElement;
const memoLabelToggle = document.getElementById("memoLabelToggle") as HTMLInputElement;
const wslToggle = document.getElementById("wslToggle") as HTMLInputElement;
const shapeList = document.getElementById("shapeList") as HTMLDivElement;
const promptPreview = document.getElementById("promptPreview") as HTMLPreElement;
const jsonPreview = document.getElementById("jsonPreview") as HTMLPreElement;
const toast = document.getElementById("toast") as HTMLDivElement;

let sourceCanvas = document.createElement("canvas");
let selectingRegion = false;
let regionDragStart: [number, number] | null = null;
let regionDragCurrent: [number, number] | null = null;
let liveStroke: RawPoint[] = [];
let redactDragStart: [number, number] | null = null;
let redactDragCurrent: [number, number] | null = null;
let toastTimer: number | null = null;

function loadSavedCaptureMode(): CaptureRegionMode {
  const saved = localStorage.getItem(STORAGE_CAPTURE_MODE_KEY);
  return saved === "fullscreen" ? "fullscreen" : "region";
}

function saveCaptureMode(mode: CaptureRegionMode): void {
  localStorage.setItem(STORAGE_CAPTURE_MODE_KEY, mode);
}

let session: CanvasSessionState = createCanvasSession("cap_demo_001", {
  source: "file",
  width_px: 1280,
  height_px: 720,
  crop_px: [0, 0, 1280, 720],
  scale_factor: null
});

function showToast(msg: string): void {
  toast.textContent = msg;
  toast.classList.remove("hidden");
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.add("hidden"), 2200);
}

function buildDemoScene(): void {
  sourceCanvas.width = 1280;
  sourceCanvas.height = 720;
  const sctx = sourceCanvas.getContext("2d")!;
  const grad = sctx.createLinearGradient(0, 0, 1280, 720);
  grad.addColorStop(0, "#1e293b");
  grad.addColorStop(1, "#0f172a");
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 1280, 720);

  // Mock UI card
  sctx.fillStyle = "#334155";
  sctx.fillRect(100, 140, 320, 420);
  sctx.fillStyle = "#e2e8f0";
  sctx.font = "600 26px system-ui";
  sctx.fillText("Hero Subject Card", 145, 210);
  sctx.fillStyle = "#38bdf8";
  sctx.beginPath();
  sctx.arc(260, 360, 80, 0, Math.PI * 2);
  sctx.fill();

  // Mock destination slot
  sctx.strokeStyle = "#64748b";
  sctx.lineWidth = 3;
  sctx.setLineDash([10, 8]);
  sctx.strokeRect(780, 160, 360, 380);
  sctx.setLineDash([]);
  sctx.fillStyle = "#94a3b8";
  sctx.font = "500 22px system-ui";
  sctx.fillText("Target Layout Area", 860, 355);

  // Mock sensitive banner to test manual redaction
  sctx.fillStyle = "#7f1d1d";
  sctx.fillRect(880, 24, 370, 56);
  sctx.fillStyle = "#fecaca";
  sctx.font = "600 16px monospace";
  sctx.fillText("PRIVATE: demo-secret-area (use R)", 900, 58);

  resetSessionForSource("file");
}

function resetSessionForSource(source: "file" | "clipboard"): void {
  const mode = loadSavedCaptureMode();
  captureModeSelect.value = mode;
  selectingRegion = mode === "region";
  regionDragStart = null;
  regionDragCurrent = null;
  session = createCanvasSession(`cap_${Date.now().toString(36)}`, {
    source,
    width_px: sourceCanvas.width,
    height_px: sourceCanvas.height,
    crop_px: [0, 0, sourceCanvas.width, sourceCanvas.height],
    scale_factor: null
  });
  globalMemoInput.value = "";
  renderAll();
}

function applyCrop(crop: CropPx): void {
  selectingRegion = false;
  regionDragStart = null;
  regionDragCurrent = null;
  session = createCanvasSession(session.captureId, {
    ...session.frame,
    crop_px: crop
  });
  renderAll();
}

function canvasCoordsFromEvent(e: PointerEvent): [number, number] {
  const rect = canvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
  return [x, y];
}

function renderCanvas(): void {
  const [cx, cy, cw, ch] = session.frame.crop_px;
  if (selectingRegion) {
    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
    ctx.drawImage(sourceCanvas, 0, 0);
    ctx.fillStyle = "rgba(2, 6, 23, 0.45)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (regionDragStart && regionDragCurrent) {
      const rx = Math.min(regionDragStart[0], regionDragCurrent[0]);
      const ry = Math.min(regionDragStart[1], regionDragCurrent[1]);
      const rw = Math.abs(regionDragCurrent[0] - regionDragStart[0]);
      const rh = Math.abs(regionDragCurrent[1] - regionDragStart[1]);
      if (rw > 1 && rh > 1) {
        ctx.drawImage(sourceCanvas, rx, ry, rw, rh, rx, ry, rw, rh);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 3;
        ctx.strokeRect(rx, ry, rw, rh);
      }
    }
    cropHint.classList.remove("hidden");
    return;
  }

  cropHint.classList.add("hidden");
  canvas.width = cw;
  canvas.height = ch;
  ctx.drawImage(sourceCanvas, cx, cy, cw, ch, 0, 0, cw, ch);

  renderAnnotations(ctx, cw, ch, session.shapes, session.redactions, {
    renderMemoLabels: memoLabelToggle.checked,
    selectedShapeId: session.selectedShapeId,
    selectedRedactionId: session.selectedRedactionId
  });

  if (liveStroke.length > 1) {
    ctx.save();
    ctx.strokeStyle = SEMANTIC_COLORS[session.activeSemantic];
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(liveStroke[0]!.x, liveStroke[0]!.y);
    for (let i = 1; i < liveStroke.length; i++) {
      ctx.lineTo(liveStroke[i]!.x, liveStroke[i]!.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  if (redactDragStart && redactDragCurrent) {
    const rx = Math.min(redactDragStart[0], redactDragCurrent[0]);
    const ry = Math.min(redactDragStart[1], redactDragCurrent[1]);
    const rw = Math.abs(redactDragCurrent[0] - redactDragStart[0]);
    const rh = Math.abs(redactDragCurrent[1] - redactDragStart[1]);
    ctx.save();
    ctx.fillStyle = "rgba(11, 15, 25, 0.85)";
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }
}

function renderInspector(): void {
  redactBtn.classList.toggle("active", session.activeTool === "redact");
  document.querySelectorAll<HTMLButtonElement>(".sem-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.semantic === session.activeSemantic);
  });

  // Instant kind-change chip bar for selected shape
  chipBar.innerHTML = "";
  const selected = session.shapes.find((s) => s.id === session.selectedShapeId);
  if (selected) {
    const kinds: Array<[ShapeKind, string]> = [
      ["arrow", "화살표"],
      ["lasso", "라쏘"],
      ["line", "머리 없는 선"],
      ["rect", "사각형"],
      ["ellipse", "원"]
    ];
    for (const [k, label] of kinds) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.className = `sem-btn${selected.kind === k ? " active" : ""}`;
      btn.onclick = () => {
        session = setShapeKind(session, selected.id, k);
        renderAll();
      };
      chipBar.appendChild(btn);
    }
  }

  // Shape list with memo + manual link editor
  shapeList.innerHTML = "";
  for (const shape of session.shapes) {
    const row = document.createElement("div");
    row.className = `shape-row${session.selectedShapeId === shape.id ? " selected" : ""}`;
    row.onclick = () => {
      session = { ...session, selectedShapeId: shape.id, selectedRedactionId: null };
      renderAll();
    };

    const top = document.createElement("div");
    top.className = "shape-row-top";
    top.innerHTML = `<strong>#${shape.n} [${shape.kind}] (${shape.semantic})</strong>`;

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.textContent = "삭제";
    delBtn.onclick = (ev) => {
      ev.stopPropagation();
      session = { ...session, selectedShapeId: shape.id, selectedRedactionId: null };
      session = deleteSelectedItem(session);
      renderAll();
    };
    top.appendChild(delBtn);

    const memoInput = document.createElement("input");
    memoInput.type = "text";
    memoInput.placeholder = `#${shape.n} 메모 입력`;
    memoInput.value = shape.memo ?? "";
    memoInput.onfocus = () => {
      session = { ...session, inputMode: "text_edit", selectedShapeId: shape.id };
    };
    memoInput.onblur = () => {
      session = { ...session, inputMode: "canvas" };
      session = updateShapeMemo(session, shape.id, memoInput.value);
      renderAll();
    };
    memoInput.onkeydown = (ev) => {
      if (isImeComposing(ev)) return;
      if (ev.code === "Enter" && !(ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        memoInput.blur();
      }
    };

    row.appendChild(top);
    row.appendChild(memoInput);

    if (shape.kind === "arrow" || shape.kind === "line") {
      const closedTargets = session.shapes.filter(
        (cand) =>
          cand.id !== shape.id &&
          (cand.kind === "rect" || cand.kind === "ellipse" || cand.kind === "lasso")
      );
      if (closedTargets.length > 0) {
        const linkRow = document.createElement("div");
        linkRow.className = "shape-row-top";
        const fromSel = document.createElement("select");
        fromSel.innerHTML = `<option value="">시작 연결 없음</option>${closedTargets
          .map(
            (t) =>
              `<option value="${t.id}" ${shape.fromIds.includes(t.id) ? "selected" : ""}>시작: #${t.n}</option>`
          )
          .join("")}`;
        fromSel.onchange = () => {
          session = setManualShapeLinks(
            session,
            shape.id,
            fromSel.value ? [fromSel.value] : [],
            shape.toIds
          );
          renderAll();
        };

        const toSel = document.createElement("select");
        toSel.innerHTML = `<option value="">도착 연결 없음</option>${closedTargets
          .map(
            (t) =>
              `<option value="${t.id}" ${shape.toIds.includes(t.id) ? "selected" : ""}>도착: #${t.n}</option>`
          )
          .join("")}`;
        toSel.onchange = () => {
          session = setManualShapeLinks(
            session,
            shape.id,
            shape.fromIds,
            toSel.value ? [toSel.value] : []
          );
          renderAll();
        };
        linkRow.appendChild(fromSel);
        linkRow.appendChild(toSel);
        row.appendChild(linkRow);
      }
    }

    shapeList.appendChild(row);
  }

  const doc = exportSessionGeometry(session);
  const mode0 = formatMode0Output(doc, {
    profile: profileSelect.value as OutputProfileId,
    host: hostSelect.value as AgentHostId,
    language: langSelect.value as OutputLanguage,
    skillInstalled: skillToggle.checked,
    imagePath: `C:\\Users\\<user>\\AppData\\Local\\draw2prompt\\tmp\\${doc.capture_id}.png`,
    wslPath: wslToggle.checked
  });
  promptPreview.textContent = mode0;
  jsonPreview.textContent = JSON.stringify(doc, null, 2);
}

function renderAll(): void {
  renderCanvas();
  renderInspector();
}

async function renderExportPngBlob(): Promise<Blob> {
  const [cx, cy, cw, ch] = session.frame.crop_px;
  const off = new OffscreenCanvas(cw, ch);
  const octx = off.getContext("2d")!;
  octx.drawImage(sourceCanvas, cx, cy, cw, ch, 0, 0, cw, ch);
  renderAnnotations(octx, cw, ch, session.shapes, session.redactions, {
    renderMemoLabels: memoLabelToggle.checked
  });
  return off.convertToBlob({ type: "image/png" });
}

async function copyPrimary(): Promise<void> {
  if (selectingRegion) {
    applyCrop([0, 0, sourceCanvas.width, sourceCanvas.height]);
    showToast("화면 전체 영역 확정");
    return;
  }
  const profile = profileSelect.value as OutputProfileId;
  if (profile === "gui_web_vlm") {
    await copyAnnotatedImage();
    return;
  }
  await navigator.clipboard.writeText(promptPreview.textContent ?? "");
  showToast("Mode 0 구조화 텍스트 복사 완료");
}

async function copyAnnotatedImage(): Promise<void> {
  const blob = await renderExportPngBlob();
  if ("ClipboardItem" in window && navigator.clipboard?.write) {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    showToast("주석 PNG 이미지 복사 완료");
  } else {
    showToast("브라우저 이미지 클립보드 미지원 — PNG 저장을 사용하세요");
  }
}

async function copySecondary(): Promise<void> {
  const profile = profileSelect.value as OutputProfileId;
  if (profile === "gui_web_vlm") {
    await navigator.clipboard.writeText(promptPreview.textContent ?? "");
    showToast("Mode 0 텍스트(대체) 복사 완료");
  } else {
    await copyAnnotatedImage();
  }
}

// Pointer handlers
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  const pt = canvasCoordsFromEvent(e);
  if (selectingRegion) {
    regionDragStart = pt;
    regionDragCurrent = pt;
    renderCanvas();
    return;
  }
  if (session.activeTool === "redact") {
    redactDragStart = pt;
    redactDragCurrent = pt;
    renderCanvas();
    return;
  }
  liveStroke = [{ x: pt[0], y: pt[1], altHeld: e.altKey }];
  renderCanvas();
});

canvas.addEventListener("pointermove", (e) => {
  const pt = canvasCoordsFromEvent(e);
  if (selectingRegion && regionDragStart) {
    regionDragCurrent = pt;
    renderCanvas();
    return;
  }
  if (redactDragStart) {
    redactDragCurrent = pt;
    renderCanvas();
    return;
  }
  if (liveStroke.length > 0) {
    liveStroke.push({ x: pt[0], y: pt[1], altHeld: e.altKey });
    renderCanvas();
  }
});

canvas.addEventListener("pointerup", () => {
  if (selectingRegion && regionDragStart && regionDragCurrent) {
    const rx = Math.round(Math.min(regionDragStart[0], regionDragCurrent[0]));
    const ry = Math.round(Math.min(regionDragStart[1], regionDragCurrent[1]));
    const rw = Math.round(Math.abs(regionDragCurrent[0] - regionDragStart[0]));
    const rh = Math.round(Math.abs(regionDragCurrent[1] - regionDragStart[1]));
    if (rw >= 16 && rh >= 16) {
      applyCrop([rx, ry, rw, rh]);
    } else {
      regionDragStart = null;
      regionDragCurrent = null;
      renderCanvas();
    }
    return;
  }

  if (redactDragStart && redactDragCurrent) {
    const rx = Math.min(redactDragStart[0], redactDragCurrent[0]);
    const ry = Math.min(redactDragStart[1], redactDragCurrent[1]);
    const rw = Math.abs(redactDragCurrent[0] - redactDragStart[0]);
    const rh = Math.abs(redactDragCurrent[1] - redactDragStart[1]);
    redactDragStart = null;
    redactDragCurrent = null;
    session = addRedactionBox(session, [rx, ry, rw, rh]);
    renderAll();
    return;
  }

  if (liveStroke.length > 1) {
    const finished = liveStroke;
    liveStroke = [];
    session = addStrokeShape(session, finished);
    renderAll();
  }
});

// Keyboard shortcuts via event.code + IME guard
window.addEventListener("keydown", (e) => {
  const cmd = resolveShortcutCommand(e, session.inputMode);
  if (!cmd) return;
  if (cmd === "cycle_last_shape_kind") {
    e.preventDefault();
    session = cycleShapeKind(session);
    renderAll();
    return;
  }
  if (cmd === "confirm_copy_primary") {
    e.preventDefault();
    void copyPrimary();
    return;
  }
  if (cmd === "confirm_copy_secondary") {
    e.preventDefault();
    void copySecondary();
    return;
  }
  if (cmd === "undo") {
    e.preventDefault();
    session = undoSession(session);
    renderAll();
    return;
  }
  if (cmd === "redo") {
    e.preventDefault();
    session = redoSession(session);
    renderAll();
    return;
  }
  if (cmd === "delete_selected") {
    e.preventDefault();
    session = deleteSelectedItem(session);
    renderAll();
    return;
  }
  if (cmd === "toggle_redact_tool") {
    session = {
      ...session,
      activeTool: session.activeTool === "redact" ? "draw" : "redact"
    };
    renderInspector();
    return;
  }
  const semMap: Partial<Record<typeof cmd, SemanticRole>> = {
    set_semantic_default: "unspecified",
    set_semantic_1: "target",
    set_semantic_2: "subject_motion",
    set_semantic_3: "camera_motion",
    set_semantic_4: "composition"
  };
  const nextSem = semMap[cmd];
  if (nextSem) {
    session = { ...session, activeSemantic: nextSem, activeTool: "draw" };
    renderInspector();
  }
});

// UI wiring
document.querySelectorAll<HTMLButtonElement>(".sem-btn[data-semantic]").forEach((btn) => {
  btn.onclick = () => {
    session = {
      ...session,
      activeSemantic: btn.dataset.semantic as SemanticRole,
      activeTool: "draw"
    };
    renderInspector();
  };
});

captureModeSelect.onchange = () => {
  const mode = captureModeSelect.value as CaptureRegionMode;
  saveCaptureMode(mode);
  if (mode === "fullscreen") {
    applyCrop([0, 0, sourceCanvas.width, sourceCanvas.height]);
  } else {
    selectingRegion = true;
    renderCanvas();
  }
};

recropBtn.onclick = () => {
  selectingRegion = true;
  renderCanvas();
};

redactBtn.onclick = () => {
  session = {
    ...session,
    activeTool: session.activeTool === "redact" ? "draw" : "redact"
  };
  renderInspector();
};

undoBtn.onclick = () => {
  session = undoSession(session);
  renderAll();
};
redoBtn.onclick = () => {
  session = redoSession(session);
  renderAll();
};

globalMemoInput.onfocus = () => {
  session = { ...session, inputMode: "text_edit" };
};
globalMemoInput.onblur = () => {
  session = { ...session, inputMode: "canvas" };
  session = setGlobalMemo(session, globalMemoInput.value);
  renderAll();
};
globalMemoInput.onkeydown = (e) => {
  if (isImeComposing(e)) return;
  if (e.code === "Enter" && !(e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    globalMemoInput.blur();
  }
};

for (const el of [profileSelect, hostSelect, langSelect, skillToggle, memoLabelToggle, wslToggle]) {
  el.onchange = () => renderAll();
}

copyPrimaryBtn.onclick = () => void copyPrimary();
copySecondaryBtn.onclick = () => void copySecondary();
downloadPngBtn.onclick = async () => {
  const blob = await renderExportPngBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${session.captureId}.png`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("주석 PNG 저장 완료");
};

async function loadImageBlob(blob: Blob, source: "file" | "clipboard"): Promise<void> {
  const bmp = await createImageBitmap(blob);
  sourceCanvas.width = bmp.width;
  sourceCanvas.height = bmp.height;
  sourceCanvas.getContext("2d")!.drawImage(bmp, 0, 0);
  bmp.close();
  resetSessionForSource(source);
}

fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (file) void loadImageBlob(file, "file");
};

window.addEventListener("paste", (e) => {
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
  const file = item?.getAsFile();
  if (file) void loadImageBlob(file, "clipboard");
});

demoBtn.onclick = () => buildDemoScene();

buildDemoScene();
