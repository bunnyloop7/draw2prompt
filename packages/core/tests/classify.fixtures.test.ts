import { describe, expect, it } from "vitest";
import {
  classifyStroke,
  computeArrowMetrics,
  rebuildPointsForKind,
  type Direction8,
  type RawPoint
} from "../src/index.js";

function linePoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  steps = 20
): RawPoint[] {
  const pts: RawPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
  }
  return pts;
}

function rectStroke(x: number, y: number, w: number, h: number, jitter = 0): RawPoint[] {
  const pts: RawPoint[] = [];
  const pushEdge = (x1: number, y1: number, x2: number, y2: number, n = 12) => {
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const j = jitter * Math.sin(i * 1.7);
      pts.push({ x: x1 + (x2 - x1) * t + j, y: y1 + (y2 - y1) * t - j });
    }
  };
  pushEdge(x, y, x + w, y);
  pushEdge(x + w, y, x + w, y + h);
  pushEdge(x + w, y + h, x, y + h);
  pushEdge(x, y + h, x, y);
  pts.push({ x: x + 2, y: y + 1 });
  return pts;
}

function ellipseStroke(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startDeg = 0,
  sweepDeg = 360,
  steps = 48,
  jitter = 0
): RawPoint[] {
  const pts: RawPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const deg = startDeg + (sweepDeg * i) / steps;
    const rad = (deg * Math.PI) / 180;
    const rScale = 1 + jitter * Math.sin(i * 1.3);
    pts.push({
      x: cx + Math.cos(rad) * rx * rScale,
      y: cy + Math.sin(rad) * ry * rScale
    });
  }
  return pts;
}

function lShapeLasso(x: number, y: number, size: number): RawPoint[] {
  const verts: [number, number][] = [
    [x, y],
    [x + size * 0.4, y],
    [x + size * 0.4, y + size * 0.6],
    [x + size, y + size * 0.6],
    [x + size, y + size],
    [x, y + size],
    [x + 2, y + 2]
  ];
  const pts: RawPoint[] = [];
  for (let i = 0; i < verts.length - 1; i++) {
    const a = verts[i]!;
    const b = verts[i + 1]!;
    for (let s = 0; s < 10; s++) {
      const t = s / 10;
      pts.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t });
    }
  }
  pts.push({ x: x + 2, y: y + 2 });
  return pts;
}

describe("classifyStroke 50+ deterministic fixture suite", () => {
  // 1-6: Micro-strokes ignored at 1x, 1.5x, 2x DPI
  it.each([
    [1, 3],
    [1, 6],
    [1.5, 9],
    [1.5, 11],
    [2, 12],
    [2, 15]
  ])("ignores micro-stroke at scale=%s lengthPx=%s", (scale, len) => {
    const res = classifyStroke(linePoints(100, 100, 100 + len, 100, 4), scale);
    expect(res.ignored).toBe(true);
  });

  // 7-22: 8 directions x 2 aspect ratios (16:9 landscape & 9:16 portrait)
  const dirCases: Array<[Direction8, number, number]> = [
    ["right", 200, 0],
    ["down-right", 160, 160],
    ["down", 0, 200],
    ["down-left", -160, 160],
    ["left", -200, 0],
    ["up-left", -160, -160],
    ["up", 0, -200],
    ["up-right", 160, -160]
  ];

  const crops: Array<[string, [number, number, number, number]]> = [
    ["16:9", [0, 0, 1920, 1080]],
    ["9:16", [0, 0, 1080, 1920]]
  ];

  for (const [aspectName, crop] of crops) {
    it.each(dirCases)(
      `classifies straight arrow (%s) accurately on ${aspectName} crop`,
      (expectedDir, dx, dy) => {
        const raw = linePoints(500, 500, 500 + dx, 500 + dy);
        const res = classifyStroke(raw, 1);
        expect(res.ignored).toBe(false);
        expect(res.kind).toBe("arrow");
        const metrics = computeArrowMetrics(res.displayPointsPx, crop);
        expect(metrics.direction_8).toBe(expectedDir);
        expect(metrics.rotation_dir).toBeNull();
      }
    );
  }

  // 23-30: Curved open arrows (C-curves, S-curves, arcs)
  it.each([
    ["cw-arc-180", 0, 180, "cw"],
    ["cw-arc-240", 20, 240, "cw"],
    ["cw-nearly-closed-300", 0, 300, "cw"],
    ["ccw-arc-180", 0, -180, "ccw"],
    ["ccw-arc-240", 90, -240, "ccw"],
    ["ccw-nearly-closed-300", 45, -300, "ccw"],
    ["gentle-curve-90", 0, 90, null],
    ["gentle-curve-120", 180, -120, null]
  ] as const)(
    "keeps curved/nearly-closed rotation stroke (%s) as arrow with rotation_dir=%s",
    (_name, startDeg, sweepDeg, expectedRot) => {
      const raw = ellipseStroke(400, 400, 120, 120, startDeg, sweepDeg, 40);
      const res = classifyStroke(raw, 1);
      expect(res.ignored).toBe(false);
      expect(res.kind).toBe("arrow");
      const metrics = computeArrowMetrics(res.displayPointsPx, [0, 0, 1920, 1080]);
      expect(metrics.rotation_dir).toBe(expectedRot);
    }
  );

  // 31-38: Rectangles (clean, wide, tall, small, jittered, HiDPI)
  it.each([
    [100, 100, 200, 120, 0, 1],
    [50, 50, 360, 90, 0, 1],
    [200, 80, 90, 320, 0, 1],
    [300, 300, 60, 60, 0, 1],
    [120, 140, 240, 180, 2, 1],
    [150, 150, 300, 200, 3, 1.5],
    [400, 200, 400, 250, 2, 2],
    [80, 90, 180, 140, 1.5, 1]
  ])(
    "classifies closed rectangle (%s,%s %sx%s jitter=%s scale=%s)",
    (x, y, w, h, jitter, scale) => {
      const res = classifyStroke(rectStroke(x, y, w, h, jitter), scale);
      expect(res.ignored).toBe(false);
      expect(res.kind).toBe("rect");
      expect(res.displayPointsPx.length).toBe(4);
    }
  );

  // 39-46: Circles and ellipses (clean, wide, tall, jittered, HiDPI)
  it.each([
    [300, 300, 90, 90, 0, 1],
    [400, 300, 160, 80, 0, 1],
    [300, 400, 75, 150, 0, 1],
    [250, 250, 50, 50, 0.03, 1],
    [500, 500, 120, 110, 0.05, 1],
    [600, 400, 180, 140, 0.04, 1.5],
    [700, 500, 200, 160, 0.03, 2],
    [350, 350, 100, 70, 0.06, 1]
  ])(
    "classifies closed ellipse (cx=%s cy=%s rx=%s ry=%s jitter=%s scale=%s)",
    (cx, cy, rx, ry, jitter, scale) => {
      const res = classifyStroke(ellipseStroke(cx, cy, rx, ry, 0, 356, 48, jitter), scale);
      expect(res.ignored).toBe(false);
      expect(res.kind).toBe("ellipse");
    }
  );

  // 47-54: Irregular closed lassos (L-shapes, concave blobs, dense strokes -> <= 64 pts)
  it.each([
    [100, 100, 160, 1],
    [200, 150, 240, 1],
    [300, 200, 300, 1.5],
    [400, 250, 360, 2],
    [80, 80, 120, 1],
    [150, 300, 220, 1],
    [500, 120, 280, 1],
    [600, 300, 200, 1.5]
  ])("classifies irregular closed L-shape as lasso (%s,%s size=%s scale=%s)", (x, y, size, scale) => {
    const res = classifyStroke(lShapeLasso(x, y, size), scale);
    expect(res.ignored).toBe(false);
    expect(res.kind).toBe("lasso");
    expect(res.displayPointsPx.length).toBeGreaterThanOrEqual(4);
    expect(res.displayPointsPx.length).toBeLessThanOrEqual(64);
  });

  // 55: Lossless kind switching preserves rawPoints
  it("rebuilds geometry cleanly when switching kinds from rawPoints", () => {
    const raw = lShapeLasso(100, 100, 200);
    expect(rebuildPointsForKind(raw, "rect", 1).length).toBe(4);
    expect(rebuildPointsForKind(raw, "ellipse", 1).length).toBe(32);
    expect(rebuildPointsForKind(raw, "lasso", 1).length).toBeLessThanOrEqual(64);
    expect(rebuildPointsForKind(raw, "arrow", 1).length).toBeGreaterThanOrEqual(2);
    expect(rebuildPointsForKind(raw, "line", 1).length).toBeGreaterThanOrEqual(2);
  });
});
