import type {
  ArrowMetrics,
  BBoxPct,
  CropPx,
  Direction8,
  GridCell,
  PointPct,
  PointPx,
  RotationDir
} from "../types.js";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function pxToPct(pt: PointPx, crop: CropPx): PointPct {
  const [, , w, h] = crop;
  const x = clamp((pt[0] / w) * 100, 0, 100);
  const y = clamp((pt[1] / h) * 100, 0, 100);
  return [roundTo(x, 2), roundTo(y, 2)];
}

export function pctToPx(pt: PointPct, crop: CropPx): PointPx {
  const [, , w, h] = crop;
  return [(pt[0] / 100) * w, (pt[1] / 100) * h];
}

export function computeBBoxPx(
  points: readonly PointPx[]
): [number, number, number, number] {
  if (points.length === 0) return [0, 0, 0, 0];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, Math.max(0, maxX - minX), Math.max(0, maxY - minY)];
}

export function bboxPxToPct(
  bboxPx: [number, number, number, number],
  crop: CropPx
): BBoxPct {
  const [, , cw, ch] = crop;
  const x1 = clamp((bboxPx[0] / cw) * 100, 0, 100);
  const y1 = clamp((bboxPx[1] / ch) * 100, 0, 100);
  const x2 = clamp(((bboxPx[0] + bboxPx[2]) / cw) * 100, 0, 100);
  const y2 = clamp(((bboxPx[1] + bboxPx[3]) / ch) * 100, 0, 100);
  return [
    roundTo(x1, 2),
    roundTo(y1, 2),
    roundTo(Math.max(0, x2 - x1), 2),
    roundTo(Math.max(0, y2 - y1), 2)
  ];
}

export function computeGridCell(bbox: BBoxPct): GridCell {
  const cx = bbox[0] + bbox[2] / 2;
  const cy = bbox[1] + bbox[3] / 2;
  const col = cx < 33.3333 ? 0 : cx < 66.6667 ? 1 : 2;
  const row = cy < 33.3333 ? 0 : cy < 66.6667 ? 1 : 2;
  const rows: readonly ["top", "middle", "bottom"] = ["top", "middle", "bottom"];
  const cols: readonly ["left", "center", "right"] = ["left", "center", "right"];
  if (row === 1 && col === 1) return "center";
  return `${rows[row]!}-${cols[col]!}` as GridCell;
}

export function angleToDirection8(angleDeg: number): Direction8 {
  const normalized = ((angleDeg % 360) + 360) % 360;
  const idx = Math.floor(((normalized + 22.5) % 360) / 45);
  const dirs: readonly Direction8[] = [
    "right",
    "down-right",
    "down",
    "down-left",
    "left",
    "up-left",
    "up",
    "up-right"
  ];
  return dirs[idx] ?? "right";
}

export function computeSignedTurnDegrees(points: readonly PointPx[]): number {
  if (points.length < 3) return 0;
  let total = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p0 = points[i - 1]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const v1x = p1[0] - p0[0];
    const v1y = p1[1] - p0[1];
    const v2x = p2[0] - p1[0];
    const v2y = p2[1] - p1[1];
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-3 || len2 < 1e-3) continue;
    const cross = v1x * v2y - v1y * v2x;
    const dot = v1x * v2x + v1y * v2y;
    total += Math.atan2(cross, dot);
  }
  return (total * 180) / Math.PI;
}

export function computeRotationDir(points: readonly PointPx[]): RotationDir {
  const signedTurn = computeSignedTurnDegrees(points);
  if (Math.abs(signedTurn) < 150) return null;
  // Screen Y-down coordinates: positive cross product = clockwise visually
  return signedTurn > 0 ? "cw" : "ccw";
}

export function computeArrowMetrics(
  pointsPx: readonly PointPx[],
  crop: CropPx
): ArrowMetrics {
  const startPx = pointsPx[0] ?? [0, 0];
  const endPx = pointsPx[pointsPx.length - 1] ?? startPx;
  const dx = endPx[0] - startPx[0];
  const dy = endPx[1] - startPx[1];
  const distPx = Math.hypot(dx, dy);
  const diagPx = Math.hypot(crop[2], crop[3]);

  let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (angleDeg < 0) angleDeg += 360;
  angleDeg = roundTo(angleDeg, 2);
  if (angleDeg >= 360) angleDeg = 0;

  return {
    start: pxToPct(startPx, crop),
    end: pxToPct(endPx, crop),
    angle_deg: angleDeg,
    direction_8: angleToDirection8(angleDeg),
    length_ratio: diagPx > 0 ? roundTo(distPx / diagPx, 4) : 0,
    rotation_dir: computeRotationDir(pointsPx)
  };
}

export function pathLengthPx(points: readonly PointPx[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

export function polygonAreaPx(points: readonly PointPx[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

function pointToSegmentDist(p: PointPx, a: PointPx, b: PointPx): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq, 0, 1);
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdpPass(points: readonly PointPx[], epsilon: number): PointPx[] {
  if (points.length <= 2) return [...points];
  const first = points[0]!;
  const last = points[points.length - 1]!;
  let maxDist = -1;
  let maxIdx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = pointToSegmentDist(points[i]!, first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpPass(points.slice(0, maxIdx + 1), epsilon);
    const right = rdpPass(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

export function rdpSimplify(
  points: readonly PointPx[],
  initialEpsilon = 1.5,
  maxPoints = 64
): PointPx[] {
  if (points.length <= 2) {
    if (points.length === 1) return [points[0]!, points[0]!];
    return [...points];
  }
  let epsilon = initialEpsilon;
  let simplified = rdpPass(points, epsilon);
  let guard = 0;
  while (simplified.length > maxPoints && guard < 20) {
    epsilon *= 1.6;
    simplified = rdpPass(points, epsilon);
    guard++;
  }
  if (simplified.length > maxPoints) {
    const step = (simplified.length - 1) / (maxPoints - 1);
    const resampled: PointPx[] = [];
    for (let i = 0; i < maxPoints; i++) {
      resampled.push(simplified[Math.round(i * step)]!);
    }
    return resampled;
  }
  return simplified;
}
