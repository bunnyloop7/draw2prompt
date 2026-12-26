import type {
  CropPx,
  EditableRedaction,
  EditableShape,
  ExportPx,
  PointPx,
  SemanticRole
} from "../types.js";
import { clamp, computeBBoxPx } from "../geometry/math.js";
import { maskSensitiveText, TEMP_PNG_PATH_PLACEHOLDER } from "../prompt/mode0.js";

export const SEMANTIC_COLORS: Record<SemanticRole, string> = {
  unspecified: "#ff4d2e",
  target: "#2563eb",
  subject_motion: "#f59e0b",
  camera_motion: "#10b981",
  composition: "#8b5cf6",
  keep_fixed: "#06b6d4"
};

export type HandleId =
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w"
  | "start"
  | "end";

export interface SelectionHandle {
  id: HandleId;
  x: number;
  y: number;
  cursor: string;
}

export interface RenderOptions {
  renderMemoLabels?: boolean;
  selectedShapeId?: string | null;
  selectedRedactionId?: string | null;
  globalMemo?: string | null;
  strokeWidthPx?: number;
  showHandles?: boolean;
  showRedactionPattern?: boolean;
}

/**
 * Ensures arrows remain >= 3px visible even when resized down to 1024px long edge.
 */
export function computeAdaptiveStrokeWidth(widthPx: number, heightPx: number): number {
  const longEdge = Math.max(widthPx, heightPx, 1);
  return Math.max(3, Math.round((longEdge / 1024) * 3.2));
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  points: readonly PointPx[],
  strokeWidth: number,
  color: string
): void {
  if (points.length < 2) return;
  const end = points[points.length - 1]!;
  // Find a point slightly back along the stroke for stable tangent direction
  let prev = points[points.length - 2]!;
  for (let i = points.length - 2; i >= 0; i--) {
    const cand = points[i]!;
    if (Math.hypot(end[0] - cand[0], end[1] - cand[1]) >= strokeWidth * 2) {
      prev = cand;
      break;
    }
  }
  const angle = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
  const headLen = Math.max(14, strokeWidth * 4.2);
  const spread = Math.PI / 6;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(end[0], end[1]);
  ctx.lineTo(
    end[0] - headLen * Math.cos(angle - spread),
    end[1] - headLen * Math.sin(angle - spread)
  );
  ctx.lineTo(
    end[0] - headLen * Math.cos(angle + spread),
    end[1] - headLen * Math.sin(angle + spread)
  );
  ctx.closePath();
  ctx.lineWidth = Math.max(2, strokeWidth * 0.65);
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(11, 15, 25, 0.85)";
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

// Rust can sanitize outgoing text but cannot remove a path already painted into a PNG.
// Suppress the whole label on a path match, including filenames that contain spaces.
const LOCAL_PATH = /(?:\b[a-z]:[\\/]|\\\\|\bfile:|~[\\/]|\/(?:Users|home|tmp|private|var|mnt|Volumes|root|opt|etc|usr|run|srv|data|Applications|Library|System)\/)/i;

type Rect = [number, number, number, number];

function overlapArea(a: Rect, b: Rect): number {
  const x = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const y = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  return x > 0 && y > 0 ? x * y : 0;
}

function totalOverlap(rect: Rect, occupied: readonly Rect[], pad = 2): number {
  const expanded: Rect = [
    rect[0] - pad,
    rect[1] - pad,
    rect[2] + pad * 2,
    rect[3] + pad * 2
  ];
  let sum = 0;
  for (const occ of occupied) {
    sum += overlapArea(expanded, occ);
  }
  return sum;
}

function badgeRadius(strokeWidth: number): number {
  return Math.max(12, strokeWidth * 3.2);
}

function strokeBadgeAnchor(points: readonly PointPx[], radius: number, canvasHeight: number): PointPx {
  const start = points[0]!;
  const ahead = points.find((pt) => Math.hypot(pt[0] - start[0], pt[1] - start[1]) >= radius) ?? points.at(-1)!;
  const offset = radius * 2;
  const inside = (y: number) => y >= radius + 4 && y <= canvasHeight - radius - 4;
  const away = ahead[1] < start[1] ? start[1] + offset : start[1] - offset;
  const other = 2 * start[1] - away;
  return [start[0], !inside(away) && inside(other) ? other : away];
}

function placeBadgeCenter(
  anchorX: number,
  anchorY: number,
  radius: number,
  canvasWidth: number,
  canvasHeight: number,
  occupied: readonly Rect[]
): PointPx {
  const minX = radius + 4;
  const maxX = Math.max(minX, canvasWidth - radius - 4);
  const minY = radius + 4;
  const maxY = Math.max(minY, canvasHeight - radius - 4);
  const baseCx = clamp(anchorX, minX, maxX);
  const baseCy = clamp(anchorY, minY, maxY);
  const rectAt = (cx: number, cy: number): Rect => [
    cx - radius,
    cy - radius,
    radius * 2,
    radius * 2
  ];

  let bestCx = baseCx;
  let bestCy = baseCy;
  let bestOverlap = totalOverlap(rectAt(baseCx, baseCy), occupied);
  if (bestOverlap === 0) return [baseCx, baseCy];
  let bestDist = 0;

  const step = radius * 2 + 6;
  const dirs: readonly [number, number][] = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1]
  ];
  for (let ring = 1; ring <= 3; ring++) {
    let foundZero = false;
    for (const [dx, dy] of dirs) {
      const cx = clamp(baseCx + dx * step * ring, minX, maxX);
      const cy = clamp(baseCy + dy * step * ring, minY, maxY);
      const ov = totalOverlap(rectAt(cx, cy), occupied);
      const dist = Math.hypot(cx - baseCx, cy - baseCy);
      if (ov < bestOverlap || (ov === bestOverlap && dist < bestDist)) {
        bestOverlap = ov;
        bestDist = dist;
        bestCx = cx;
        bestCy = cy;
      }
      if (ov === 0) foundZero = true;
    }
    if (foundZero) break;
  }
  return [bestCx, bestCy];
}

function placeMemoBox(
  cx: number,
  cy: number,
  radius: number,
  boxW: number,
  boxH: number,
  canvasWidth: number,
  canvasHeight: number,
  occupied: readonly Rect[]
): [number, number] {
  const margin = 6;
  const gap = 6;
  const clampX = (x: number) => clamp(x, margin, Math.max(margin, canvasWidth - margin - boxW));
  const clampY = (y: number) => clamp(y, margin, Math.max(margin, canvasHeight - margin - boxH));
  const candidates: [number, number][] = [];
  const rightX = cx + radius + gap;
  const leftX = cx - radius - gap - boxW;
  const centerX = clampX(cx - boxW / 2);
  const midY = clampY(cy - boxH / 2);
  const belowY = clampY(cy + radius + gap);
  const aboveY = clampY(cy - radius - gap - boxH);

  if (rightX + boxW <= canvasWidth - margin) candidates.push([rightX, midY]);
  if (leftX >= margin) candidates.push([leftX, midY]);
  candidates.push([centerX, belowY], [centerX, aboveY]);

  const stepY = boxH + gap;
  for (const mul of [1, -1, 2, -2]) {
    if (rightX + boxW <= canvasWidth - margin) {
      candidates.push([rightX, clampY(midY + stepY * mul)]);
    }
    if (leftX >= margin) {
      candidates.push([leftX, clampY(midY + stepY * mul)]);
    }
    candidates.push([centerX, clampY((mul > 0 ? belowY : aboveY) + stepY * mul)]);
  }
  candidates.push([clampX(rightX), midY]);

  let best = candidates[0]!;
  let bestOverlap = Infinity;
  let bestDist = Infinity;
  for (const [bx, by] of candidates) {
    const ov = totalOverlap([bx, by, boxW, boxH], occupied);
    if (ov === 0) return [bx, by];
    const dist = Math.hypot(bx + boxW / 2 - cx, by + boxH / 2 - cy);
    if (ov < bestOverlap || (ov === bestOverlap && dist < bestDist)) {
      bestOverlap = ov;
      bestDist = dist;
      best = [bx, by];
    }
  }
  return best;
}

function drawBadgeAndMemo(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  n: number,
  color: string,
  memo: string | null,
  strokeWidth: number,
  canvasWidth: number,
  canvasHeight: number,
  renderMemoLabels: boolean,
  occupied: Rect[]
): void {
  const radius = badgeRadius(strokeWidth);
  const fontSize = Math.round(radius * 1.15);
  const [cx, cy] = placeBadgeCenter(x, y, radius, canvasWidth, canvasHeight, occupied);
  occupied.push([cx - radius, cy - radius, radius * 2, radius * 2]);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(2, strokeWidth * 0.5);
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(n), cx, cy + 0.5);

  if (renderMemoLabels && memo && memo.trim().length > 0) {
    const safe = LOCAL_PATH.test(memo) || memo.includes(TEMP_PNG_PATH_PLACEHOLDER)
      ? "…" : maskSensitiveText(memo.trim());
    const chars = Array.from(safe);
    const label = chars.length > 48 ? chars.slice(0, 47).join("") + "…" : safe;
    ctx.font = `600 ${Math.round(fontSize * 0.9)}px system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(label);
    const padX = Math.round(radius * 0.65);
    const boxW = metrics.width + padX * 2;
    const boxH = radius * 1.9;
    const [bx, by] = placeMemoBox(
      cx,
      cy,
      radius,
      boxW,
      boxH,
      canvasWidth,
      canvasHeight,
      occupied
    );
    occupied.push([bx, by, boxW, boxH]);

    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 6);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, bx + padX, by + boxH / 2 + 0.5);
  }
  ctx.restore();
}

export interface SelectionReadoutOptions {
  strokeWidthPx?: number;
  accentColor?: string;
}

/**
 * Draws a live pixel-dimension pill (`W × H px`) for an interactive crop or redaction drag.
 * Kept out of `renderAnnotations` so it never appears in exported PNGs.
 */
export function renderSelectionReadout(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  region: CropPx,
  canvasWidth: number,
  canvasHeight: number,
  options: SelectionReadoutOptions = {}
): void {
  const [rx, ry, rw, rh] = region;
  if (rw < 2 || rh < 2 || canvasWidth < 1 || canvasHeight < 1) return;
  const strokeWidth = options.strokeWidthPx ?? computeAdaptiveStrokeWidth(canvasWidth, canvasHeight);
  const label = `${rw} × ${rh} px`;
  const fontSize = Math.max(12, Math.round(strokeWidth * 3.6));
  const padX = Math.max(8, Math.round(fontSize * 0.6));
  const boxH = Math.max(22, Math.round(fontSize * 1.75));
  const margin = 6;
  const gap = 6;

  ctx.save();
  ctx.font = `600 ${fontSize}px ui-monospace, Consolas, system-ui, sans-serif`;
  const boxW = Math.ceil(ctx.measureText(label).width + padX * 2);
  const bx = clamp(rx, margin, Math.max(margin, canvasWidth - margin - boxW));
  const above = ry - gap - boxH;
  const by =
    above >= margin
      ? above
      : clamp(ry + gap, margin, Math.max(margin, canvasHeight - margin - boxH));

  ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 6);
  ctx.fill();
  ctx.strokeStyle = options.accentColor ?? "#64e4ca";
  ctx.lineWidth = Math.max(1.5, strokeWidth * 0.45);
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, bx + padX, by + boxH / 2 + 0.5);
  ctx.restore();
}

export function getSelectionHandles(
  shapes: readonly EditableShape[],
  redactions: readonly EditableRedaction[],
  selectedShapeId?: string | null,
  selectedRedactionId?: string | null
): SelectionHandle[] {
  const boxHandles = (bx: number, by: number, bw: number, bh: number): SelectionHandle[] => [
    { id: "nw", x: bx, y: by, cursor: "nwse-resize" },
    { id: "n", x: bx + bw / 2, y: by, cursor: "ns-resize" },
    { id: "ne", x: bx + bw, y: by, cursor: "nesw-resize" },
    { id: "e", x: bx + bw, y: by + bh / 2, cursor: "ew-resize" },
    { id: "se", x: bx + bw, y: by + bh, cursor: "nwse-resize" },
    { id: "s", x: bx + bw / 2, y: by + bh, cursor: "ns-resize" },
    { id: "sw", x: bx, y: by + bh, cursor: "nesw-resize" },
    { id: "w", x: bx, y: by + bh / 2, cursor: "ew-resize" }
  ];

  if (selectedShapeId) {
    const shape = shapes.find((s) => s.id === selectedShapeId);
    if (!shape || shape.displayPointsPx.length === 0) return [];
    if (shape.kind === "rect" || shape.kind === "ellipse") {
      const [bx, by, bw, bh] = computeBBoxPx(shape.displayPointsPx);
      return boxHandles(bx, by, bw, bh);
    }
    if ((shape.kind === "arrow" || shape.kind === "line") && shape.displayPointsPx.length >= 2) {
      const start = shape.displayPointsPx[0]!;
      const end = shape.displayPointsPx[shape.displayPointsPx.length - 1]!;
      return [
        { id: "start", x: start[0], y: start[1], cursor: "grab" },
        { id: "end", x: end[0], y: end[1], cursor: "grab" }
      ];
    }
  }
  if (selectedRedactionId) {
    const red = redactions.find((r) => r.id === selectedRedactionId);
    if (red) {
      const [bx, by, bw, bh] = red.bboxPx;
      return boxHandles(bx, by, bw, bh);
    }
  }
  return [];
}

const REDACT_GLYPHS: Record<string, readonly number[]> = {
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04]
};

export function renderRedactions(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  strokeWidth: number,
  redactions: readonly EditableRedaction[],
  options: Pick<RenderOptions, "selectedRedactionId" | "showRedactionPattern"> = {}
): void {
  const showPattern = options.showRedactionPattern ?? true;
  for (const r of redactions) {
    const rx = Math.floor(r.bboxPx[0]);
    const ry = Math.floor(r.bboxPx[1]);
    const rw = Math.max(1, Math.ceil(r.bboxPx[2]));
    const rh = Math.max(1, Math.ceil(r.bboxPx[3]));
    ctx.save();
    ctx.fillStyle = "#0b0f19";
    ctx.fillRect(rx, ry, rw, rh);
    if (showPattern && rw >= 12 && rh >= 12) {
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(rx, ry, rw, 1);
      ctx.fillRect(rx, ry + rh - 1, rw, 1);
      ctx.fillRect(rx, ry, 1, rh);
      ctx.fillRect(rx + rw - 1, ry, 1, rh);

      const dot = 2;
      const period = 16;
      ctx.fillStyle = "#1b2537";
      for (let py = 2; py < rh - 2; py += 4) {
        for (let px = 2; px < rw - 2; px += 4) {
          if ((px + py) % period === 0) {
            ctx.fillRect(rx + px, ry + py, Math.min(dot, rw - 2 - px), Math.min(dot, rh - 2 - py));
          }
        }
      }

      const word = "REDACTED";
      const scale = rw >= 140 && rh >= 36 ? 2 : 1;
      const wordW = word.length * 6 * scale - scale;
      const wordH = 7 * scale;
      if (rw >= wordW + 12 && rh >= wordH + 10) {
        const startX = rx + Math.floor((rw - wordW) / 2);
        const startY = ry + Math.floor((rh - wordH) / 2);
        ctx.fillStyle = "#0b0f19";
        ctx.fillRect(startX - 3, startY - 2, wordW + 6, wordH + 4);
        ctx.fillStyle = "#94a3b8";
        for (let ci = 0; ci < word.length; ci++) {
          const rows = REDACT_GLYPHS[word[ci]!]!;
          const gx = startX + ci * 6 * scale;
          for (let row = 0; row < 7; row++) {
            const bits = rows[row]!;
            for (let col = 0; col < 5; col++) {
              if ((bits >> (4 - col)) & 1) {
                ctx.fillRect(gx + col * scale, startY + row * scale, scale, scale);
              }
            }
          }
        }
      }
    }
    if (options.selectedRedactionId === r.id) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = Math.max(2, strokeWidth * 0.7);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
    }
    ctx.restore();
  }
}

export function renderLoupe(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceOffset: [number, number],
  cursorPx: PointPx,
  rgb: [number, number, number],
  canvasWidth: number,
  canvasHeight: number
): void {
  if (canvasWidth < 120 || canvasHeight < 120) return;
  const grid = 9;
  const half = Math.floor(grid / 2);
  const cell = 11;
  const size = grid * cell;
  const labelH = 36;
  const pad = 16;
  const boxW = Math.max(size + 8, 138);
  const boxH = size + labelH + 10;

  let bx = cursorPx[0] + pad;
  let by = cursorPx[1] + pad;
  if (bx + boxW > canvasWidth - 6) bx = cursorPx[0] - pad - boxW;
  if (by + boxH > canvasHeight - 6) by = cursorPx[1] - pad - boxH;
  bx = clamp(bx, 6, Math.max(6, canvasWidth - boxW - 6));
  by = clamp(by, 6, Math.max(6, canvasHeight - boxH - 6));

  const imgX = bx + Math.floor((boxW - size) / 2);
  const imgY = by + 4;
  const srcX = Math.floor(sourceOffset[0] + cursorPx[0]) - half;
  const srcY = Math.floor(sourceOffset[1] + cursorPx[1]) - half;
  const hex =
    "#" +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();

  ctx.save();
  ctx.fillStyle = "rgba(15, 23, 42, 0.94)";
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 8);
  ctx.fill();
  ctx.strokeStyle = "#64e4ca";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  if (typeof ctx.rect === "function") ctx.rect(imgX, imgY, size, size);
  if (typeof ctx.clip === "function") ctx.clip();
  ctx.fillStyle = "#0b0f19";
  ctx.fillRect(imgX, imgY, size, size);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, srcX, srcY, grid, grid, imgX, imgY, size, size);
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 1;
  for (let i = 1; i < grid; i++) {
    ctx.beginPath();
    ctx.moveTo(imgX + i * cell, imgY);
    ctx.lineTo(imgX + i * cell, imgY + size);
    ctx.moveTo(imgX, imgY + i * cell);
    ctx.lineTo(imgX + size, imgY + i * cell);
    ctx.stroke();
  }
  ctx.strokeStyle = "#64e4ca";
  ctx.lineWidth = 2;
  ctx.strokeRect(imgX + half * cell, imgY + half * cell, cell, cell);
  ctx.restore();

  const textY = imgY + size + 13;
  ctx.fillStyle = hex;
  ctx.fillRect(bx + 8, textY - 6, 12, 12);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 8, textY - 6, 12, 12);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "600 11px ui-monospace, Consolas, system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`${hex} sRGB`, bx + 26, textY);
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(`${Math.round(cursorPx[0])}, ${Math.round(cursorPx[1])} px`, bx + 8, textY + 15);
  ctx.restore();
}

export function renderAnnotations(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  widthPx: number,
  heightPx: number,
  shapes: readonly EditableShape[],
  redactions: readonly EditableRedaction[],
  options: RenderOptions = {}
): void {
  const strokeWidth =
    options.strokeWidthPx ?? computeAdaptiveStrokeWidth(widthPx, heightPx);
  const renderMemoLabels = options.renderMemoLabels ?? true;
  const haloWidth = Math.max(2, strokeWidth * 0.8);

  renderRedactions(ctx, strokeWidth, redactions, options);

  const badges: Array<{ anchor: PointPx; shape: EditableShape; color: string }> = [];
  for (const shape of shapes) {
    const pts = shape.displayPointsPx;
    if (pts.length < 1) continue;
    if (shape.kind !== "point" && pts.length < 2) continue;
    const color = SEMANTIC_COLORS[shape.semantic];
    const isSelected = options.selectedShapeId === shape.id;
    const mainWidth = isSelected ? strokeWidth * 1.35 : strokeWidth;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (shape.kind === "point") {
      const [px, py] = pts[0]!;
      const r = Math.max(6, strokeWidth * 2);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(11, 15, 25, 0.85)";
      ctx.lineWidth = mainWidth + haloWidth;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = mainWidth;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2.5, strokeWidth * 0.7), 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.restore();
      badges.push({ anchor: [px + r + 8, py - r - 6], shape, color });
      continue;
    }

    if (shape.kind === "rect") {
      const [bx, by, bw, bh] = computeBBoxPx(pts);
      ctx.fillStyle = `${color}1f`;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = "rgba(11, 15, 25, 0.82)";
      ctx.lineWidth = mainWidth + haloWidth;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.strokeStyle = color;
      ctx.lineWidth = mainWidth;
      ctx.strokeRect(bx, by, bw, bh);
    } else if (shape.kind === "ellipse") {
      const [bx, by, bw, bh] = computeBBoxPx(pts);
      ctx.beginPath();
      ctx.ellipse(bx + bw / 2, by + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2);
      ctx.fillStyle = `${color}1f`;
      ctx.fill();
      ctx.strokeStyle = "rgba(11, 15, 25, 0.82)";
      ctx.lineWidth = mainWidth + haloWidth;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = mainWidth;
      ctx.stroke();
    } else if (shape.kind === "lasso") {
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i]![0], pts[i]![1]);
      }
      ctx.closePath();
      ctx.fillStyle = `${color}24`;
      ctx.fill();
      ctx.strokeStyle = "rgba(11, 15, 25, 0.82)";
      ctx.lineWidth = mainWidth + haloWidth;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = mainWidth;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i]![0], pts[i]![1]);
      }
      ctx.strokeStyle = "rgba(11, 15, 25, 0.82)";
      ctx.lineWidth = mainWidth + haloWidth;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = mainWidth;
      ctx.stroke();
      if (shape.kind === "arrow") {
        drawArrowHead(ctx, pts, mainWidth, color);
      }
    }
    ctx.restore();

    const anchor =
      shape.kind === "arrow" || shape.kind === "line"
        ? strokeBadgeAnchor(pts, badgeRadius(strokeWidth), heightPx)
        : (() => {
            const [bx, by] = computeBBoxPx(pts);
            return [bx, by] as PointPx;
          })();
    badges.push({ anchor, shape, color });
  }

  const occupied: Rect[] = [];
  for (const { anchor, shape, color } of badges) {
    drawBadgeAndMemo(
      ctx,
      anchor[0],
      anchor[1],
      shape.n,
      color,
      shape.memo,
      strokeWidth,
      widthPx,
      heightPx,
      renderMemoLabels,
      occupied
    );
  }

  if (options.showHandles) {
    const handles = getSelectionHandles(
      shapes,
      redactions,
      options.selectedShapeId,
      options.selectedRedactionId
    );
    const hr = Math.max(5, strokeWidth * 1.6);
    for (const h of handles) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(h.x, h.y, hr, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = Math.max(2, strokeWidth * 0.55);
      ctx.strokeStyle = "#0ea5e9";
      ctx.stroke();
      ctx.restore();
    }
  }
}

export function renderExportCanvas(
  source: CanvasImageSource,
  cropPx: CropPx,
  exportPx: ExportPx,
  shapes: readonly EditableShape[],
  redactions: readonly EditableRedaction[],
  options: Pick<RenderOptions, "renderMemoLabels" | "showRedactionPattern"> = {},
  createCanvas: (w: number, h: number) => OffscreenCanvas | HTMLCanvasElement = (w, h) => {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
): OffscreenCanvas | HTMLCanvasElement {
  const [cx, cy, cw, ch] = cropPx;
  const [ew, eh] = exportPx;
  const rawCanvas = createCanvas(cw, ch);
  const rawCtx = rawCanvas.getContext("2d") as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D;
  rawCtx.drawImage(source, cx, cy, cw, ch, 0, 0, cw, ch);
  renderRedactions(rawCtx, computeAdaptiveStrokeWidth(cw, ch), redactions, {
    showRedactionPattern: false
  });

  if (ew === cw && eh === ch) {
    renderAnnotations(rawCtx, cw, ch, shapes, redactions, {
      renderMemoLabels: options.renderMemoLabels,
      showRedactionPattern: options.showRedactionPattern,
      showHandles: false
    });
    return rawCanvas;
  }

  const outCanvas = createCanvas(ew, eh);
  const outCtx = outCanvas.getContext("2d") as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D;
  outCtx.imageSmoothingEnabled = true;
  if ("imageSmoothingQuality" in outCtx) {
    outCtx.imageSmoothingQuality = "high";
  }
  outCtx.drawImage(rawCanvas as CanvasImageSource, 0, 0, cw, ch, 0, 0, ew, eh);

  const sx = ew / cw;
  const sy = eh / ch;
  const scaledShapes: EditableShape[] = shapes.map((s) => ({
    ...s,
    displayPointsPx: s.displayPointsPx.map(([px, py]) => [px * sx, py * sy] as PointPx)
  }));
  const scaledRedactions: EditableRedaction[] = redactions.map((r) => {
    const x0 = Math.max(0, Math.floor(r.bboxPx[0] * sx));
    const y0 = Math.max(0, Math.floor(r.bboxPx[1] * sy));
    const x1 = Math.min(ew, Math.ceil((r.bboxPx[0] + r.bboxPx[2]) * sx));
    const y1 = Math.min(eh, Math.ceil((r.bboxPx[1] + r.bboxPx[3]) * sy));
    return {
      ...r,
      bboxPx: [x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)]
    };
  });
  renderAnnotations(outCtx, ew, eh, scaledShapes, scaledRedactions, {
    renderMemoLabels: options.renderMemoLabels,
    showRedactionPattern: options.showRedactionPattern,
    showHandles: false
  });
  return outCanvas;
}

export async function exportOffscreenPngBlob(
  canvas: OffscreenCanvas
): Promise<Blob> {
  return canvas.convertToBlob({ type: "image/png" });
}
