import { describe, expect, it } from "vitest";
import {
  buildGeometryDocumentV2,
  computeExportDimensions,
  renderExportCanvas,
  validateGeometryIntegrity,
  VISION_EXPORT_LIMITS,
  visionTokenCount,
  type CropPx,
  type ExportPx
} from "../src/index.js";

const PRESETS = ["vision_standard", "vision_high"] as const;
const crop = (w: number, h: number): CropPx => [0, 0, w, h];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSizes(count: number): Array<[number, number]> {
  const rand = mulberry32(0x5eed1568);
  const edge = () => {
    const r = rand();
    if (r < 0.15) return 1 + Math.floor(rand() * 64);
    if (r < 0.6) return 1 + Math.floor(rand() * 4000);
    return Math.max(1, Math.round(Math.exp(rand() * Math.log(20000))));
  };
  return Array.from({ length: count }, () => [edge(), edge()] as [number, number]);
}

function expectWithinContract(w: number, h: number, preset: (typeof PRESETS)[number], out: ExportPx) {
  const [maxLongEdge, maxTokens] = VISION_EXPORT_LIMITS[preset];
  const [ew, eh] = out;
  const ctx = `${preset} ${w}x${h} -> ${ew}x${eh}`;
  expect(Number.isInteger(ew) && Number.isInteger(eh), ctx).toBe(true);
  expect(ew >= 1 && eh >= 1, ctx).toBe(true);
  expect(ew <= w && eh <= h, ctx).toBe(true);
  expect(Math.max(ew, eh), ctx).toBeLessThanOrEqual(maxLongEdge);
  expect(visionTokenCount(ew, eh), ctx).toBeLessThanOrEqual(maxTokens);
  expect(Math.abs(ew * h - eh * w), ctx).toBeLessThanOrEqual(2 * Math.max(w, h));

  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const outLong = Math.max(ew, eh);
  if (outLong < Math.min(long, maxLongEdge)) {
    const next = outLong + 1;
    const nextShort = Math.max(1, Math.round((short * next) / long));
    expect(visionTokenCount(next, nextShort), ctx).toBeGreaterThan(maxTokens);
  }
}

describe("vision export presets fit both the long edge and the image-token budget", () => {
  it("matches the fixed reference sizes", () => {
    const cases: Array<[CropPx, ExportPx, ExportPx]> = [
      [crop(1920, 1080), [1456, 819], [1920, 1080]],
      [crop(3840, 2160), [1456, 819], [2576, 1449]],
      [crop(1092, 1092), [1092, 1092], [1092, 1092]],
      [crop(1080, 1920), [819, 1456], [1080, 1920]],
      [crop(3136, 1568), [1568, 784], [2576, 1288]],
      [crop(1, 5000), [1, 1568], [1, 2576]],
      [crop(9000, 7), [1568, 1], [2576, 2]]
    ];
    for (const [c, standard, high] of cases) {
      expect(computeExportDimensions(c, 1, "vision_standard"), String(c)).toEqual(standard);
      expect(computeExportDimensions(c, 2, "vision_high"), String(c)).toEqual(high);
    }
    expect(visionTokenCount(1456, 819)).toBe(1560);
    expect(visionTokenCount(1568, 882)).toBe(1792);
    expect(visionTokenCount(2576, 1449)).toBe(4784);
    expect(visionTokenCount(2048, 2048)).toBe(5476);
  });

  it("never exceeds the budget or upscales, is symmetric and largest for 1,500 seeded sizes", () => {
    const sizes = randomSizes(1500);
    let downscaled = 0;
    for (const [w, h] of sizes) {
      for (const preset of PRESETS) {
        const out = computeExportDimensions(crop(w, h), null, preset);
        expectWithinContract(w, h, preset, out);
        expect(computeExportDimensions(crop(h, w), null, preset)).toEqual([out[1], out[0]]);
        if (out[0] < w) downscaled++;
      }
    }
    expect(downscaled).toBeGreaterThan(500);
  });

  it("handles 1px inputs, extreme ratios and fractional crops", () => {
    for (const [w, h] of [[1, 1], [1, 2], [2, 1], [1, 100000], [100000, 1], [3, 60000], [60000, 3], [28, 28], [29, 29], [1568, 1568], [40000, 40000]] as const) {
      for (const preset of PRESETS) {
        const out = computeExportDimensions(crop(w, h), null, preset);
        expectWithinContract(w, h, preset, out);
        expect(computeExportDimensions(crop(h, w), null, preset)).toEqual([out[1], out[0]]);
      }
    }
    expect(computeExportDimensions(crop(1, 1), 1, "vision_standard")).toEqual([1, 1]);
    expect(computeExportDimensions([0, 0, 0.4, 0.4], 1, "vision_high")).toEqual([1, 1]);
    expect(computeExportDimensions([0, 0, 1919.6, 1080.2], 1, "vision_standard")).toEqual([1456, 819]);
  });

  it("keeps the other presets unchanged", () => {
    expect(computeExportDimensions(crop(3840, 2160), 2, "original")).toEqual([3840, 2160]);
    expect(computeExportDimensions(crop(3840, 2160), 1.5, "logical_1x")).toEqual([2560, 1440]);
    expect(computeExportDimensions(crop(3840, 2160), 1, "max_2048")).toEqual([2048, 1152]);
    expect(computeExportDimensions(crop(1080, 1920), 1, "max_2048")).toEqual([1080, 1920]);
    expect(computeExportDimensions(crop(2048, 2048), 1, "max_2048")).toEqual([2048, 2048]);
  });

  it("writes the fitted size into geometry v2 export_px without schema changes", () => {
    for (const [preset, expected] of [["vision_standard", [1456, 819]], ["vision_high", [2576, 1449]]] as const) {
      const doc = buildGeometryDocumentV2({
        captureId: "cap_vision",
        frame: { source: "screen", width_px: 3840, height_px: 2160, crop_px: [0, 0, 3840, 2160], scale_factor: 1 },
        shapes: [],
        redactions: [{ id: "r1", bboxPx: [384, 216, 1920, 1080] }],
        globalMemo: null,
        exportResolutionPreset: preset
      });
      expect(doc.frame.export_px).toEqual(expected);
      expect(validateGeometryIntegrity(doc)).toEqual([]);
    }
  });

  it("bakes opaque redactions at crop resolution before scaling to each vision size", () => {
    for (const preset of PRESETS) {
      const log: Array<{ op: string; w: number; h: number; args: number[]; fill: unknown }> = [];
      const recording = (w: number, h: number) => {
        const state: Record<string | symbol, unknown> = {};
        const ctx = new Proxy(state, {
          get: (target, key) => {
            if (key in target) return target[key];
            if (key === "measureText") return () => ({ width: 10 });
            return (...args: number[]) => { log.push({ op: String(key), w, h, args, fill: target.fillStyle }); };
          },
          set: (target, key, value) => { target[key] = value; return true; }
        });
        return { width: w, height: h, getContext: () => ctx } as unknown as HTMLCanvasElement;
      };
      const exportPx = computeExportDimensions(crop(3840, 2160), 1, preset);
      renderExportCanvas({} as CanvasImageSource, crop(3840, 2160), exportPx,
        [], [{ id: "r1", bboxPx: [384, 216, 1920, 1080] }], { showRedactionPattern: false }, recording);
      const [ew, eh] = exportPx;
      const rawBake = log.findIndex((e) => e.op === "fillRect" && e.w === 3840 && e.args.join() === "384,216,1920,1080");
      const scale = log.findIndex((e) => e.op === "drawImage" && e.w === ew && e.h === eh);
      expect(rawBake, preset).toBeGreaterThan(-1);
      expect(log[rawBake]!.fill).toBe("#0b0f19");
      expect(scale, preset).toBeGreaterThan(rawBake);
      const sx = ew / 3840;
      const sy = eh / 2160;
      const x0 = Math.floor(384 * sx);
      const y0 = Math.floor(216 * sy);
      const scaledBake = log.findIndex((e, i) => i > scale && e.op === "fillRect" && e.w === ew &&
        e.args.join() === [x0, y0, Math.ceil(2304 * sx) - x0, Math.ceil(1296 * sy) - y0].join());
      expect(scaledBake, preset).toBeGreaterThan(scale);
      expect(log[scaledBake]!.fill).toBe("#0b0f19");
    }
  });
});
