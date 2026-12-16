import type {
  AgentHostId,
  Direction8,
  GeometryDocumentV1,
  GeometryShape,
  GridCell,
  OutputLanguage,
  OutputProfileId,
  SemanticRole,
  ShapeKind
} from "../types.js";

export interface Mode0FormatOptions {
  profile: OutputProfileId;
  host?: AgentHostId;
  language?: OutputLanguage;
  /** Default false so first-time users without installed skills get self-contained text. */
  skillInstalled?: boolean;
  /** Local annotated PNG path included only for local_cli_agent profile when available. */
  imagePath?: string | null;
  /** Convert Windows path C:\... to /mnt/c/... when pasting into WSL terminals. */
  wslPath?: boolean;
}

const HOST_SKILL_PREFIX: Record<AgentHostId, string | null> = {
  claude_code: "/drawprompt",
  codex: "$drawprompt",
  antigravity: "/drawprompt",
  opencode: "/drawprompt",
  kiro: "/drawprompt",
  generic: null
};

const SEMANTIC_KO: Record<SemanticRole, string> = {
  unspecified: "미지정",
  target: "대상 지정",
  subject_motion: "피사체 이동",
  camera_motion: "카메라 움직임",
  composition: "목표 구도"
};

const SEMANTIC_EN: Record<SemanticRole, string> = {
  unspecified: "unspecified",
  target: "target",
  subject_motion: "subject motion",
  camera_motion: "camera motion",
  composition: "target composition"
};

const KIND_KO: Record<ShapeKind, string> = {
  arrow: "화살표",
  line: "선",
  rect: "사각형",
  ellipse: "원",
  lasso: "라쏘"
};

const KIND_EN: Record<ShapeKind, string> = {
  arrow: "arrow",
  line: "line",
  rect: "rectangle",
  ellipse: "ellipse",
  lasso: "lasso"
};

const GRID_KO: Record<GridCell, string> = {
  "top-left": "좌상단",
  "top-center": "중상단",
  "top-right": "우상단",
  "middle-left": "좌중단",
  center: "중앙",
  "middle-right": "우중단",
  "bottom-left": "좌하단",
  "bottom-center": "중하단",
  "bottom-right": "우하단"
};

const DIR_KO: Record<Direction8, string> = {
  right: "오른쪽",
  "down-right": "오른쪽 아래",
  down: "아래쪽",
  "down-left": "왼쪽 아래",
  left: "왼쪽",
  "up-left": "왼쪽 위",
  up: "위쪽",
  "up-right": "오른쪽 위"
};

export function toWslPath(winPath: string): string {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(winPath);
  if (!match) return winPath;
  const drive = match[1]!.toLowerCase();
  const rest = match[2]!.replaceAll("\\", "/");
  return `/mnt/${drive}/${rest}`;
}

export function maskSensitiveText(text: string): string {
  return text
    .replace(/\b(sk-(?:proj-|ant-)?)[A-Za-z0-9_-]{20,}\b/g, "$1***REDACTED***")
    .replace(/\b(Bearer\s+)[A-Za-z0-9._-]{16,}\b/gi, "$1***REDACTED***")
    .replace(/\b(gh[pousr]_)[A-Za-z0-9]{20,}\b/g, "$1***REDACTED***")
    .replace(
      /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
      "***PRIVATE_KEY_REDACTED***"
    );
}

function shapeNumberById(doc: GeometryDocumentV1, id: string): string {
  const found = doc.shapes.find((s) => s.id === id);
  return found ? String(found.n) : id;
}

function describeShapeKo(shape: GeometryShape, doc: GeometryDocumentV1): string {
  const role = SEMANTIC_KO[shape.semantic];
  const kind = KIND_KO[shape.kind];
  const grid = GRID_KO[shape.grid];
  const [bx, by, bw, bh] = shape.bbox;
  const parts: string[] = [`- ${shape.n}) [${role} / ${kind}]`];

  if (shape.kind === "arrow" && shape.arrow) {
    const dir = DIR_KO[shape.arrow.direction_8];
    const pctLen = (shape.arrow.length_ratio * 100).toFixed(1);
    const rot =
      shape.arrow.rotation_dir === "cw"
        ? ", 시계방향 회전"
        : shape.arrow.rotation_dir === "ccw"
          ? ", 반시계방향 회전"
          : "";
    const fromText =
      shape.from_ids.length > 0
        ? `${shape.from_ids.map((id) => `${shapeNumberById(doc, id)}번`).join(",")} 대상에서 `
        : `${grid}에서 `;
    const toText =
      shape.to_ids.length > 0
        ? ` → ${shape.to_ids.map((id) => `${shapeNumberById(doc, id)}번`).join(",")} 대상으로`
        : "";
    parts.push(
      `${fromText}${dir}(${shape.arrow.angle_deg}°, 대각선 대비 ${pctLen}%${rot})${toText} 지시`
    );
  } else {
    parts.push(
      `위치: ${grid} (${bx.toFixed(1)}%, ${by.toFixed(1)}%, ${bw.toFixed(1)}%×${bh.toFixed(1)}%)`
    );
  }

  if (shape.memo) {
    parts.push(`· 메모: "${maskSensitiveText(shape.memo)}"`);
  }
  return parts.join(" ");
}

function describeShapeEn(shape: GeometryShape, doc: GeometryDocumentV1): string {
  const role = SEMANTIC_EN[shape.semantic];
  const kind = KIND_EN[shape.kind];
  const [bx, by, bw, bh] = shape.bbox;
  const parts: string[] = [`- ${shape.n}) [${role} / ${kind}]`];

  if (shape.kind === "arrow" && shape.arrow) {
    const pctLen = (shape.arrow.length_ratio * 100).toFixed(1);
    const rot = shape.arrow.rotation_dir ? `, ${shape.arrow.rotation_dir} rotation` : "";
    const fromText =
      shape.from_ids.length > 0
        ? `from #${shape.from_ids.map((id) => shapeNumberById(doc, id)).join(",#")} `
        : `from ${shape.grid} `;
    const toText =
      shape.to_ids.length > 0
        ? ` to #${shape.to_ids.map((id) => shapeNumberById(doc, id)).join(",#")}`
        : "";
    parts.push(
      `${fromText}${shape.arrow.direction_8} (${shape.arrow.angle_deg}deg, ${pctLen}% of diagonal${rot})${toText}`
    );
  } else {
    parts.push(
      `region: ${shape.grid} (${bx.toFixed(1)}%, ${by.toFixed(1)}%, ${bw.toFixed(1)}%x${bh.toFixed(1)}%)`
    );
  }

  if (shape.memo) {
    parts.push(`| memo: "${maskSensitiveText(shape.memo)}"`);
  }
  return parts.join(" ");
}

function detectAmbiguities(doc: GeometryDocumentV1, lang: OutputLanguage): string[] {
  const notes: string[] = [];
  const unspecifiedArrows = doc.shapes.filter(
    (s) => s.kind === "arrow" && s.semantic === "unspecified" && !s.memo
  );
  if (unspecifiedArrows.length > 0) {
    const nums = unspecifiedArrows.map((s) => `#${s.n}`).join(", ");
    notes.push(
      lang === "ko"
        ? `의미와 메모가 없는 화살표(${nums})가 있습니다. 피사체 이동·카메라 이동·UI 배치 중 의도를 먼저 확인하세요.`
        : `Arrows without explicit role or memo (${nums}): confirm whether they indicate subject motion, camera motion, or UI layout.`
    );
  }
  return notes;
}

export function formatMode0Output(
  doc: GeometryDocumentV1,
  options: Mode0FormatOptions
): string {
  const lang: OutputLanguage = options.language ?? "ko";
  const host: AgentHostId = options.host ?? "generic";
  const skillInstalled = options.skillInstalled ?? false;
  const lines: string[] = [];

  if (options.profile === "local_cli_agent" && skillInstalled) {
    const prefix = HOST_SKILL_PREFIX[host];
    if (prefix) lines.push(prefix);
  }

  lines.push("drawprompt-format: 1");

  if (lang === "ko") {
    lines.push("[언어] ko");
    if (options.profile === "local_cli_agent" && options.imagePath) {
      const displayPath = options.wslPath
        ? toWslPath(options.imagePath)
        : options.imagePath;
      lines.push(`[참고 이미지] ${displayPath}`);
    }

    if (options.profile === "video_image_tool") {
      lines.push(
        "[작업 요청] 첨부한 주석 이미지와 아래 관측 기하 정보를 바탕으로 AI 영상·이미지 생성 툴에 바로 입력할 순수 자연어 프롬프트로 변환해 주세요."
      );
    } else {
      lines.push(
        "[작업 요청] 아래 주석 이미지와 관측된 기하 정보를 바탕으로 수정 의도를 해석해 주세요. 모호하거나 충돌하는 항목은 실행 전 먼저 확인하세요."
      );
    }

    lines.push("[관측 정보]");
    if (doc.shapes.length === 0) {
      lines.push("- (표시된 도형 없음)");
    } else {
      for (const s of doc.shapes) {
        lines.push(describeShapeKo(s, doc));
      }
    }

    if (doc.global_memo) {
      lines.push(`[전체 메모] ${maskSensitiveText(doc.global_memo)}`);
    }
    if (doc.redactions.length > 0) {
      lines.push(
        `[가려진 영역] 민감 정보 보호를 위해 ${doc.redactions.length}개 영역이 불투명 처리되었습니다.`
      );
    }

    const ambiguities = detectAmbiguities(doc, "ko");
    if (ambiguities.length > 0) {
      lines.push("[확인 필요]");
      for (const note of ambiguities) lines.push(`- ${note}`);
    }

    lines.push(
      "[실행 조건] 대상·행동이 모호하거나 충돌하면 실행 전 반드시 확인하고, 대상 에이전트의 기존 승인·보안 정책 범위에서만 진행합니다."
    );
  } else {
    lines.push("[Language] en");
    if (options.profile === "local_cli_agent" && options.imagePath) {
      const displayPath = options.wslPath
        ? toWslPath(options.imagePath)
        : options.imagePath;
      lines.push(`[Reference Image] ${displayPath}`);
    }

    if (options.profile === "video_image_tool") {
      lines.push(
        "[Task] Using the annotated image and observed geometry below, write a clean natural-language prompt ready for an AI video/image generation tool."
      );
    } else {
      lines.push(
        "[Task] Interpret the visual edit intent from the annotated image and observed geometry below. Confirm any ambiguous or conflicting details before acting."
      );
    }

    lines.push("[Observed Geometry]");
    if (doc.shapes.length === 0) {
      lines.push("- (no shapes annotated)");
    } else {
      for (const s of doc.shapes) {
        lines.push(describeShapeEn(s, doc));
      }
    }

    if (doc.global_memo) {
      lines.push(`[Global Note] ${maskSensitiveText(doc.global_memo)}`);
    }
    if (doc.redactions.length > 0) {
      lines.push(
        `[Redactions] ${doc.redactions.length} sensitive region(s) were opaquely masked.`
      );
    }

    const ambiguities = detectAmbiguities(doc, "en");
    if (ambiguities.length > 0) {
      lines.push("[Needs Confirmation]");
      for (const note of ambiguities) lines.push(`- ${note}`);
    }

    lines.push(
      "[Execution Policy] Always confirm when target or action is ambiguous/conflicting, and operate strictly within the host agent's existing approval policy."
    );
  }

  return lines.join("\n");
}
