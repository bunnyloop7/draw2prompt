import type {
  ActiveTool,
  CanvasInputMode,
  EditableRedaction,
  EditableShape,
  GeometryDocumentV1,
  GeometryFrame,
  PointPx,
  RawPoint,
  SemanticRole,
  ShapeKind
} from "../types.js";
import { classifyStroke, rebuildPointsForKind } from "../geometry/classify.js";
import { snapLassoToEdges } from "../geometry/edgeSnap.js";
import { buildGeometryDocumentV1 } from "../geometry/export.js";
import { computeAutoTargetLinks, pruneDanglingLinks } from "../geometry/links.js";

interface SessionSnapshot {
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
  if (!shape) return state;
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
  state: CanvasSessionState
): GeometryDocumentV1 {
  return buildGeometryDocumentV1({
    captureId: state.captureId,
    frame: state.frame,
    shapes: state.shapes,
    redactions: state.redactions,
    globalMemo: state.globalMemo
  });
}
