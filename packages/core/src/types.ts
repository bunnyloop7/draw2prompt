export type PointPx = [number, number];
export type PointPct = [number, number];
export type BBoxPct = [number, number, number, number];
export type CropPx = [number, number, number, number];
export type ExportPx = [number, number];
export type ExportResolutionPreset =
  | "original"
  | "logical_1x"
  | "vision_standard"
  | "vision_high"
  | "max_2048";
export type CoordinateStyle = "percent" | "percent_and_px";

export interface RawPoint {
  x: number;
  y: number;
  altHeld?: boolean;
}

export type FrameSource = "screen" | "clipboard" | "file";
export type ShapeKind = "arrow" | "line" | "rect" | "ellipse" | "lasso" | "point";
export type SemanticRole =
  | "unspecified"
  | "target"
  | "subject_motion"
  | "camera_motion"
  | "composition"
  | "keep_fixed";
export type SemanticSource = "user" | "inferred";
export type TargetSource = "auto" | "user";
export type RotationDir = "cw" | "ccw" | null;

export type GridCell =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export type Direction8 =
  | "right"
  | "down-right"
  | "down"
  | "down-left"
  | "left"
  | "up-left"
  | "up"
  | "up-right";

export interface ArrowMetrics {
  start: PointPct;
  end: PointPct;
  angle_deg: number;
  direction_8: Direction8;
  length_ratio: number;
  rotation_dir: RotationDir;
}

export interface GeometryFrame {
  source: FrameSource;
  width_px: number;
  height_px: number;
  crop_px: CropPx;
  scale_factor: number | null;
}

export interface GeometryShape {
  id: string;
  n: number;
  kind: ShapeKind;
  semantic: SemanticRole;
  semantic_source: SemanticSource;
  points: PointPct[];
  bbox: BBoxPct;
  grid: GridCell;
  arrow?: ArrowMetrics;
  from_ids: string[];
  to_ids: string[];
  target_source: TargetSource;
  memo: string | null;
}

export interface GeometryRedaction {
  id: string;
  bbox: BBoxPct;
}

export interface GeometryFrameV2 extends GeometryFrame {
  export_px: ExportPx;
}

export interface GeometryDocumentV1 {
  schema: "draw2prompt/geometry";
  schema_version: 1;
  capture_id: string;
  frame: GeometryFrame;
  shapes: GeometryShape[];
  redactions: GeometryRedaction[];
  global_memo: string | null;
}

export interface GeometryDocumentV2 {
  schema: "draw2prompt/geometry";
  schema_version: 2;
  capture_id: string;
  frame: GeometryFrameV2;
  shapes: GeometryShape[];
  redactions: GeometryRedaction[];
  global_memo: string | null;
}

export type GeometryDocument = GeometryDocumentV1 | GeometryDocumentV2;

export interface EditableShape {
  id: string;
  n: number;
  kind: ShapeKind;
  semantic: SemanticRole;
  semanticSource: SemanticSource;
  rawPoints: RawPoint[];
  /** Physical pixels relative to crop_px origin */
  displayPointsPx: PointPx[];
  fromIds: string[];
  toIds: string[];
  targetSource: TargetSource;
  memo: string | null;
  /** True after the user explicitly released edge snap; displayPointsPx is then rebuilt from rawPoints. */
  snapDisabled: boolean;
  /** True while displayPointsPx holds an edge-snapped polygon (rawPoints stay untouched). */
  snapApplied: boolean;
}

export interface EditableRedaction {
  id: string;
  /** [x, y, width, height] in physical pixels relative to crop_px origin */
  bboxPx: [number, number, number, number];
}

export type CanvasInputMode = "canvas" | "text_edit";
export type CaptureRegionMode = "region" | "window" | "fullscreen";
export type ActiveTool = "draw" | "redact" | "pin";

export type OutputProfileId =
  | "local_cli_agent"
  | "gui_web_vlm"
  | "video_image_tool";

export type AgentHostId =
  | "codex"
  | "claude_code"
  | "antigravity"
  | "opencode"
  | "kiro"
  | "generic";

export type OutputLanguage = "en" | "zh" | "ja" | "ko";

/**
 * Host-agent execution policy embedded in Mode 0 output.
 * - confirm_first (default): summarize and ask before acting.
 * - fast_proceed: proceed on unambiguous requests, but mandatory confirmation still applies
 *   for ambiguity, memo/arrow conflicts, subject-vs-camera uncertainty and approval-gated actions.
 */
export type ExecutionPolicy = "confirm_first" | "fast_proceed";

export const DEFAULT_EXECUTION_POLICY: ExecutionPolicy = "confirm_first";

export const SUPPORTED_LANGUAGES: readonly OutputLanguage[] = [
  "en",
  "zh",
  "ja",
  "ko"
] as const;

export const DEFAULT_LANGUAGE: OutputLanguage = "en";
