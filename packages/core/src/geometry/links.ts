import type { EditableShape, PointPx, ShapeKind } from "../types.js";
import { clamp, computeBBoxPx, polygonAreaPx } from "./math.js";

const TARGET_KINDS: ReadonlySet<ShapeKind> = new Set([
  "rect",
  "ellipse",
  "lasso",
  "point"
]);

function pointInPolygon(pt: PointPx, poly: readonly PointPx[]): boolean {
  let inside = false;
  const [x, y] = pt;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0];
    const yi = poly[i]![1];
    const xj = poly[j]![0];
    const yj = poly[j]![1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistToPolygonEdges(pt: PointPx, poly: readonly PointPx[]): number {
  let minD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    let d: number;
    if (lenSq < 1e-9) {
      d = Math.hypot(pt[0] - a[0], pt[1] - a[1]);
    } else {
      const t = clamp(((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq, 0, 1);
      d = Math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy));
    }
    if (d < minD) minD = d;
  }
  return minD;
}

export type LinkTarget = Pick<EditableShape, "id" | "kind" | "displayPointsPx">;

function shapeAreaPx(shape: LinkTarget): number {
  if (shape.kind === "point") return 0;
  if (shape.kind === "rect") {
    const [, , w, h] = computeBBoxPx(shape.displayPointsPx);
    return w * h;
  }
  if (shape.kind === "ellipse") {
    const [, , w, h] = computeBBoxPx(shape.displayPointsPx);
    return (Math.PI / 4) * w * h;
  }
  return polygonAreaPx(shape.displayPointsPx);
}

function pointMatchesTarget(
  pt: PointPx,
  target: LinkTarget,
  marginPx: number
): boolean {
  const poly = target.displayPointsPx;
  if (target.kind === "point") {
    const center = poly[0];
    if (!center) return false;
    return Math.hypot(pt[0] - center[0], pt[1] - center[1]) <= marginPx;
  }
  if (poly.length < 3) return false;
  if (pointInPolygon(pt, poly)) return true;
  return minDistToPolygonEdges(pt, poly) <= marginPx;
}

export function targetsAtPoint(
  pt: PointPx,
  candidates: readonly LinkTarget[],
  marginPx: number
): { id: string; kind: ShapeKind; area: number }[] {
  return candidates
    .filter((cand) => TARGET_KINDS.has(cand.kind) && pointMatchesTarget(pt, cand, marginPx))
    .map((cand) => ({ id: cand.id, kind: cand.kind, area: shapeAreaPx(cand) }))
    .sort((a, b) => a.area - b.area);
}

function findSmallestTargetAtPoint(
  pt: PointPx,
  candidates: readonly EditableShape[],
  marginPx: number
): string | null {
  let bestId: string | null = null;
  let bestArea = Infinity;
  for (const cand of candidates) {
    if (!TARGET_KINDS.has(cand.kind)) continue;
    if (!pointMatchesTarget(pt, cand, marginPx)) continue;
    const area = shapeAreaPx(cand);
    if (area < bestArea) {
      bestArea = area;
      bestId = cand.id;
    }
  }
  return bestId;
}

/**
 * Automatically links an arrow/line's start (from_ids) and end (to_ids) to the
 * smallest-area closed shape containing or within 12 logical px of each endpoint.
 */
export function computeAutoTargetLinks(
  shape: EditableShape,
  allShapes: readonly EditableShape[],
  scaleFactor: number | null = 1
): { fromIds: string[]; toIds: string[] } {
  if (shape.kind !== "arrow" && shape.kind !== "line") {
    return { fromIds: [], toIds: [] };
  }
  if (shape.displayPointsPx.length < 2) {
    return { fromIds: [], toIds: [] };
  }
  const scale = scaleFactor && scaleFactor > 0 ? scaleFactor : 1;
  const marginPx = 12 * scale;
  const candidates = allShapes.filter((s) => s.id !== shape.id);

  const start = shape.displayPointsPx[0]!;
  const end = shape.displayPointsPx[shape.displayPointsPx.length - 1]!;

  const fromMatch = findSmallestTargetAtPoint(start, candidates, marginPx);
  const toMatch = findSmallestTargetAtPoint(end, candidates, marginPx);

  return {
    fromIds: fromMatch ? [fromMatch] : [],
    toIds: toMatch && toMatch !== fromMatch ? [toMatch] : []
  };
}

/** Removes any dangling target IDs after shape deletion. */
export function pruneDanglingLinks(shapes: EditableShape[]): EditableShape[] {
  const validIds = new Set(shapes.map((s) => s.id));
  return shapes.map((s) => {
    const nextFrom = s.fromIds.filter((id) => validIds.has(id) && id !== s.id);
    const nextTo = s.toIds.filter((id) => validIds.has(id) && id !== s.id);
    if (nextFrom.length === s.fromIds.length && nextTo.length === s.toIds.length) {
      return s;
    }
    return { ...s, fromIds: nextFrom, toIds: nextTo };
  });
}
