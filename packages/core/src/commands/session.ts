import type {
  ActiveTool,
  CanvasInputMode,
  CropPx,
  EditableRedaction,
  EditableShape,
  ExportResolutionPreset,
  GeometryDocumentV2,
  GeometryFrame,
  PointPx,
  RawPoint,
  SemanticRole,
  ShapeKind
} from "../types.js";
import { classifyStroke, rebuildPointsForKind } from "../geometry/classify.js";
import { snapLassoToEdges } from "../geometry/edgeSnap.js";
import { buildGeometryDocumentV2 } from "../geometry/export.js";
import { computeAutoTargetLinks, pruneDanglingLinks } from "../geometry/links.js";
import { clamp, computeBBoxPx } from "../geometry/math.js";

interface SessionSnapshot {
  cropPx: CropPx;
  shapes: EditableShape[];
  redactions: EditableRedaction[];
  globalMemo: string | null;
  selectedShapeId: string | null;
  selectedRedactionId: string | null;
}

export interface CanvasSessionState {
  captureId: string;
  frame: GeometryFrame;
  shapes: EditableShape[];
  redactions: EditableRedaction[];
  globalMemo: string | null;
  selectedShapeId: string | null;
  selectedRedactionId: string | null;
  activeTool: ActiveTool;
  activeSemantic: SemanticRole;
  inputMode: CanvasInputMode;
  nextShapeNumber: number;
  nextRedactionNumber: number;
  undoStack: SessionSnapshot[];
  redoStack: SessionSnapshot[];
}

const KIND_CYCLE_ORDER: readonly ShapeKind[] = [
  "arrow",
  "lasso",
  "line",
  "rect",
  "ellipse"
];

function cloneSnapshot(state: CanvasSessionState): SessionSnapshot {
  return {
    cropPx: [...state.frame.crop_px] as CropPx,
    shapes: state.shapes.map((s) => ({
      ...s,
      rawPoints: s.rawPoints.map((p) => ({ ...p })),
      displayPointsPx: s.displayPointsPx.map((p) => [p[0], p[1]]),
      fromIds: [...s.fromIds],
      toIds: [...s.toIds]
    })),
    redactions: state.redactions.map((r) => ({
      ...r,
      bboxPx: [...r.bboxPx] as [number, number, number, number]
    })),
    globalMemo: state.globalMemo,
    selectedShapeId: state.selectedShapeId,
    selectedRedactionId: state.selectedRedactionId
  };
}

function pushUndo(state: CanvasSessionState): {
  undoStack: SessionSnapshot[];
  redoStack: SessionSnapshot[];
} {
  const nextUndo = [...state.undoStack, cloneSnapshot(state)].slice(-100);
  return { undoStack: nextUndo, redoStack: [] };
}

export function createCanvasSession(
  captureId: string,
  frame: GeometryFrame
): CanvasSessionState {
  return {
    captureId,
    frame,
    shapes: [],
    redactions: [],
    globalMemo: null,
    selectedShapeId: null,
    selectedRedactionId: null,
    activeTool: "draw",
    activeSemantic: "unspecified",
    inputMode: "canvas",
    nextShapeNumber: 1,
    nextRedactionNumber: 1,
    undoStack: [],
    redoStack: []
  };
}

/** Crop-local RGBA pixels used for post-drag edge snap of closed lassos. */
export interface EdgeSnapSource {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** 0..100; 0 disables snapping. */
  strengthPct: number;
}

export interface AddStrokeOptions {
  /** When given, a closed lasso is edge-snapped in the same undo step as its creation. */
  edgeSnap?: EdgeSnapSource | null;
}

export function addStrokeShape(
  state: CanvasSessionState,
  rawPoints: readonly RawPoint[],
  options: AddStrokeOptions = {}
): CanvasSessionState {
  const classified = classifyStroke(rawPoints, state.frame.scale_factor);
  if (classified.ignored) return state;

  let displayPointsPx = classified.displayPointsPx;
  let snapApplied = false;
  const snap = options.edgeSnap;
  if (classified.kind === "lasso" && snap && snap.strengthPct > 0) {
    const snapped = snapLassoToEdges(rawPoints, snap.rgba, snap.width, snap.height, {
      strengthPct: snap.strengthPct
    });
    if (snapped.length >= 3) {
      displayPointsPx = snapped;
      snapApplied = true;
    }
  }

  const n = state.nextShapeNumber;
  const id = `s${n}`;
  const baseShape: EditableShape = {
    id,
    n,
    kind: classified.kind,
    semantic: state.activeSemantic,
    semanticSource: state.activeSemantic === "unspecified" ? "inferred" : "user",
    rawPoints: rawPoints.map((p) => ({ ...p })),
    displayPointsPx,
    fromIds: [],
    toIds: [],
    targetSource: "auto",
    memo: null,
    snapDisabled: false,
    snapApplied
  };

  const links = computeAutoTargetLinks(
    baseShape,
    state.shapes,
    state.frame.scale_factor
  );
  const finalShape: EditableShape = {
    ...baseShape,
    fromIds: links.fromIds,
    toIds: links.toIds
  };

  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    shapes: [...state.shapes, finalShape],
    selectedShapeId: id,
    selectedRedactionId: null,
    nextShapeNumber: n + 1,
    undoStack,
    redoStack
  };
}

export function addPinShape(
  state: CanvasSessionState,
  pointPx: PointPx
): CanvasSessionState {
  const [, , cropW, cropH] = state.frame.crop_px;
  if (cropW <= 0 || cropH <= 0) return state;
  const x = clamp(pointPx[0], 0, cropW);
  const y = clamp(pointPx[1], 0, cropH);
  const n = state.nextShapeNumber;
  const id = `s${n}`;
  const pinShape: EditableShape = {
    id,
    n,
    kind: "point",
    semantic: state.activeSemantic,
    semanticSource: state.activeSemantic === "unspecified" ? "inferred" : "user",
    rawPoints: [{ x, y }],
    displayPointsPx: [[x, y]],
    fromIds: [],
    toIds: [],
    targetSource: "auto",
    memo: null,
    snapDisabled: false,
    snapApplied: false
  };

  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    shapes: [...state.shapes, pinShape],
    selectedShapeId: id,
    selectedRedactionId: null,
    nextShapeNumber: n + 1,
    undoStack,
    redoStack
  };
}

export function addRedactionBox(
  state: CanvasSessionState,
  bboxPx: [number, number, number, number]
): CanvasSessionState {
  const [x, y, w, h] = bboxPx;
  const scale = state.frame.scale_factor ?? 1;
  if (w / scale < 4 || h / scale < 4) return state;

  const n = state.nextRedactionNumber;
  const id = `r${n}`;
  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    redactions: [...state.redactions, { id, bboxPx: [x, y, w, h] }],
    selectedRedactionId: id,
    selectedShapeId: null,
    nextRedactionNumber: n + 1,
    undoStack,
    redoStack
  };
}

export function setShapeKind(
  state: CanvasSessionState,
  shapeId: string,
  nextKind: ShapeKind
): CanvasSessionState {
  const target = state.shapes.find((s) => s.id === shapeId);
  if (!target || target.kind === nextKind) return state;
  if ((target.kind === "point" && target.rawPoints.length < 2) || nextKind === "point") {
    return state;
  }

  const { undoStack, redoStack } = pushUndo(state);
  const updatedList = state.shapes.map((s) => {
    if (s.id !== shapeId) return s;
    const rebuilt: EditableShape = {
      ...s,
      kind: nextKind,
      displayPointsPx: rebuildPointsForKind(
        s.rawPoints,
        nextKind,
        state.frame.scale_factor
      ),
      // Kind changes always rebuild from untouched rawPoints, so any snap is dropped.
      snapApplied: false
    };
    if (s.targetSource === "auto") {
      const links = computeAutoTargetLinks(
        rebuilt,
        state.shapes,
        state.frame.scale_factor
      );
      return { ...rebuilt, fromIds: links.fromIds, toIds: links.toIds };
    }
    return rebuilt;
  });

  return {
    ...state,
    shapes: updatedList,
    undoStack,
    redoStack
  };
}

export function cycleShapeKind(
  state: CanvasSessionState,
  shapeId?: string | null
): CanvasSessionState {
  const id = shapeId ?? state.selectedShapeId ?? state.shapes[state.shapes.length - 1]?.id;
  if (!id) return state;
  const shape = state.shapes.find((s) => s.id === id);
  if (!shape || shape.kind === "point") return state;
  const idx = KIND_CYCLE_ORDER.indexOf(shape.kind);
  const nextKind = KIND_CYCLE_ORDER[(idx + 1) % KIND_CYCLE_ORDER.length]!;
  return setShapeKind(state, id, nextKind);
}

/**
 * Applies an edge-snapped polygon to a closed lasso as one undoable step. rawPoints are
 * never modified, so releasing the snap or undoing restores the hand-drawn path exactly.
 */
export function applyEdgeSnapPoints(
  state: CanvasSessionState,
  shapeId: string,
  snappedPointsPx: readonly PointPx[]
): CanvasSessionState {
  const target = state.shapes.find((s) => s.id === shapeId);
  if (!target || target.kind !== "lasso" || snappedPointsPx.length < 3) return state;

  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    shapes: state.shapes.map((s) =>
      s.id === shapeId
        ? {
            ...s,
            displayPointsPx: snappedPointsPx.map((p) => [p[0], p[1]] as PointPx),
            snapApplied: true,
            snapDisabled: false
          }
        : s
    ),
    undoStack,
    redoStack
  };
}

/** Runs the local Sobel snap on a lasso's rawPoints and applies it as one undoable step. */
export function snapLassoShape(
  state: CanvasSessionState,
  shapeId: string,
  source: EdgeSnapSource
): CanvasSessionState {
  const target = state.shapes.find((s) => s.id === shapeId);
  if (!target || target.kind !== "lasso" || source.strengthPct <= 0) return state;
  const snapped = snapLassoToEdges(target.rawPoints, source.rgba, source.width, source.height, {
    strengthPct: source.strengthPct
  });
  return applyEdgeSnapPoints(state, shapeId, snapped);
}

/**
 * "Release snap" chip: restores displayPointsPx from rawPoints and marks the shape so later
 * automatic snaps are skipped. Undo re-applies the previous snapped polygon.
 */
export function releaseEdgeSnap(
  state: CanvasSessionState,
  shapeId: string
): CanvasSessionState {
  const target = state.shapes.find((s) => s.id === shapeId);
  if (!target || (!target.snapApplied && target.snapDisabled)) return state;

  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    shapes: state.shapes.map((s) =>
      s.id === shapeId
        ? {
            ...s,
            displayPointsPx: rebuildPointsForKind(s.rawPoints, s.kind, state.frame.scale_factor),
            snapApplied: false,
            snapDisabled: true
          }
        : s
    ),
    undoStack,
    redoStack
  };
}

export function updateShapeMemo(
  state: CanvasSessionState,
  shapeId: string,
  memo: string | null
): CanvasSessionState {
  const target = state.shapes.find((s) => s.id === shapeId);
  if (!target) return state;
  const normalized = memo && memo.trim().length > 0 ? memo.trim() : null;
  if (target.memo === normalized) return state;

  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    shapes: state.shapes.map((s) =>
      s.id === shapeId ? { ...s, memo: normalized } : s
    ),
    undoStack,
    redoStack
  };
}

export function updateShapeSemantic(
  state: CanvasSessionState,
  shapeId: string,
  semantic: SemanticRole
): CanvasSessionState {
  const target = state.shapes.find((s) => s.id === shapeId);
  if (!target || target.semantic === semantic) return state;

  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    shapes: state.shapes.map((s) =>
      s.id === shapeId
        ? {
            ...s,
            semantic,
            semanticSource: semantic === "unspecified" ? "inferred" : "user"
          }
        : s
    ),
    undoStack,
    redoStack
  };
}

export function setManualShapeLinks(
  state: CanvasSessionState,
  shapeId: string,
  fromIds: readonly string[],
  toIds: readonly string[]
): CanvasSessionState {
  const target = state.shapes.find((s) => s.id === shapeId);
  if (!target) return state;
  const validIds = new Set(state.shapes.map((s) => s.id));
  const cleanFrom = [...new Set(fromIds.filter((id) => validIds.has(id) && id !== shapeId))];
  const cleanTo = [...new Set(toIds.filter((id) => validIds.has(id) && id !== shapeId))];

  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    shapes: state.shapes.map((s) =>
      s.id === shapeId
        ? { ...s, fromIds: cleanFrom, toIds: cleanTo, targetSource: "user" }
        : s
    ),
    undoStack,
    redoStack
  };
}

export interface MoveSelectedOptions {
  /** Push an undo entry before moving (default: true). Pass false on held key-repeat ticks. */
  recordUndo?: boolean;
}

/**
 * Translates the currently selected shape or redaction box within crop bounds while
 * keeping its dimensions, immutable number, memo and manual links intact. Auto-linked
 * arrows/lines refresh their target links after the move.
 */
export function moveSelectedItem(
  state: CanvasSessionState,
  dxPx: number,
  dyPx: number,
  options: MoveSelectedOptions = {}
): CanvasSessionState {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx) || (dxPx === 0 && dyPx === 0)) {
    return state;
  }
  const [, , cropW, cropH] = state.frame.crop_px;
  if (cropW <= 0 || cropH <= 0) return state;
  const recordUndo = options.recordUndo ?? true;

  if (state.selectedShapeId) {
    const id = state.selectedShapeId;
    const target = state.shapes.find((s) => s.id === id);
    if (!target || target.displayPointsPx.length === 0) return state;

    const [minX, minY, w, h] = computeBBoxPx(target.displayPointsPx);
    const minDx = -minX;
    const maxDx = cropW - (minX + w);
    const minDy = -minY;
    const maxDy = cropH - (minY + h);
    const cdx = maxDx >= minDx ? clamp(dxPx, minDx, maxDx) : 0;
    const cdy = maxDy >= minDy ? clamp(dyPx, minDy, maxDy) : 0;
    if (cdx === 0 && cdy === 0) return state;

    const movedShapes = state.shapes.map((s) => {
      if (s.id !== id) return s;
      return {
        ...s,
        displayPointsPx: s.displayPointsPx.map(([x, y]) => [x + cdx, y + cdy] as PointPx),
        rawPoints: s.rawPoints.map((p) => ({
          ...p,
          x: clamp(p.x + cdx, 0, cropW),
          y: clamp(p.y + cdy, 0, cropH)
        }))
      };
    });

    const isOpen = target.kind === "arrow" || target.kind === "line";
    const finalShapes = movedShapes.map((s) => {
      if (s.targetSource !== "auto") return s;
      if (isOpen ? s.id !== id : s.kind !== "arrow" && s.kind !== "line") return s;
      const links = computeAutoTargetLinks(s, movedShapes, state.frame.scale_factor);
      return { ...s, fromIds: links.fromIds, toIds: links.toIds };
    });

    const history = recordUndo
      ? pushUndo(state)
      : { undoStack: state.undoStack, redoStack: state.redoStack };
    return {
      ...state,
      shapes: finalShapes,
      ...history
    };
  }

  if (state.selectedRedactionId) {
    const id = state.selectedRedactionId;
    const target = state.redactions.find((r) => r.id === id);
    if (!target) return state;

    const [rx, ry, rw, rh] = target.bboxPx;
    const minDx = -rx;
    const maxDx = cropW - (rx + rw);
    const minDy = -ry;
    const maxDy = cropH - (ry + rh);
    const cdx = maxDx >= minDx ? clamp(dxPx, minDx, maxDx) : 0;
    const cdy = maxDy >= minDy ? clamp(dyPx, minDy, maxDy) : 0;
    if (cdx === 0 && cdy === 0) return state;

    const history = recordUndo
      ? pushUndo(state)
      : { undoStack: state.undoStack, redoStack: state.redoStack };
    return {
      ...state,
      redactions: state.redactions.map((r) =>
        r.id === id ? { ...r, bboxPx: [rx + cdx, ry + cdy, rw, rh] } : r
      ),
      ...history
    };
  }

  return state;
}

export function resizeSelectedItem(
  state: CanvasSessionState,
  nextBBoxPx: [number, number, number, number],
  options: MoveSelectedOptions = {}
): CanvasSessionState {
  const [, , cropW, cropH] = state.frame.crop_px;
  if (cropW <= 0 || cropH <= 0) return state;
  const scale = state.frame.scale_factor && state.frame.scale_factor > 0 ? state.frame.scale_factor : 1;
  const minSize = 4 * scale;
  const x1 = clamp(nextBBoxPx[0], 0, cropW);
  const y1 = clamp(nextBBoxPx[1], 0, cropH);
  const x2 = clamp(nextBBoxPx[0] + nextBBoxPx[2], 0, cropW);
  const y2 = clamp(nextBBoxPx[1] + nextBBoxPx[3], 0, cropH);
  const rx = Math.min(x1, x2);
  const ry = Math.min(y1, y2);
  const rw = Math.abs(x2 - x1);
  const rh = Math.abs(y2 - y1);
  if (rw < minSize || rh < minSize) return state;
  const recordUndo = options.recordUndo ?? true;

  if (state.selectedShapeId) {
    const id = state.selectedShapeId;
    const target = state.shapes.find((s) => s.id === id);
    if (!target || (target.kind !== "rect" && target.kind !== "ellipse")) return state;

    const rawCorners: RawPoint[] = [
      { x: rx, y: ry },
      { x: rx + rw, y: ry },
      { x: rx + rw, y: ry + rh },
      { x: rx, y: ry + rh }
    ];
    const nextDisplay = rebuildPointsForKind(rawCorners, target.kind, state.frame.scale_factor);
    const resizedShapes = state.shapes.map((s) =>
      s.id === id
        ? {
            ...s,
            rawPoints: rawCorners,
            displayPointsPx: nextDisplay,
            snapApplied: false
          }
        : s
    );
    const finalShapes = resizedShapes.map((s) => {
      if (s.targetSource !== "auto" || (s.kind !== "arrow" && s.kind !== "line")) return s;
      const links = computeAutoTargetLinks(s, resizedShapes, state.frame.scale_factor);
      return { ...s, fromIds: links.fromIds, toIds: links.toIds };
    });
    const history = recordUndo
      ? pushUndo(state)
      : { undoStack: state.undoStack, redoStack: state.redoStack };
    return { ...state, shapes: finalShapes, ...history };
  }

  if (state.selectedRedactionId) {
    const id = state.selectedRedactionId;
    const target = state.redactions.find((r) => r.id === id);
    if (!target) return state;
    const history = recordUndo
      ? pushUndo(state)
      : { undoStack: state.undoStack, redoStack: state.redoStack };
    return {
      ...state,
      redactions: state.redactions.map((r) =>
        r.id === id ? { ...r, bboxPx: [rx, ry, rw, rh] } : r
      ),
      ...history
    };
  }

  return state;
}

export function moveSelectedEndpoint(
  state: CanvasSessionState,
  end: "start" | "end",
  nextPtPx: PointPx,
  options: MoveSelectedOptions = {}
): CanvasSessionState {
  if (!state.selectedShapeId) return state;
  const [, , cropW, cropH] = state.frame.crop_px;
  if (cropW <= 0 || cropH <= 0) return state;
  const id = state.selectedShapeId;
  const target = state.shapes.find((s) => s.id === id);
  if (!target || (target.kind !== "arrow" && target.kind !== "line") || target.displayPointsPx.length < 2) {
    return state;
  }

  const nx = clamp(nextPtPx[0], 0, cropW);
  const ny = clamp(nextPtPx[1], 0, cropH);
  const pts = target.displayPointsPx;
  const oldPt = end === "start" ? pts[0]! : pts[pts.length - 1]!;
  const otherPt = end === "start" ? pts[pts.length - 1]! : pts[0]!;
  const scale = state.frame.scale_factor && state.frame.scale_factor > 0 ? state.frame.scale_factor : 1;
  if (Math.hypot(nx - otherPt[0], ny - otherPt[1]) < 4 * scale) return state;

  const dx = nx - oldPt[0];
  const dy = ny - oldPt[1];
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return state;

  const deform = (list: readonly PointPx[]): PointPx[] => {
    const last = Math.max(1, list.length - 1);
    return list.map(([px, py], i) => {
      const w = end === "start" ? 1 - i / last : i / last;
      return [clamp(px + dx * w, 0, cropW), clamp(py + dy * w, 0, cropH)];
    });
  };

  const nextDisplay = deform(pts);
  const rawLast = Math.max(1, target.rawPoints.length - 1);
  const nextRaw: RawPoint[] = target.rawPoints.map((p, i) => {
    const w = end === "start" ? 1 - i / rawLast : i / rawLast;
    return { ...p, x: clamp(p.x + dx * w, 0, cropW), y: clamp(p.y + dy * w, 0, cropH) };
  });

  const movedShapes = state.shapes.map((s) =>
    s.id === id ? { ...s, displayPointsPx: nextDisplay, rawPoints: nextRaw } : s
  );
  const finalShapes = movedShapes.map((s) => {
    if (s.id !== id || s.targetSource !== "auto") return s;
    const links = computeAutoTargetLinks(s, movedShapes, state.frame.scale_factor);
    return { ...s, fromIds: links.fromIds, toIds: links.toIds };
  });
  const recordUndo = options.recordUndo ?? true;
  const history = recordUndo
    ? pushUndo(state)
    : { undoStack: state.undoStack, redoStack: state.redoStack };
  return { ...state, shapes: finalShapes, ...history };
}

export interface RecropResult {
  state: CanvasSessionState;
  droppedShapes: number;
  droppedRedactions: number;
}

export function recropSessionWithReport(
  state: CanvasSessionState,
  nextCropPx: CropPx
): RecropResult {
  const nx = Math.max(0, Math.min(state.frame.width_px - 2, Math.floor(nextCropPx[0])));
  const ny = Math.max(0, Math.min(state.frame.height_px - 2, Math.floor(nextCropPx[1])));
  const nw = Math.max(2, Math.min(state.frame.width_px - nx, Math.ceil(nextCropPx[2])));
  const nh = Math.max(2, Math.min(state.frame.height_px - ny, Math.ceil(nextCropPx[3])));
  const normalized: CropPx = [nx, ny, nw, nh];
  const [ox, oy, ow, oh] = state.frame.crop_px;
  if (nx === ox && ny === oy && nw === ow && nh === oh) {
    return { state, droppedShapes: 0, droppedRedactions: 0 };
  }

  const dx = ox - nx;
  const dy = oy - ny;
  let droppedShapes = 0;
  let droppedRedactions = 0;

  const keptShapes: EditableShape[] = [];
  for (const s of state.shapes) {
    const shifted = s.displayPointsPx.map(([x, y]) => [x + dx, y + dy] as PointPx);
    if (s.kind === "point") {
      const pt = shifted[0];
      if (!pt || pt[0] < 0 || pt[0] > nw || pt[1] < 0 || pt[1] > nh) {
        droppedShapes++;
        continue;
      }
      keptShapes.push({
        ...s,
        displayPointsPx: [[pt[0], pt[1]]],
        rawPoints: [{ x: pt[0], y: pt[1] }]
      });
      continue;
    }

    if (s.kind === "arrow" || s.kind === "line") {
      const start = shifted[0];
      const end = shifted[shifted.length - 1];
      const inBounds = (p?: PointPx) =>
        Boolean(p && p[0] >= 0 && p[0] <= nw && p[1] >= 0 && p[1] <= nh);
      if (!inBounds(start) || !inBounds(end)) {
        droppedShapes++;
        continue;
      }
    }
    const [bx, by, bw, bh] = computeBBoxPx(shifted);
    const overlaps = bx + bw > 0 && bx < nw && by + bh > 0 && by < nh;
    if (!overlaps) {
      droppedShapes++;
      continue;
    }
    const clampedPts: PointPx[] = shifted.map(([x, y]) => [clamp(x, 0, nw), clamp(y, 0, nh)]);
    const clampedRaw: RawPoint[] = s.rawPoints.map((p) => ({
      ...p,
      x: clamp(p.x + dx, 0, nw),
      y: clamp(p.y + dy, 0, nh)
    }));
    const displayPointsPx =
      s.kind === "rect" || s.kind === "ellipse"
        ? rebuildPointsForKind(
            clampedPts.map(([x, y]) => ({ x, y })),
            s.kind,
            state.frame.scale_factor
          )
        : clampedPts;
    keptShapes.push({
      ...s,
      displayPointsPx,
      rawPoints: clampedRaw
    });
  }

  const pruned = pruneDanglingLinks(keptShapes);
  const relinkedShapes = pruned.map((s) => {
    if (s.targetSource !== "auto" || (s.kind !== "arrow" && s.kind !== "line")) return s;
    const links = computeAutoTargetLinks(s, pruned, state.frame.scale_factor);
    return { ...s, fromIds: links.fromIds, toIds: links.toIds };
  });

  const keptRedactions: EditableRedaction[] = [];
  for (const r of state.redactions) {
    const x1 = clamp(r.bboxPx[0] + dx, 0, nw);
    const y1 = clamp(r.bboxPx[1] + dy, 0, nh);
    const x2 = clamp(r.bboxPx[0] + r.bboxPx[2] + dx, 0, nw);
    const y2 = clamp(r.bboxPx[1] + r.bboxPx[3] + dy, 0, nh);
    if (x2 - x1 < 1 || y2 - y1 < 1) {
      droppedRedactions++;
      continue;
    }
    keptRedactions.push({ ...r, bboxPx: [x1, y1, x2 - x1, y2 - y1] });
  }

  const keptShapeIds = new Set(relinkedShapes.map((s) => s.id));
  const keptRedactionIds = new Set(keptRedactions.map((r) => r.id));
  const { undoStack, redoStack } = pushUndo(state);
  return {
    state: {
      ...state,
      frame: { ...state.frame, crop_px: normalized },
      shapes: relinkedShapes,
      redactions: keptRedactions,
      selectedShapeId:
        state.selectedShapeId && keptShapeIds.has(state.selectedShapeId)
          ? state.selectedShapeId
          : null,
      selectedRedactionId:
        state.selectedRedactionId && keptRedactionIds.has(state.selectedRedactionId)
          ? state.selectedRedactionId
          : null,
      undoStack,
      redoStack
    },
    droppedShapes,
    droppedRedactions
  };
}

export function recropSession(
  state: CanvasSessionState,
  nextCropPx: CropPx
): CanvasSessionState {
  return recropSessionWithReport(state, nextCropPx).state;
}

export function deleteSelectedItem(state: CanvasSessionState): CanvasSessionState {
  if (state.selectedShapeId) {
    const id = state.selectedShapeId;
    const { undoStack, redoStack } = pushUndo(state);
    const remaining = pruneDanglingLinks(state.shapes.filter((s) => s.id !== id));
    return {
      ...state,
      shapes: remaining,
      selectedShapeId: remaining[remaining.length - 1]?.id ?? null,
      undoStack,
      redoStack
    };
  }
  if (state.selectedRedactionId) {
    const id = state.selectedRedactionId;
    const { undoStack, redoStack } = pushUndo(state);
    const remaining = state.redactions.filter((r) => r.id !== id);
    return {
      ...state,
      redactions: remaining,
      selectedRedactionId: remaining[remaining.length - 1]?.id ?? null,
      undoStack,
      redoStack
    };
  }
  return state;
}

export function setGlobalMemo(
  state: CanvasSessionState,
  memo: string | null
): CanvasSessionState {
  const normalized = memo || null;
  if (state.globalMemo === normalized) return state;
  const { undoStack, redoStack } = pushUndo(state);
  return {
    ...state,
    globalMemo: normalized,
    undoStack,
    redoStack
  };
}

/**
 * Live edit of the global memo (every keystroke): no undo entry, spaces kept as typed.
 * End the edit with `commitGlobalMemo` (confirm / blur) or revert with the value it started from.
 */
export function setGlobalMemoDraft(
  state: CanvasSessionState,
  memo: string | null
): CanvasSessionState {
  const normalized = memo || null;
  if (state.globalMemo === normalized) return state;
  return { ...state, globalMemo: normalized };
}

/**
 * Ends a global memo edit that started from `before`: one undo entry restoring `before` when
 * the memo changed, none otherwise.
 */
export function commitGlobalMemo(
  state: CanvasSessionState,
  before: string | null
): CanvasSessionState {
  const previous = before || null;
  if (state.globalMemo === previous) return state;
  const { undoStack, redoStack } = pushUndo({ ...state, globalMemo: previous });
  return { ...state, undoStack, redoStack };
}

export function undoSession(state: CanvasSessionState): CanvasSessionState {
  if (state.undoStack.length === 0) return state;
  const prev = state.undoStack[state.undoStack.length - 1]!;
  const current = cloneSnapshot(state);
  return {
    ...state,
    frame: { ...state.frame, crop_px: prev.cropPx },
    shapes: prev.shapes,
    redactions: prev.redactions,
    globalMemo: prev.globalMemo,
    selectedShapeId: prev.selectedShapeId,
    selectedRedactionId: prev.selectedRedactionId,
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [...state.redoStack, current].slice(-100)
  };
}

export function redoSession(state: CanvasSessionState): CanvasSessionState {
  if (state.redoStack.length === 0) return state;
  const next = state.redoStack[state.redoStack.length - 1]!;
  const current = cloneSnapshot(state);
  return {
    ...state,
    frame: { ...state.frame, crop_px: next.cropPx },
    shapes: next.shapes,
    redactions: next.redactions,
    globalMemo: next.globalMemo,
    selectedShapeId: next.selectedShapeId,
    selectedRedactionId: next.selectedRedactionId,
    undoStack: [...state.undoStack, current].slice(-100),
    redoStack: state.redoStack.slice(0, -1)
  };
}

export function exportSessionGeometry(
  state: CanvasSessionState,
  exportResolutionPreset: ExportResolutionPreset = "original"
): GeometryDocumentV2 {
  return buildGeometryDocumentV2({
    captureId: state.captureId,
    frame: state.frame,
    shapes: state.shapes,
    redactions: state.redactions,
    globalMemo: state.globalMemo,
    exportResolutionPreset
  });
}
