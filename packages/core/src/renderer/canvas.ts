import type {
  CropPx,
  EditableRedaction,
  EditableShape,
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
  composition: "#8b5cf6"
};

export interface RenderOptions {
  /** Render per-shape short memo labels directly onto the image (default: true). */
  renderMemoLabels?: boolean;
  /** Optional selected shape ID for subtle highlight in interactive view. */
  selectedShapeId?: string | null;
  /** Optional selected redaction ID for subtle highlight in interactive view. */
  selectedRedactionId?: string | null;
  /** Render global memo footer pill on exported image (default: false). */
  globalMemo?: string | null;
  /** Override base stroke width in output physical pixels. */
  strokeWidthPx?: number;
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
  ctx.fillStyle = color;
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
  const radius = Math.max(12, strokeWidth * 3.2);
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

/**
 * Canonical single renderer shared by live canvas display and offscreen PNG export.
 * Bakes opaque redactions first so redacted pixels are completely covered.
 */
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

  // 1. Opaque redactions baked directly over underlying image pixels
  for (const r of redactions) {
    const [rx, ry, rw, rh] = r.bboxPx;
    ctx.save();
    ctx.fillStyle = "#0b0f19";
    ctx.fillRect(rx, ry, rw, rh);
    if (options.selectedRedactionId === r.id) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = Math.max(2, strokeWidth * 0.7);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
    }
    ctx.restore();
  }

  // 2. Shapes (drawn before badges/memos so later strokes never cover earlier labels)
  const badges: Array<{ anchor: PointPx; shape: EditableShape; color: string }> = [];
  for (const shape of shapes) {
    const pts = shape.displayPointsPx;
    if (pts.length < 2) continue;
    const color = SEMANTIC_COLORS[shape.semantic];
    const isSelected = options.selectedShapeId === shape.id;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isSelected ? strokeWidth * 1.35 : strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (shape.kind === "rect") {
      const [bx, by, bw, bh] = computeBBoxPx(pts);
      ctx.fillStyle = `${color}1f`;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
    } else if (shape.kind === "ellipse") {
      const [bx, by, bw, bh] = computeBBoxPx(pts);
      ctx.beginPath();
      ctx.ellipse(bx + bw / 2, by + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2);
      ctx.fillStyle = `${color}1f`;
      ctx.fill();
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
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0]![0], pts[0]![1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i]![0], pts[i]![1]);
      }
      ctx.stroke();
      if (shape.kind === "arrow") {
        drawArrowHead(ctx, pts, strokeWidth, color);
      }
    }
    ctx.restore();

    const anchor =
      shape.kind === "arrow" || shape.kind === "line"
        ? pts[0]!
        : (() => {
            const [bx, by] = computeBBoxPx(pts);
            return [bx, by] as PointPx;
          })();
    badges.push({ anchor, shape, color });
  }

  // 3. Number badges + optional memo labels placed into non-overlapping slots within bounds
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
}

export async function exportOffscreenPngBlob(
  canvas: OffscreenCanvas
): Promise<Blob> {
  return canvas.convertToBlob({ type: "image/png" });
}
