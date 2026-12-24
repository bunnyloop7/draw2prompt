import type { PointPx, RawPoint, ShapeKind } from "../types.js";
import {
  computeBBoxPx,
  computeSignedTurnDegrees,
  pathLengthPx,
  polygonAreaPx,
  rdpSimplify
} from "./math.js";

export interface ClassificationResult {
  ignored: boolean;
  kind: ShapeKind;
  displayPointsPx: PointPx[];
}

function maxDeviationFromLine(points: readonly PointPx[]): number {
  if (points.length < 3) return 0;
  const a = points[0]!;
  const b = points[points.length - 1]!;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return 0;
  let maxDev = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const dist = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (dist > maxDev) maxDev = dist;
  }
  return maxDev;
}

function isRectLike(
  points: readonly PointPx[],
  bbox: [number, number, number, number],
  area: number
): boolean {
  const [bx, by, bw, bh] = bbox;
  const bboxArea = bw * bh;
  if (bboxArea < 1e-3) return false;
  // An ellipse fills pi/4 (~0.7854) of its bbox; rectangles fill significantly more.
  const fillRatio = area / bboxArea;
  if (fillRatio < 0.85 || fillRatio > 1.05) return false;

  // Check distance of every point to the nearest edge of the bounding box
  const diag = Math.hypot(bw, bh);
  let meanEdgeDist = 0;
  for (const [x, y] of points) {
    const dLeft = Math.abs(x - bx);
    const dRight = Math.abs(x - (bx + bw));
    const dTop = Math.abs(y - by);
    const dBottom = Math.abs(y - (by + bh));
    meanEdgeDist += Math.min(dLeft, dRight, dTop, dBottom);
  }
  meanEdgeDist /= points.length;
  return meanEdgeDist / diag < 0.045;
}

function isEllipseLike(
  points: readonly PointPx[],
  bbox: [number, number, number, number],
  area: number
): boolean {
  const [bx, by, bw, bh] = bbox;
  const rx = bw / 2;
  const ry = bh / 2;
  const bboxArea = bw * bh;
  if (rx < 4 || ry < 4 || bboxArea < 1e-3) return false;

  const expectedEllipseFill = Math.PI / 4; // ~0.7854
  const fillRatio = area / bboxArea;
  if (Math.abs(fillRatio - expectedEllipseFill) > 0.14) return false;

  const cx = bx + rx;
  const cy = by + ry;
  let meanRadiusErr = 0;
  for (const [x, y] of points) {
    const r = Math.hypot((x - cx) / rx, (y - cy) / ry);
    meanRadiusErr += Math.abs(r - 1);
  }
  meanRadiusErr /= points.length;
  return meanRadiusErr < 0.14;
}

function rectCornerPoints(bbox: [number, number, number, number]): PointPx[] {
  const [x, y, w, h] = bbox;
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h]
  ];
}

function ellipseSamplePoints(
  bbox: [number, number, number, number],
  segments = 32
): PointPx[] {
  const [x, y, w, h] = bbox;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const pts: PointPx[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    pts.push([cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry]);
  }
  return pts;
}

/**
 * Classifies a raw user stroke (physical pixels relative to crop_px) into
 * arrow, rect, ellipse, or lasso. Micro-strokes (< 8 logical px) are ignored.
 * Nearly-closed rotational curves default to arrow to prevent losing direction.
 */
export function classifyStroke(
  rawPoints: readonly RawPoint[],
  scaleFactor: number | null = 1
): ClassificationResult {
  const scale = scaleFactor && scaleFactor > 0 ? scaleFactor : 1;
  const pts: PointPx[] = rawPoints.map((p) => [p.x, p.y]);
  if (pts.length < 2) {
    return { ignored: true, kind: "arrow", displayPointsPx: pts };
  }

  const lengthPx = pathLengthPx(pts);
  const lengthLogical = lengthPx / scale;
  if (lengthLogical < 8) {
    return { ignored: true, kind: "arrow", displayPointsPx: pts };
  }

  const start = pts[0]!;
  const end = pts[pts.length - 1]!;
  const gapPx = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const gapLogical = gapPx / scale;

  const bbox = computeBBoxPx(pts);
  const diagLogical = Math.hypot(bbox[2], bbox[3]) / scale;

  // Straight line -> straight arrow
  const maxDev = maxDeviationFromLine(pts);
  if (gapLogical > 8 && maxDev / lengthPx < 0.04) {
    return {
      ignored: false,
      kind: "arrow",
      displayPointsPx: [start, end]
    };
  }

  // Closed shape test
  const closeThresholdLogical = Math.max(16, 0.12 * diagLogical);
  const absTurnDeg = Math.abs(computeSignedTurnDegrees(pts));
  const areaPx = polygonAreaPx(pts);
  const bboxAreaPx = bbox[2] * bbox[3];
  const areaRatio = bboxAreaPx > 0 ? areaPx / bboxAreaPx : 0;

  const isClosed =
    gapLogical <= closeThresholdLogical &&
    absTurnDeg >= 270 &&
    areaRatio >= 0.3 &&
    diagLogical >= 14;

  if (isClosed) {
    if (isRectLike(pts, bbox, areaPx)) {
      return {
        ignored: false,
        kind: "rect",
        displayPointsPx: rectCornerPoints(bbox)
      };
    }
    if (isEllipseLike(pts, bbox, areaPx)) {
      return {
        ignored: false,
        kind: "ellipse",
        displayPointsPx: ellipseSamplePoints(bbox)
      };
    }
    return {
      ignored: false,
      kind: "lasso",
      displayPointsPx: rdpSimplify(pts, 1.5 * scale, 64)
    };
  }

  // Default open path (including nearly-closed curved rotation arrows) -> arrow
  return {
    ignored: false,
    kind: "arrow",
    displayPointsPx: rdpSimplify(pts, 1.5 * scale, 64)
  };
}

export function rebuildPointsForKind(
  rawPoints: readonly RawPoint[],
  kind: ShapeKind,
  scaleFactor: number | null = 1
): PointPx[] {
  const scale = scaleFactor && scaleFactor > 0 ? scaleFactor : 1;
  const pts: PointPx[] = rawPoints.map((p) => [p.x, p.y]);
  if (pts.length < 2) return pts;
  const bbox = computeBBoxPx(pts);
  switch (kind) {
    case "point": {
      const [bx, by, bw, bh] = bbox;
      return [[bx + bw / 2, by + bh / 2]];
    }
    case "rect":
      return rectCornerPoints(bbox);
    case "ellipse":
      return ellipseSamplePoints(bbox);
    case "lasso":
      return rdpSimplify(pts, 1.5 * scale, 64);
    case "line":
    case "arrow": {
      const lengthPx = pathLengthPx(pts);
      const maxDev = maxDeviationFromLine(pts);
      const start = pts[0]!;
      const end = pts[pts.length - 1]!;
      if (lengthPx > 0 && maxDev / lengthPx < 0.04 && Math.hypot(end[0] - start[0], end[1] - start[1]) > 8 * scale) {
        return [start, end];
      }
      return rdpSimplify(pts, 1.5 * scale, 64);
    }
  }
}
