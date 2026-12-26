import { describe, expect, it, vi } from "vitest";
import {
  computeAdaptiveStrokeWidth,
  getSelectionHandles,
  renderAnnotations,
  renderExportCanvas,
  renderSelectionReadout,
  snapLassoToEdges,
  type EditableRedaction,
  type EditableShape,
  type RawPoint
} from "../src/index.js";

function createSyntheticVerticalEdgeImage(
  width: number,
  height: number,
  edgeX: number
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const val = x >= edgeX ? 245 : 15;
      rgba[idx] = val;
      rgba[idx + 1] = val;
      rgba[idx + 2] = val;
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

describe("post-drag local Sobel edge snap", () => {
  it("pulls non-alt points toward a strong nearby edge and preserves altHeld points verbatim", () => {
    const width = 80;
    const height = 80;
    const edgeX = 40;
    const rgba = createSyntheticVerticalEdgeImage(width, height, edgeX);

    const rawPoints: RawPoint[] = [
      { x: 35, y: 20, altHeld: false },
      { x: 35, y: 35, altHeld: true },
      { x: 35, y: 50, altHeld: false }
    ];

    const snapped = snapLassoToEdges(rawPoints, rgba, width, height, {
      strengthPct: 50
    });

    // Normal points move closer to x=40 (between 35 and 40)
    expect(snapped[0]![0]).toBeGreaterThan(37);
    expect(snapped[0]![0]).toBeLessThanOrEqual(40);
    // Alt-held point stays untouched
    expect(snapped[1]).toEqual([35, 35]);
    // Second normal point also pulls toward edge
    expect(snapped[2]![0]).toBeGreaterThan(37);
  });

  it("returns original points untouched when strengthPct is 0", () => {
    const rgba = createSyntheticVerticalEdgeImage(60, 60, 30);
    const raw: RawPoint[] = [
      { x: 25, y: 15 },
      { x: 25, y: 30 },
      { x: 25, y: 45 }
    ];
    const snapped = snapLassoToEdges(raw, rgba, 60, 60, { strengthPct: 0 });
    expect(snapped).toEqual([
      [25, 15],
      [25, 30],
      [25, 45]
    ]);
  });
});

describe("canonical renderer redaction baking and memo labels", () => {
  it("scales stroke width for 4K exports so lines remain visible when downscaled", () => {
    expect(computeAdaptiveStrokeWidth(1024, 768)).toBeGreaterThanOrEqual(3);
    expect(computeAdaptiveStrokeWidth(3840, 2160)).toBeGreaterThanOrEqual(11);
  });

  it("bakes opaque redaction rectangles before shapes and renders memo labels when enabled", () => {
    const ops: string[] = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      roundRect: vi.fn(),
      stroke: vi.fn(() => ops.push("stroke")),
      fill: vi.fn(() => ops.push("fill")),
      fillRect: vi.fn(() => ops.push("fillRect")),
      strokeRect: vi.fn(),
      setLineDash: vi.fn(),
      measureText: vi.fn(() => ({ width: 80 })),
      fillText: vi.fn((text: string) => ops.push(`text:${text}`)),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic"
    } as unknown as CanvasRenderingContext2D;

    const shapes: EditableShape[] = [
      {
        id: "s1",
        n: 1,
        kind: "arrow",
        semantic: "subject_motion",
        semanticSource: "user",
        rawPoints: [
          { x: 100, y: 100 },
          { x: 400, y: 120 }
        ],
        displayPointsPx: [
          [100, 100],
          [400, 120]
        ],
        fromIds: [],
        toIds: [],
        targetSource: "auto",
        memo: "오른쪽 이동",
        snapDisabled: false,
        snapApplied: false
      }
    ];
    const redactions: EditableRedaction[] = [
      { id: "r1", bboxPx: [800, 10, 200, 50] }
    ];

    renderAnnotations(mockCtx, 1280, 720, shapes, redactions, {
      renderMemoLabels: true
    });

    // Redaction fillRect must happen before any shape stroke
    const firstFillRect = ops.indexOf("fillRect");
    const firstStroke = ops.indexOf("stroke");
    expect(firstFillRect).toBeGreaterThanOrEqual(0);
    expect(firstStroke).toBeGreaterThan(firstFillRect);
    expect(ops).toContain("text:1");
    expect(ops).toContain("text:오른쪽 이동");

    // Mask the complete memo before clipping it to the short canvas label.
    const secret = "sk-proj-" + "z".repeat(32);
    for (const memo of ["Keep " + "x".repeat(25) + " " + secret, "key=AIza" + "z".repeat(35),
      "Bearer " + "z".repeat(32), "file: " + "D:\\private\\zebra.png", "/home/zebra/image.png"]) {
      ops.length = 0;
      renderAnnotations(mockCtx, 1280, 720, [{ ...shapes[0]!, memo }], []);
      expect(ops).toContain("text:1");
      expect(ops.join(" ")).not.toMatch(/zz|zebra/);
    }
    ops.length = 0;
    renderAnnotations(mockCtx, 1280, 720, shapes, [], { renderMemoLabels: false });
    expect(ops.filter(op => op.startsWith("text:"))).toEqual(["text:1"]);
  });

  it("draws badges after all strokes, clamps to bottom bounds, and avoids overlapping nearby badges and memo labels", () => {
    const ops: string[] = [];
    const arcs: Array<[number, number, number]> = [];
    const pills: Array<[number, number, number, number]> = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn((x: number, y: number, r: number) => {
        arcs.push([x, y, r]);
        ops.push("badge");
      }),
      ellipse: vi.fn(),
      roundRect: vi.fn((x: number, y: number, w: number, h: number) => {
        pills.push([x, y, w, h]);
      }),
      stroke: vi.fn(() => ops.push("stroke")),
      fill: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(() => ops.push("strokeRect")),
      setLineDash: vi.fn(),
      measureText: vi.fn(() => ({ width: 110 })),
      fillText: vi.fn((text: string) => ops.push(`text:${text}`)),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic"
    } as unknown as CanvasRenderingContext2D;

    const makeArrow = (n: number, x: number, y: number, memo: string): EditableShape => ({
      id: `s${n}`,
      n,
      kind: "arrow",
      semantic: "subject_motion",
      semanticSource: "user",
      rawPoints: [{ x, y }, { x: x + 120, y: y - 40 }],
      displayPointsPx: [[x, y], [x + 120, y - 40]],
      fromIds: [],
      toIds: [],
      targetSource: "auto",
      memo,
      snapDisabled: false,
      snapApplied: false
    });

    // Two arrows anchored at the exact same spot near the bottom-right edge
    const shapes = [
      makeArrow(1, 310, 178, "First note"),
      makeArrow(2, 310, 178, "Second note")
    ];
    renderAnnotations(mockCtx, 320, 180, shapes, [], { renderMemoLabels: true });

    // All shape strokes finish before the first badge is drawn
    const firstBadge = ops.indexOf("badge");
    const lastShapeStroke = ops.slice(0, firstBadge).lastIndexOf("stroke");
    expect(firstBadge).toBeGreaterThan(0);
    expect(lastShapeStroke).toBeGreaterThanOrEqual(0);
    expect(arcs).toHaveLength(2);
    expect(pills).toHaveLength(2);

    // Every badge and memo pill stays strictly within the 320x180 canvas bounds
    for (const [cx, cy, r] of arcs) {
      expect(cx - r).toBeGreaterThanOrEqual(0);
      expect(cx + r).toBeLessThanOrEqual(320);
      expect(cy - r).toBeGreaterThanOrEqual(0);
      expect(cy + r).toBeLessThanOrEqual(180);
    }
    for (const [bx, by, bw, bh] of pills) {
      expect(bx).toBeGreaterThanOrEqual(0);
      expect(by).toBeGreaterThanOrEqual(0);
      expect(bx + bw).toBeLessThanOrEqual(320);
      expect(by + bh).toBeLessThanOrEqual(180);
    }

    // No pair of placed badge/memo boxes overlaps
    const rects: Array<[number, number, number, number]> = [
      ...arcs.map(([cx, cy, r]) => [cx - r, cy - r, r * 2, r * 2] as [number, number, number, number]),
      ...pills
    ];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const ox = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
        const oy = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
        expect(ox > 0 && oy > 0 ? ox * oy : 0).toBe(0);
      }
    }
  });

  it("keeps arrow and line badges off the start point, on the side away from the stroke", () => {
    const arcs: Array<[number, number, number]> = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => key in target ? target[key]
        : key === "measureText" ? () => ({ width: 40 })
        : key === "arc" ? (x: number, y: number, r: number) => arcs.push([x, y, r]) : () => {},
      set: (target, key: string, value) => { target[key] = value; return true; }
    }) as unknown as CanvasRenderingContext2D;
    const badge = (kind: "arrow" | "line", from: [number, number], to: [number, number]) => {
      arcs.length = 0;
      renderAnnotations(ctx, 1280, 720, [{
        id: "s1", n: 1, kind, semantic: "target", semanticSource: "user", rawPoints: [], displayPointsPx: [from, to],
        fromIds: [], toIds: [], targetSource: "auto", memo: null, snapDisabled: false, snapApplied: false
      }], []);
      expect(arcs).toHaveLength(1);
      return arcs[0]!;
    };
    for (const kind of ["arrow", "line"] as const) {
      const [rx, ry, r] = badge(kind, [600, 360], [900, 360]);
      expect([rx, ry]).toEqual([600, 360 - r * 2]);
      expect(badge(kind, [600, 360], [600, 600])[1]).toBe(360 - r * 2);
      expect(badge(kind, [600, 360], [700, 100])[1]).toBe(360 + r * 2);
      expect(badge(kind, [600, 20], [900, 20])[1]).toBe(20 + r * 2);
      expect(badge(kind, [600, 700], [900, 500])[1]).toBe(700 - r * 2);
    }
  });

  it("renders a live pixel-dimension selection readout clamped inside canvas bounds", () => {
    const rects: Array<[number, number, number, number]> = [];
    const texts: string[] = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn((x: number, y: number, w: number, h: number) => rects.push([x, y, w, h])),
      fill: vi.fn(),
      stroke: vi.fn(),
      measureText: vi.fn(() => ({ width: 84 })),
      fillText: vi.fn((text: string) => texts.push(text)),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic"
    } as unknown as CanvasRenderingContext2D;

    // Normal region: badge sits above the top-left of the selection
    renderSelectionReadout(mockCtx, [100, 80, 400, 260], 640, 360);
    expect(texts).toEqual(["400 × 260 px"]);
    expect(rects[0]![0]).toBe(100);
    expect(rects[0]![1]).toBeLessThan(80);
    expect(rects[0]![1]).toBeGreaterThanOrEqual(6);

    // Top-right corner region: flips inside top and clamps within right edge
    rects.length = 0;
    texts.length = 0;
    renderSelectionReadout(mockCtx, [600, 2, 40, 120], 640, 360);
    expect(texts).toEqual(["40 × 120 px"]);
    expect(rects[0]![0] + rects[0]![2]).toBeLessThanOrEqual(640 - 6);
    expect(rects[0]![1]).toBeGreaterThanOrEqual(6);

    // Tiny (< 2px) region renders nothing
    rects.length = 0;
    texts.length = 0;
    renderSelectionReadout(mockCtx, [10, 10, 1, 50], 640, 360);
    expect(texts).toEqual([]);
  });

  it("bakes redactions at full crop resolution before downscaling in renderExportCanvas and exposes selection handles", () => {
    const events: string[] = [];
    const makeMockCanvas = (w: number, h: number) => {
      const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        rect: vi.fn(),
        clip: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        ellipse: vi.fn(),
        roundRect: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
        fillRect: vi.fn(() => events.push(`fillRect:${w}x${h}`)),
        strokeRect: vi.fn(),
        drawImage: vi.fn(() => events.push(`drawImage:${w}x${h}`)),
        setLineDash: vi.fn(),
        measureText: vi.fn(() => ({ width: 50 })),
        fillText: vi.fn((text: string) => events.push(`text:${w}x${h}:${text}`)),
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        font: "",
        textAlign: "left",
        textBaseline: "alphabetic",
        imageSmoothingEnabled: true,
        imageSmoothingQuality: "high"
      };
      return { width: w, height: h, getContext: () => ctx } as unknown as HTMLCanvasElement;
    };

    const shapes: EditableShape[] = [
      {
        id: "s1",
        n: 1,
        kind: "point",
        semantic: "target",
        semanticSource: "user",
        rawPoints: [{ x: 400, y: 200 }],
        displayPointsPx: [[400, 200]],
        fromIds: [],
        toIds: [],
        targetSource: "auto",
        memo: "Pin",
        snapDisabled: false,
        snapApplied: false
      },
      {
        id: "s2",
        n: 2,
        kind: "rect",
        semantic: "keep_fixed",
        semanticSource: "user",
        rawPoints: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 }],
        displayPointsPx: [[100, 100], [300, 100], [300, 200], [100, 200]],
        fromIds: [],
        toIds: [],
        targetSource: "auto",
        memo: null,
        snapDisabled: false,
        snapApplied: false
      }
    ];
    const redactions: EditableRedaction[] = [{ id: "r1", bboxPx: [100, 100, 400, 200] }];

    renderExportCanvas(
      {} as CanvasImageSource,
      [0, 0, 2000, 1000],
      [1000, 500],
      shapes,
      redactions,
      { renderMemoLabels: true },
      makeMockCanvas
    );

    const rawBakeIdx = events.indexOf("fillRect:2000x1000");
    const downscaleIdx = events.indexOf("drawImage:1000x500");
    expect(rawBakeIdx).toBeGreaterThan(0);
    expect(downscaleIdx).toBeGreaterThan(rawBakeIdx);
    expect(events.filter((e) => e === "fillRect:1000x500").length).toBeGreaterThan(10);
    expect(events).toContain("text:1000x500:1");
    expect(getSelectionHandles(shapes, redactions, "s2", null)).toHaveLength(8);
    expect(getSelectionHandles(shapes, redactions, null, "r1")).toHaveLength(8);

    const fracBoxes: Array<[number, number, number, number]> = [];
    const fracCanvas = (w: number, h: number) => ({
      width: w,
      height: h,
      getContext: () => ({
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        ellipse: vi.fn(),
        roundRect: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
        fillRect: vi.fn((x: number, y: number, rw: number, rh: number) => {
          if (w === 333 && h === 233 && rw >= 100 && rh >= 70) fracBoxes.push([x, y, rw, rh]);
        }),
        strokeRect: vi.fn(),
        drawImage: vi.fn(),
        setLineDash: vi.fn(),
        measureText: vi.fn(() => ({ width: 50 })),
        fillText: vi.fn(),
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        font: "",
        textAlign: "left",
        textBaseline: "alphabetic",
        imageSmoothingEnabled: true,
        imageSmoothingQuality: "high"
      })
    }) as unknown as HTMLCanvasElement;
    renderExportCanvas(
      {} as CanvasImageSource,
      [0, 0, 1000, 700],
      [333, 233],
      [],
      [{ id: "r1", bboxPx: [101, 71, 333, 233] }],
      { showRedactionPattern: false },
      fracCanvas
    );
    expect(fracBoxes[0]).toEqual([
      Math.floor(101 * (333 / 1000)),
      Math.floor(71 * (233 / 700)),
      Math.ceil(434 * (333 / 1000)) - Math.floor(101 * (333 / 1000)),
      Math.ceil(304 * (233 / 700)) - Math.floor(71 * (233 / 700))
    ]);
  });
});
