import type {
  EditableRedaction,
  EditableShape,
  ExportResolutionPreset,
  GeometryDocument,
  GeometryDocumentV1,
  GeometryDocumentV2,
  GeometryFrame,
  GeometryFrameV2,
  GeometryRedaction,
  GeometryShape
} from "../types.js";
import {
  bboxPxToPct,
  computeArrowMetrics,
  computeBBoxPx,
  computeExportDimensions,
  computeGridCell,
  pxToPct
} from "./math.js";

/** `geometry.v1.schema.json` limits (`global_memo` / shape `memo` maxLength, in code points). */
export const GLOBAL_MEMO_MAX_LENGTH = 1000;
export const SHAPE_MEMO_MAX_LENGTH = 500;

/** Trimmed memo cut to `max` code points (never splitting a surrogate pair); empty -> null. */
export function exportMemo(memo: string | null, max: number): string | null {
  const chars = Array.from(memo?.trim() ?? "");
  const text = (chars.length > max ? chars.slice(0, max).join("") : chars.join("")).trimEnd();
  return text.length > 0 ? text : null;
}

export interface BuildGeometryInput {
  captureId: string;
  frame: GeometryFrame;
  shapes: readonly EditableShape[];
  redactions: readonly EditableRedaction[];
  globalMemo: string | null;
  exportResolutionPreset?: ExportResolutionPreset;
}

function buildShapesAndRedactions(input: BuildGeometryInput) {
  const crop = input.frame.crop_px;
  const shapes: GeometryShape[] = input.shapes.map((s) => {
    const pointsPct = s.displayPointsPx.map((pt) => pxToPct(pt, crop));
    const bboxPx = computeBBoxPx(s.displayPointsPx);
    const bbox = bboxPxToPct(bboxPx, crop);
    const grid = computeGridCell(bbox);

    const exported: GeometryShape = {
      id: s.id,
      n: s.n,
      kind: s.kind,
      semantic: s.semantic,
      semantic_source: s.semanticSource,
      points: pointsPct,
      bbox,
      grid,
      from_ids: [...s.fromIds],
      to_ids: [...s.toIds],
      target_source: s.targetSource,
      memo: exportMemo(s.memo, SHAPE_MEMO_MAX_LENGTH)
    };

    if (s.kind === "arrow") {
      exported.arrow = computeArrowMetrics(s.displayPointsPx, crop);
    }

    return exported;
  });

  const redactions: GeometryRedaction[] = input.redactions.map((r) => ({
    id: r.id,
    bbox: bboxPxToPct(r.bboxPx, crop)
  }));

  const trimmedGlobal = exportMemo(input.globalMemo, GLOBAL_MEMO_MAX_LENGTH);
  return { shapes, redactions, global_memo: trimmedGlobal };
}

export function buildGeometryDocumentV1(
  input: BuildGeometryInput
): GeometryDocumentV1 {
  const frame: GeometryFrame = {
    ...input.frame,
    scale_factor: input.frame.source === "screen" ? input.frame.scale_factor : null
  };
  const { shapes, redactions, global_memo } = buildShapesAndRedactions(input);
  return {
    schema: "draw2prompt/geometry",
    schema_version: 1,
    capture_id: input.captureId,
    frame,
    shapes,
    redactions,
    global_memo
  };
}

export function buildGeometryDocumentV2(
  input: BuildGeometryInput
): GeometryDocumentV2 {
  const scaleFactor =
    input.frame.source === "screen" ? input.frame.scale_factor : null;
  const exportPx = computeExportDimensions(
    input.frame.crop_px,
    scaleFactor,
    input.exportResolutionPreset ?? "original"
  );
  const frame: GeometryFrameV2 = {
    ...input.frame,
    scale_factor: scaleFactor,
    export_px: exportPx
  };
  const { shapes, redactions, global_memo } = buildShapesAndRedactions(input);
  return {
    schema: "draw2prompt/geometry",
    schema_version: 2,
    capture_id: input.captureId,
    frame,
    shapes,
    redactions,
    global_memo
  };
}

export interface IntegrityIssue {
  path: string;
  message: string;
}

export function validateGeometryIntegrity(
  doc: GeometryDocument
): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const [cx, cy, cw, ch] = doc.frame.crop_px;
  if (cx + cw > doc.frame.width_px || cy + ch > doc.frame.height_px) {
    issues.push({
      path: "frame.crop_px",
      message: "crop_px exceeds frame width_px/height_px bounds"
    });
  }
  if ("export_px" in doc.frame) {
    const [ew, eh] = doc.frame.export_px;
    if (ew < 1 || eh < 1 || ew > cw || eh > ch) {
      issues.push({
        path: "frame.export_px",
        message: "export_px must be within 1..crop_px bounds"
      });
    }
  }
  if (doc.frame.source !== "screen" && doc.frame.scale_factor !== null) {
    issues.push({
      path: "frame.scale_factor",
      message: "scale_factor must be null when source is clipboard or file"
    });
  }

  const idSet = new Set<string>();
  const nSet = new Set<number>();
  for (const s of doc.shapes) {
    if (idSet.has(s.id)) {
      issues.push({ path: `shapes.${s.id}`, message: `Duplicate shape id ${s.id}` });
    }
    idSet.add(s.id);
    if (nSet.has(s.n)) {
      issues.push({ path: `shapes.${s.id}.n`, message: `Duplicate shape number ${s.n}` });
    }
    nSet.add(s.n);
    if (s.kind === "arrow" && !s.arrow) {
      issues.push({ path: `shapes.${s.id}.arrow`, message: "Arrow shape missing arrow metrics" });
    }
  }

  for (const s of doc.shapes) {
    for (const ref of [...s.from_ids, ...s.to_ids]) {
      if (!idSet.has(ref) || ref === s.id) {
        issues.push({
          path: `shapes.${s.id}`,
          message: `Invalid target reference "${ref}"`
        });
      }
    }
  }

  return issues;
}
