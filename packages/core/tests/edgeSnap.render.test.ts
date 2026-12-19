import { describe, expect, it, vi } from "vitest";
import {
  computeAdaptiveStrokeWidth,
  renderAnnotations,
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
});
