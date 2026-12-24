import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import {
  buildGeometryDocumentV1,
  buildGeometryDocumentV2,
  computeArrowMetrics,
  exportMemo,
  GLOBAL_MEMO_MAX_LENGTH,
  SHAPE_MEMO_MAX_LENGTH,
  validateGeometryIntegrity,
  type EditableShape,
  type GeometryDocumentV1
} from "../src/index.js";

const schemaPath = path.resolve(
  import.meta.dirname,
  "../../../schemas/geometry.v1.schema.json"
);
const schemaV2Path = path.resolve(
  import.meta.dirname,
  "../../../schemas/geometry.v2.schema.json"
);
const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
const schemaV2 = JSON.parse(fs.readFileSync(schemaV2Path, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateSchema = ajv.compile(schema);
const validateSchemaV2 = ajv.compile(schemaV2);

describe("geometry.v1.schema.json and canonical math", () => {
  it("validates the canonical example from docs/02 with exact physical-px math", () => {
    const crop: [number, number, number, number] = [0, 0, 1920, 1080];
    // 12.5% of 1920 = 240px, 40.1% of 1080 = 433.08px
    // 40.2% of 1920 = 771.84px, 42.0% of 1080 = 453.6px
    const startPx: [number, number] = [240, 433.08];
    const endPx: [number, number] = [771.84, 453.6];

    const metrics = computeArrowMetrics([startPx, endPx], crop);
    expect(metrics.angle_deg).toBe(2.21);
    expect(metrics.direction_8).toBe("right");
    expect(metrics.length_ratio).toBe(0.2416);
    expect(metrics.rotation_dir).toBeNull();

    const shapes: EditableShape[] = [
      {
        id: "s1",
        n: 1,
        kind: "lasso",
        semantic: "target",
        semanticSource: "user",
        rawPoints: [
          { x: 153.6, y: 324 },
          { x: 345.6, y: 324 },
          { x: 345.6, y: 561.6 },
          { x: 153.6, y: 561.6 }
        ],
        displayPointsPx: [
          [153.6, 324],
          [345.6, 324],
          [345.6, 561.6],
          [153.6, 561.6]
        ],
        fromIds: [],
        toIds: [],
        targetSource: "auto",
        memo: "인물",
        snapDisabled: false,
        snapApplied: false
      },
      {
        id: "s2",
        n: 2,
        kind: "arrow",
        semantic: "subject_motion",
        semanticSource: "user",
        rawPoints: [
          { x: startPx[0], y: startPx[1] },
          { x: endPx[0], y: endPx[1] }
        ],
        displayPointsPx: [startPx, endPx],
        fromIds: ["s1"],
        toIds: [],
        targetSource: "auto",
        memo: "천천히 이동",
        snapDisabled: false,
        snapApplied: false
      }
    ];

    const doc = buildGeometryDocumentV1({
      captureId: "cap_01JEXAMPLE0000000000000001",
      frame: {
        source: "screen",
        width_px: 3840,
        height_px: 2160,
        crop_px: crop,
        scale_factor: 1.5
      },
      shapes,
      redactions: [{ id: "r1", bboxPx: [1440, 21.6, 441.6, 86.4] }],
      globalMemo: "카메라는 고정"
    });

    const valid = validateSchema(doc);
    expect(validateSchema.errors).toBeNull();
    expect(valid).toBe(true);
    expect(validateGeometryIntegrity(doc)).toEqual([]);
    expect(doc.shapes[1]?.arrow?.angle_deg).toBe(2.21);
    expect(doc.shapes[1]?.arrow?.length_ratio).toBe(0.2416);
    expect(doc.shapes[1]?.semantic).toBe("subject_motion");
    expect(doc.shapes[1]?.semantic_source).toBe("user");
  });

  it("forces scale_factor to null for clipboard/file inputs and validates integrity checks", () => {
    const doc = buildGeometryDocumentV1({
      captureId: "cap_file_01",
      frame: {
        source: "file",
        width_px: 1080,
        height_px: 1920,
        crop_px: [0, 0, 1080, 1920],
        scale_factor: 2
      },
      shapes: [],
      redactions: [],
      globalMemo: null
    });

    expect(doc.frame.scale_factor).toBeNull();
    expect(validateSchema(doc)).toBe(true);
    expect(validateGeometryIntegrity(doc)).toEqual([]);

    const broken: GeometryDocumentV1 = {
      ...doc,
      frame: { ...doc.frame, crop_px: [500, 500, 1000, 1900] },
      shapes: [
        {
          id: "s1",
          n: 1,
          kind: "arrow",
          semantic: "unspecified",
          semantic_source: "inferred",
          points: [
            [10, 10],
            [50, 50]
          ],
          bbox: [10, 10, 40, 40],
          grid: "top-left",
          arrow: {
            start: [10, 10],
            end: [50, 50],
            angle_deg: 60.64,
            direction_8: "down-right",
            length_ratio: 0.4,
            rotation_dir: null
          },
          from_ids: ["s999"],
          to_ids: ["s1"],
          target_source: "auto",
          memo: null
        }
      ]
    };

    const issues = validateGeometryIntegrity(broken);
    expect(issues.length).toBeGreaterThanOrEqual(3);
  });

  it("clamps memos to the schema maxLength by code point on export", () => {
    expect([GLOBAL_MEMO_MAX_LENGTH, SHAPE_MEMO_MAX_LENGTH]).toEqual([
      schema.properties.global_memo.maxLength,
      schema.$defs.shape.properties.memo.maxLength
    ]);
    const emoji = "\u{1F98A}"; // one code point, two UTF-16 units
    const long = "  " + emoji.repeat(GLOBAL_MEMO_MAX_LENGTH + 5) + "  ";
    const clamped = exportMemo(long, GLOBAL_MEMO_MAX_LENGTH)!;
    expect(Array.from(clamped)).toHaveLength(GLOBAL_MEMO_MAX_LENGTH);
    expect(clamped.endsWith(emoji)).toBe(true);
    expect(exportMemo("a".repeat(499) + " b", SHAPE_MEMO_MAX_LENGTH)).toBe("a".repeat(499));
    expect(exportMemo(" keep  spaces ", 500)).toBe("keep  spaces");
    expect(exportMemo("   ", 500)).toBeNull();
    expect(exportMemo(null, 500)).toBeNull();

    const shape: EditableShape = {
      id: "s1", n: 1, kind: "lasso", semantic: "target", semanticSource: "user", targetSource: "auto",
      rawPoints: [{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 60 }],
      displayPointsPx: [[10, 10], [60, 10], [60, 60]], fromIds: [], toIds: [],
      memo: "m".repeat(SHAPE_MEMO_MAX_LENGTH + 40), snapDisabled: false, snapApplied: false
    };
    const doc = buildGeometryDocumentV1({
      captureId: "cap_clamp",
      frame: { source: "file", width_px: 100, height_px: 100, crop_px: [0, 0, 100, 100], scale_factor: null },
      shapes: [shape],
      redactions: [],
      globalMemo: "g".repeat(GLOBAL_MEMO_MAX_LENGTH + 40)
    });
    expect(doc.global_memo).toHaveLength(GLOBAL_MEMO_MAX_LENGTH);
    expect(doc.shapes[0]!.memo).toHaveLength(SHAPE_MEMO_MAX_LENGTH);
    expect(validateSchema(doc), JSON.stringify(validateSchema.errors)).toBe(true);
  });

  it("validates geometry.v2.schema.json with point pins, keep_fixed role, and export_px", () => {
    const shapes: EditableShape[] = [
      {
        id: "s1",
        n: 1,
        kind: "point",
        semantic: "target",
        semanticSource: "user",
        rawPoints: [{ x: 384, y: 216 }],
        displayPointsPx: [[384, 216]],
        fromIds: [],
        toIds: [],
        targetSource: "auto",
        memo: "Click Knot",
        snapDisabled: false,
        snapApplied: false
      },
      {
        id: "s2",
        n: 2,
        kind: "rect",
        semantic: "keep_fixed",
        semanticSource: "user",
        rawPoints: [
          { x: 1000, y: 100 },
          { x: 1800, y: 100 },
          { x: 1800, y: 900 },
          { x: 1000, y: 900 }
        ],
        displayPointsPx: [
          [1000, 100],
          [1800, 100],
          [1800, 900],
          [1000, 900]
        ],
        fromIds: [],
        toIds: [],
        targetSource: "auto",
        memo: "Keep background intact",
        snapDisabled: false,
        snapApplied: false
      }
    ];
    const doc = buildGeometryDocumentV2({
      captureId: "cap_v2_test",
      frame: {
        source: "screen",
        width_px: 3840,
        height_px: 2160,
        crop_px: [0, 0, 3136, 1568],
        scale_factor: 2
      },
      shapes,
      redactions: [{ id: "r1", bboxPx: [100, 100, 200, 80] }],
      globalMemo: "Fixed camera",
      exportResolutionPreset: "vision_standard"
    });
    expect(doc.schema_version).toBe(2);
    expect(doc.frame.export_px).toEqual([1568, 784]);
    expect(validateSchemaV2(doc), JSON.stringify(validateSchemaV2.errors)).toBe(true);
    expect(validateGeometryIntegrity(doc)).toEqual([]);

    const badPoint = structuredClone(doc);
    badPoint.shapes[0]!.points.push([50, 50]);
    expect(validateSchemaV2(badPoint)).toBe(false);

    const badExport = structuredClone(doc);
    badExport.frame.export_px = [4000, 2000];
    expect(validateGeometryIntegrity(badExport).some((i) => i.path === "frame.export_px")).toBe(true);
  });
});
