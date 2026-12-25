import type { BBoxPct, GeometryDocument, GeometryShape, PointPct, ShapeKind } from "../types.js";
import { targetsAtPoint, type LinkTarget } from "../geometry/links.js";
import { pctToPx, polygonAreaPx } from "../geometry/math.js";

export type AmbiguityId =
  | "arrow_no_intent"
  | "region_no_action"
  | "motion_no_subject"
  | "fixed_moved"
  | "target_tie"
  | "hidden_target";

export const AMBIGUITY_IDS: readonly AmbiguityId[] = [
  "arrow_no_intent",
  "region_no_action",
  "motion_no_subject",
  "fixed_moved",
  "target_tie",
  "hidden_target"
];

export interface Ambiguity {
  id: AmbiguityId;
  shapeNumbers: number[];
}

export const TARGET_TIE_AREA_RATIO = 1.25;
export const HIDDEN_TARGET_COVERAGE = 0.8;

const EPSILON = 1e-9;
const REGION_KINDS: ReadonlySet<ShapeKind> = new Set(["rect", "ellipse", "lasso"]);

function isRegionOrPin(shape: GeometryShape): boolean {
  return REGION_KINDS.has(shape.kind) || shape.kind === "point";
}

function clipToBox(poly: readonly PointPct[], [bx, by, bw, bh]: BBoxPct): PointPct[] {
  const edges: [(p: PointPct) => number, number, number][] = [
    [(p) => p[0], bx, 1],
    [(p) => p[0], bx + bw, -1],
    [(p) => p[1], by, 1],
    [(p) => p[1], by + bh, -1]
  ];
  let out: PointPct[] = [...poly];
  for (const [axis, limit, sign] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i]!;
      const prev = input[(i + input.length - 1) % input.length]!;
      const dCur = (axis(cur) - limit) * sign;
      const dPrev = (axis(prev) - limit) * sign;
      if ((dCur >= 0) !== (dPrev >= 0)) {
        const t = dPrev / (dPrev - dCur);
        out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
      if (dCur >= 0) out.push(cur);
    }
    if (out.length === 0) break;
  }
  return out;
}

function coveredFraction(shape: GeometryShape, box: BBoxPct): number {
  if (shape.kind === "point") {
    const pt = shape.points[0];
    if (!pt) return 0;
    const [bx, by, bw, bh] = box;
    return pt[0] > bx && pt[0] < bx + bw && pt[1] > by && pt[1] < by + bh ? 1 : 0;
  }
  const area = polygonAreaPx(shape.points);
  if (area <= 0) return 0;
  return polygonAreaPx(clipToBox(shape.points, box)) / area;
}

function linkedByConnector(doc: GeometryDocument, id: string): boolean {
  return doc.shapes.some(
    (s) => (s.kind === "arrow" || s.kind === "line") && (s.from_ids.includes(id) || s.to_ids.includes(id))
  );
}

function tiedStartTargets(doc: GeometryDocument, shape: GeometryShape): number[] | null {
  if (shape.kind !== "arrow" && shape.kind !== "line") return null;
  if (shape.target_source !== "auto" || shape.from_ids.length === 0) return null;
  const start = shape.points[0];
  if (!start) return null;
  const crop = doc.frame.crop_px;
  const scale = doc.frame.scale_factor && doc.frame.scale_factor > 0 ? doc.frame.scale_factor : 1;
  const candidates: LinkTarget[] = doc.shapes
    .filter((s) => s.id !== shape.id)
    .map((s) => ({ id: s.id, kind: s.kind, displayPointsPx: s.points.map((pt) => pctToPx(pt, crop)) }));
  const hits = targetsAtPoint(pctToPx(start, crop), candidates, 12 * scale);
  if (hits.length < 2 || !REGION_KINDS.has(hits[0]!.kind)) return null;
  const limit = hits[0]!.area * TARGET_TIE_AREA_RATIO * (1 + EPSILON);
  if (hits[1]!.area > limit) return null;
  const tied = new Set(hits.filter((h) => h.area <= limit).map((h) => h.id));
  return doc.shapes.filter((s) => tied.has(s.id)).map((s) => s.n);
}

export function collectAmbiguities(doc: GeometryDocument): Ambiguity[] {
  const byId = new Map(doc.shapes.map((s) => [s.id, s]));
  const out: Ambiguity[] = [];
  const add = (id: AmbiguityId, shapeNumbers: number[]) => out.push({ id, shapeNumbers });

  for (const s of doc.shapes) {
    if (s.kind === "arrow" && s.semantic === "unspecified" && !s.memo) add("arrow_no_intent", [s.n]);
  }
  if (!doc.global_memo) {
    for (const s of doc.shapes) {
      if (isRegionOrPin(s) && (s.semantic === "unspecified" || s.semantic === "target") &&
        !s.memo && !linkedByConnector(doc, s.id)) add("region_no_action", [s.n]);
    }
  }
  for (const s of doc.shapes) {
    if (s.kind === "arrow" && s.semantic === "subject_motion" && s.from_ids.length === 0 && !s.memo) {
      add("motion_no_subject", [s.n]);
    }
  }
  for (const s of doc.shapes) {
    if (s.kind !== "arrow" || s.semantic !== "subject_motion") continue;
    const fixed = s.from_ids.map((id) => byId.get(id)).filter((t) => t?.semantic === "keep_fixed");
    if (fixed.length > 0) add("fixed_moved", [s.n, ...fixed.map((t) => t!.n)]);
  }
  for (const s of doc.shapes) {
    const tied = tiedStartTargets(doc, s);
    if (tied) add("target_tie", [s.n, ...tied]);
  }
  for (const s of doc.shapes) {
    if (!isRegionOrPin(s)) continue;
    if (doc.redactions.some((r) => coveredFraction(s, r.bbox) >= HIDDEN_TARGET_COVERAGE - EPSILON)) {
      add("hidden_target", [s.n]);
    }
  }
  return out;
}
