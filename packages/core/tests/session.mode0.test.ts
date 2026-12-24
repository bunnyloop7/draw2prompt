import { describe, expect, it } from "vitest";
import {
  addPinShape,
  addRedactionBox,
  addStrokeShape,
  commitGlobalMemo,
  computeArrowCurveApex,
  computeExportDimensions,
  createCanvasSession,
  cycleShapeKind,
  DEFAULT_LANGUAGE,
  deleteSelectedItem,
  ERROR_CATALOG,
  exportSessionGeometry,
  formatMode0Output,
  getUiMessages,
  isImeComposing,
  LANGUAGE_OPTIONS,
  maskSensitiveText,
  moveSelectedEndpoint,
  moveSelectedItem,
  recropSessionWithReport,
  redoSession,
  resizeSelectedItem,
  resolveShortcutCommand,
  setGlobalMemo,
  setGlobalMemoDraft,
  setManualShapeLinks,
  setShapeKind,
  snapPoint45,
  SUPPORTED_LANGUAGES,
  toWslPath,
  UI_MESSAGES,
  undoSession,
  updateShapeMemo,
  updateShapeSemantic,
  validateGeometryIntegrity,
  type ErrorCode,
  type RawPoint
} from "../src/index.js";

function makeRect(x: number, y: number, w: number, h: number): RawPoint[] {
  const pts: RawPoint[] = [];
  const edge = (x1: number, y1: number, x2: number, y2: number) => {
    for (let i = 0; i < 10; i++) {
      const t = i / 10;
      pts.push({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t });
    }
  };
  edge(x, y, x + w, y);
  edge(x + w, y, x + w, y + h);
  edge(x + w, y + h, x, y + h);
  edge(x, y + h, x, y);
  pts.push({ x: x + 1, y: y + 1 });
  return pts;
}

function makeLine(x1: number, y1: number, x2: number, y2: number): RawPoint[] {
  return [
    { x: x1, y: y1 },
    { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
    { x: x2, y: y2 }
  ];
}

describe("session state, immutable numbering, target linking, undo/redo, IME", () => {
  const baseFrame = {
    source: "screen" as const,
    width_px: 1920,
    height_px: 1080,
    crop_px: [0, 0, 1920, 1080] as [number, number, number, number],
    scale_factor: 1
  };

  it("auto-links from_ids/to_ids to smallest containing target and supports manual override", () => {
    let s = createCanvasSession("cap_links_1", baseFrame);
    // Large outer box s1
    s = addStrokeShape(s, makeRect(50, 50, 400, 400));
    // Smaller inner box s2
    s = addStrokeShape(s, makeRect(100, 100, 100, 100));
    // Destination box s3
    s = addStrokeShape(s, makeRect(700, 100, 150, 150));
    // Arrow from inside s2 to inside s3 -> should pick s2 (smaller than s1) and s3
    s = addStrokeShape(s, makeLine(150, 150, 760, 170));

    const arrow = s.shapes[3]!;
    expect(arrow.fromIds).toEqual(["s2"]);
    expect(arrow.toIds).toEqual(["s3"]);
    expect(arrow.targetSource).toBe("auto");

    // Manual override changes targetSource to "user"
    s = setManualShapeLinks(s, arrow.id, ["s1"], []);
    expect(s.shapes[3]?.fromIds).toEqual(["s1"]);
    expect(s.shapes[3]?.toIds).toEqual([]);
    expect(s.shapes[3]?.targetSource).toBe("user");
  });

  it("keeps shape numbers immutable on delete, prunes dangling links, and restores via Undo/Redo", () => {
    let s = createCanvasSession("cap_undo_1", baseFrame);
    s = addStrokeShape(s, makeRect(100, 100, 120, 120)); // s1, n=1
    s = addStrokeShape(s, makeLine(150, 150, 500, 150)); // s2, n=2 (links to s1)
    s = updateShapeMemo(s, "s2", "오른쪽 이동");
    s = updateShapeSemantic(s, "s2", "subject_motion");
    s = addRedactionBox(s, [1500, 20, 300, 80]); // r1

    // Delete s1 -> s2 stays n=2 and loses dangling link to s1
    s = { ...s, selectedShapeId: "s1", selectedRedactionId: null };
    s = deleteSelectedItem(s);
    expect(s.shapes.map((x) => x.n)).toEqual([2]);
    expect(s.shapes[0]?.fromIds).toEqual([]);

    // Adding a new shape gets n=3 (never reuses 1)
    s = addStrokeShape(s, makeLine(200, 300, 400, 300));
    expect(s.shapes.map((x) => x.n)).toEqual([2, 3]);

    // Undo restores before s3, then before s1 deletion
    s = undoSession(s);
    expect(s.shapes.map((x) => x.n)).toEqual([2]);
    s = undoSession(s);
    expect(s.shapes.map((x) => x.n)).toEqual([1, 2]);
    expect(s.shapes[1]?.fromIds).toEqual(["s1"]);

    // Redo re-applies deletion
    s = redoSession(s);
    expect(s.shapes.map((x) => x.n)).toEqual([2]);

    // Kind cycling via Tab preserves rawPoints
    s = cycleShapeKind(s, "s2");
    expect(s.shapes[0]?.kind).toBe("lasso");

    const doc = exportSessionGeometry(s);
    expect(validateGeometryIntegrity(doc)).toEqual([]);
  });

  it("nudges selected shapes and redactions within crop bounds while preserving numbers, memos, manual links and undo", () => {
    let s = createCanvasSession("cap_nudge", { ...baseFrame, crop_px: [0, 0, 400, 300] });
    s = addStrokeShape(s, makeRect(40, 50, 80, 60)); // s1
    s = updateShapeMemo(s, "s1", "Button");
    s = addStrokeShape(s, makeLine(80, 80, 240, 80)); // s2 (auto-linked from s1)
    expect(s.shapes[1]?.fromIds).toEqual(["s1"]);
    const s2Before = structuredClone(s.shapes[1]!);

    // Nudge arrow s2 right by 200px -> clamped so x=240 reaches cropW=400 (delta=160), leaving s1 so auto-link clears
    const movedArrow = moveSelectedItem(s, 200, 10);
    expect(movedArrow.shapes[1]?.n).toBe(2);
    expect(movedArrow.shapes[1]?.displayPointsPx).toEqual([[240, 90], [400, 90]]);
    expect(movedArrow.shapes[1]?.fromIds).toEqual([]);
    // Already against the right edge -> further right nudge is a no-op (no undo entry)
    expect(moveSelectedItem(movedArrow, 10, 0)).toBe(movedArrow);

    // Held repeat ticks with recordUndo: false coalesce into the preceding undo step
    const heldStep = moveSelectedItem(movedArrow, 0, 15, { recordUndo: false });
    expect(heldStep.shapes[1]?.displayPointsPx).toEqual([[240, 105], [400, 105]]);
    expect(undoSession(heldStep).shapes[1]).toEqual(s2Before);

    // Manual link stays intact when moving the target shape
    let manual = setManualShapeLinks(s, "s2", ["s1"], []);
    manual = { ...manual, selectedShapeId: "s1" };
    manual = moveSelectedItem(manual, -100, -100); // clamps to (0, 0)
    expect(manual.shapes[0]?.n).toBe(1);
    expect(manual.shapes[0]?.memo).toBe("Button");
    expect(manual.shapes[0]?.displayPointsPx[0]).toEqual([0, 0]);
    expect(manual.shapes[1]?.fromIds).toEqual(["s1"]);
    expect(manual.shapes[1]?.targetSource).toBe("user");
    // Cycling kind after move rebuilds at the moved position (rawPoints moved too)
    const cycled = setShapeKind(manual, "s1", "ellipse");
    expect(Math.min(...cycled.shapes[0]!.displayPointsPx.map((p) => p[0]))).toBeCloseTo(0, 5);

    // Redaction nudging clamps cleanly and keeps dimensions intact
    let red = addRedactionBox(s, [300, 200, 80, 60]);
    red = moveSelectedItem(red, 50, 80); // max dx = 20, max dy = 40
    expect(red.redactions[0]?.bboxPx).toEqual([320, 240, 80, 60]);
    expect(undoSession(red).redactions[0]?.bboxPx).toEqual([300, 200, 80, 60]);
    expect(validateGeometryIntegrity(exportSessionGeometry(red))).toEqual([]);
  });

  it("locates an unlinked arrow by its tail, even when the bounding box is centered", () => {
    const s = addStrokeShape(createCanvasSession("cap_tail", { ...baseFrame, crop_px: [310, 250, 800, 400] }),
      makeLine(40, 40, 760, 360));
    const doc = exportSessionGeometry(s);
    expect(doc.shapes[0]?.grid).toBe("center");
    for (const [language, origin] of [["en", "from top-left"], ["ko", "좌상단에서"],
      ["ja", "左上から"], ["zh", "从左上出发"]] as const) {
      const text = formatMode0Output(doc, { profile: "local_cli_agent", language });
      expect(text).toContain(origin);
      expect(text).toContain("800 × 400 px");
      expect(text).toContain("(5%, 10%) → (95%, 90%)");
      expect(text).not.toContain("1920");
    }
  });

  it("keeps line endpoints and link provenance without implying motion, including after undo", () => {
    let s = createCanvasSession("cap_line", { ...baseFrame, crop_px: [100, 20, 800, 400] });
    s = addStrokeShape(s, makeRect(0, 0, 100, 100));
    s = addStrokeShape(s, makeRect(670, 290, 120, 100));
    s = addStrokeShape(s, makeLine(40, 40, 760, 360));
    s = setShapeKind(s, "s3", "line");
    const output = () => formatMode0Output(exportSessionGeometry(s), {
      profile: "gui_web_vlm", purpose: "external"
    }).split("\n").find(line => line.startsWith("- 3)"))!;
    expect(output()).toContain("auto");
    expect(output()).toContain("A (5%, 10%) #1 · B (95%, 90%) #2");
    expect(output()).not.toContain("→");
    s = setManualShapeLinks(s, "s3", ["s2"], []);
    expect(output()).toContain("manual");
    expect(output()).toContain("A (5%, 10%) #2 · B (95%, 90%)");
    expect(output()).not.toContain("#1");
    s = deleteSelectedItem({ ...s, selectedShapeId: "s2" });
    expect(output()).not.toContain("#2");
    s = undoSession(s);
    expect(output()).toContain("A (5%, 10%) #2");
  });

  it("preserves spaces while typing a global memo and trims only on export", () => {
    let s = createCanvasSession("cap_memo", baseFrame);
    for (const key of "Move fox  right ") {
      s = setGlobalMemo(s, (s.globalMemo ?? "") + key);
    }

    expect(s.globalMemo).toBe("Move fox  right ");
    expect(exportSessionGeometry(s).global_memo).toBe("Move fox  right");
    expect(exportSessionGeometry(setGlobalMemo(s, "   ")).global_memo).toBeNull();
    expect(setGlobalMemo(s, "").globalMemo).toBeNull();
  });

  it("records one undo entry per global memo edit and restores the start on Esc", () => {
    const start = setGlobalMemo(createCanvasSession("cap_memo_undo", baseFrame), "keep");
    expect(start.undoStack).toHaveLength(1);
    let s = start;
    for (const key of " fox  left ") s = setGlobalMemoDraft(s, (s.globalMemo ?? "") + key);
    expect(s.globalMemo).toBe("keep fox  left ");
    expect(s.undoStack).toHaveLength(1);

    // Confirm (Enter / blur): exactly one entry for the whole edit; spaces kept.
    s = commitGlobalMemo(s, "keep");
    expect(s.undoStack).toHaveLength(2);
    expect(s.globalMemo).toBe("keep fox  left ");
    expect(undoSession(s).globalMemo).toBe("keep");
    expect(redoSession(undoSession(s)).globalMemo).toBe("keep fox  left ");
    // Unchanged edit: no entry.
    expect(commitGlobalMemo(s, "keep fox  left ")).toBe(s);

    // Esc: back to the value the edit started from, no entry, redo kept.
    const undone = undoSession(s);
    let typing = undone;
    for (const key of "xyz") typing = setGlobalMemoDraft(typing, (typing.globalMemo ?? "") + key);
    const cancelled = setGlobalMemoDraft(typing, "keep");
    expect(cancelled.globalMemo).toBe("keep");
    expect(cancelled.undoStack).toEqual(undone.undoStack);
    expect(cancelled.redoStack).toHaveLength(1);
    // Clearing the memo is one entry, and an empty draft is null.
    const cleared = commitGlobalMemo(setGlobalMemoDraft(start, ""), "keep");
    expect(cleared.globalMemo).toBeNull();
    expect(undoSession(cleared).globalMemo).toBe("keep");
  });

  it("guards Korean IME Enter and maps Korean layout keys via event.code", () => {
    expect(isImeComposing({ code: "Enter", key: "Enter", isComposing: true })).toBe(true);
    expect(isImeComposing({ code: "Enter", key: "Process", keyCode: 229 })).toBe(true);
    expect(
      resolveShortcutCommand(
        { code: "Enter", key: "Enter", isComposing: true },
        "text_edit"
      )
    ).toBeNull();
    expect(
      resolveShortcutCommand(
        { code: "Enter", key: "Enter", keyCode: 229 },
        "canvas"
      )
    ).toBeNull();

    // Korean keyboard layout sends key="ㄷ" with code="KeyE"
    expect(resolveShortcutCommand({ code: "KeyE", key: "ㄷ" }, "canvas")).toBe("open_editor");
    expect(resolveShortcutCommand({ code: "KeyM", key: "ㅡ" }, "canvas")).toBe(
      "edit_selected_memo"
    );
    expect(resolveShortcutCommand({ code: "KeyR", key: "ㄱ" }, "canvas")).toBe(
      "toggle_redact_tool"
    );
    expect(
      resolveShortcutCommand({ code: "Enter", key: "Enter", shiftKey: true }, "canvas")
    ).toBe("confirm_copy_secondary");
    expect(
      resolveShortcutCommand({ code: "KeyZ", key: "ㅋ", ctrlKey: true }, "canvas")
    ).toBe("undo");
    expect(
      resolveShortcutCommand(
        { code: "KeyZ", key: "ㅋ", ctrlKey: true, shiftKey: true },
        "canvas"
      )
    ).toBe("redo");
  });
});

describe("Mode 0 prompt formatting, security masking, and error catalog", () => {
  it("keeps drawprompt-format: 1 for v1-compatible docs and emits format: 2 when v2 features are used", () => {
    let s = createCanvasSession("cap_fmt_1", {
      source: "screen",
      width_px: 1920,
      height_px: 1080,
      crop_px: [0, 0, 1920, 1080],
      scale_factor: 1
    });
    s = addStrokeShape(s, makeLine(200, 400, 800, 400));
    s = setGlobalMemo(s, "배경 유지");
    s = addRedactionBox(s, [10, 10, 200, 60]);

    const doc = exportSessionGeometry(s);

    const koDefault = formatMode0Output(doc, {
      profile: "local_cli_agent",
      host: "claude_code",
      language: "ko",
      imagePath: "C:\\tmp\\cap_fmt_1.png"
    });
    expect(koDefault.startsWith("drawprompt-format: 1")).toBe(true);
    expect(koDefault).not.toContain("/drawprompt\n");
    expect(koDefault).toContain("[참고 이미지] C:\\tmp\\cap_fmt_1.png");
    expect(koDefault).toContain("[가려진 영역]");
    expect(koDefault).toContain("[확인 필요]");

    const codexWsl = formatMode0Output(doc, {
      profile: "local_cli_agent",
      host: "codex",
      language: "en",
      skillInstalled: true,
      imagePath: "C:\\tmp\\cap_fmt_1.png",
      wslPath: true
    });
    expect(codexWsl.startsWith("$drawprompt\ndrawprompt-format: 1")).toBe(true);

    const v2Scaled = formatMode0Output(exportSessionGeometry(s, "vision_standard"), {
      profile: "local_cli_agent",
      host: "codex",
      language: "en",
      skillInstalled: true
    });
    expect(v2Scaled.startsWith("$drawprompt\ndrawprompt-format: 2")).toBe(true);
    expect(codexWsl).toContain("[Reference Image] /mnt/c/tmp/cap_fmt_1.png");
    expect(codexWsl).toContain("[Redactions] 1 sensitive region(s)");

    // Video/image tool profile omits local path
    const videoPrompt = formatMode0Output(doc, {
      profile: "video_image_tool",
      language: "en",
      imagePath: "C:\\tmp\\cap_fmt_1.png"
    });
    expect(videoPrompt).not.toContain("[Reference Image]");
    expect(videoPrompt).toContain("AI video/image generation tool");
  });

  it("masks secrets and converts Windows paths to WSL", () => {
    expect(toWslPath("C:\\Users\\<user>\\file.png")).toBe("/mnt/c/Users/<user>/file.png");
    expect(toWslPath("D:\\projects\\cap.png")).toBe("/mnt/d/projects/cap.png");
    const fakeKey = "sk-proj-" + "a".repeat(26);
    const fakeBearer = "Bearer " + "secretTokenValue1234567890";
    const masked = maskSensitiveText(`token ${fakeKey} and ${fakeBearer}`);
    expect(masked).not.toContain("a".repeat(26));
    expect(masked).not.toContain("secretTokenValue1234567890");
    expect(masked).toContain("***REDACTED***");
  });

  it("defaults Mode 0 output to English and formats en, zh, ja, ko cleanly", () => {
    let s = createCanvasSession("cap_fmt_i18n", {
      source: "screen",
      width_px: 1920,
      height_px: 1080,
      crop_px: [0, 0, 1920, 1080],
      scale_factor: 1
    });
    s = addStrokeShape(s, makeLine(200, 400, 800, 400));
    s = setGlobalMemo(s, "Keep camera steady");
    s = addRedactionBox(s, [10, 10, 200, 60]);

    const doc = exportSessionGeometry(s);

    // Default language (omitted) is English
    const defaultOut = formatMode0Output(doc, {
      profile: "local_cli_agent",
      imagePath: "C:\\tmp\\cap_fmt_i18n.png"
    });
    expect(DEFAULT_LANGUAGE).toBe("en");
    expect(defaultOut).toContain("[Language] en");
    expect(defaultOut).toContain("[Reference Image]");
    expect(defaultOut).toContain("[Observed Geometry]");
    expect(defaultOut).toContain("[Needs Confirmation]");

    // Chinese (zh)
    const zhOut = formatMode0Output(doc, {
      profile: "video_image_tool",
      language: "zh"
    });
    expect(zhOut).toContain("[语言] zh");
    expect(zhOut).toContain("[任务请求]");
    expect(zhOut).toContain("[观测信息]");
    expect(zhOut).toContain("[全局备注] Keep camera steady");
    expect(zhOut).toContain("[遮挡区域]");
    expect(zhOut).toContain("[需要确认]");
    expect(zhOut).toContain("[执行条件]");

    // Japanese (ja)
    const jaOut = formatMode0Output(doc, {
      profile: "video_image_tool",
      language: "ja"
    });
    expect(jaOut).toContain("[言語] ja");
    expect(jaOut).toContain("[作業依頼]");
    expect(jaOut).toContain("[観測情報]");
    expect(jaOut).toContain("[全体メモ] Keep camera steady");
    expect(jaOut).toContain("[マスク領域]");
    expect(jaOut).toContain("[要確認]");
    expect(jaOut).toContain("[実行条件]");
  });

  it("contains complete en, zh, ja, ko entries for every ErrorCode and UI dictionary", () => {
    expect(SUPPORTED_LANGUAGES).toEqual(["en", "zh", "ja", "ko"]);
    expect(LANGUAGE_OPTIONS.map((o) => o.code)).toEqual(["en", "zh", "ja", "ko"]);

    const codes = Object.keys(ERROR_CATALOG) as ErrorCode[];
    expect(codes.length).toBeGreaterThanOrEqual(15);
    for (const code of codes) {
      for (const lang of SUPPORTED_LANGUAGES) {
        expect(ERROR_CATALOG[code][lang].cause.length).toBeGreaterThan(4);
        expect(ERROR_CATALOG[code][lang].nextAction.length).toBeGreaterThan(4);
      }
    }

    for (const lang of SUPPORTED_LANGUAGES) {
      const ui = UI_MESSAGES[lang];
      expect(ui.statusMode0Offline.length).toBeGreaterThan(3);
      expect(ui.copyPrimaryBtn.length).toBeGreaterThan(3);
      expect(ui.shapeKinds.arrow.length).toBeGreaterThan(0);
      expect(ui.semanticButtons.target.length).toBeGreaterThan(0);
    }
    expect(getUiMessages(undefined)).toBe(UI_MESSAGES.en);
  });

  it("supports direct resize, endpoint drag, pin shapes, keep_fixed, recrop undo, curved arrows and export presets", () => {
    const baseFrame = {
      source: "screen" as const,
      width_px: 2000,
      height_px: 1000,
      crop_px: [100, 100, 1000, 600] as [number, number, number, number],
      scale_factor: 2
    };
    let s = createCanvasSession("cap_v2_ops", baseFrame);
    s = addPinShape(s, [120, 150]);
    s = updateShapeMemo(s, "s1", "Click here");
    expect(s.shapes[0]?.kind).toBe("point");
    expect(cycleShapeKind(s, "s1")).toBe(s);

    s = { ...s, activeSemantic: "keep_fixed" };
    s = addStrokeShape(s, makeRect(200, 100, 200, 150));
    expect(s.shapes[1]?.semantic).toBe("keep_fixed");
    s = resizeSelectedItem(s, [220, 120, 300, 200]);
    expect(s.shapes[1]?.displayPointsPx[0]).toEqual([220, 120]);
    expect(s.shapes[1]?.displayPointsPx[2]).toEqual([520, 320]);
    expect(undoSession(s).shapes[1]?.displayPointsPx[0]).toEqual([200, 100]);

    const curvedPts: RawPoint[] = [
      { x: 120, y: 150 },
      { x: 300, y: 30 },
      { x: 500, y: 150 }
    ];
    s = { ...s, activeSemantic: "subject_motion" };
    s = addStrokeShape(s, curvedPts);
    expect(s.shapes[2]?.fromIds).toEqual(["s1"]);
    const apex = computeArrowCurveApex(exportSessionGeometry(s).shapes[2]!.points, s.frame.crop_px);
    expect(apex).not.toBeNull();
    expect(formatMode0Output(exportSessionGeometry(s, "logical_1x"), { profile: "local_cli_agent", language: "en" }))
      .toContain("curved via");
    expect(formatMode0Output(exportSessionGeometry(s, "logical_1x"), { profile: "local_cli_agent", language: "en" }))
      .toContain("Export 500 × 300 px");
    expect(formatMode0Output(exportSessionGeometry(s), { profile: "local_cli_agent", language: "ko" }))
      .toContain("고정·변경 금지");
    expect(formatMode0Output(exportSessionGeometry(s), { profile: "local_cli_agent", language: "ko" }))
      .toContain("지점:");

    s = moveSelectedEndpoint(s, "end", [700, 250]);
    expect(s.shapes[2]?.displayPointsPx.at(-1)).toEqual([700, 250]);
    expect(undoSession(s).shapes[2]?.displayPointsPx.at(-1)).toEqual([500, 150]);

    s = addRedactionBox(s, [50, 50, 120, 100]);
    const recropped = recropSessionWithReport(s, [200, 100, 900, 600]);
    expect(recropped.droppedShapes).toBe(0);
    expect(recropped.state.redactions[0]?.bboxPx).toEqual([0, 50, 70, 100]);
    const tight = recropSessionWithReport(recropped.state, [500, 100, 600, 600]);
    expect(tight.droppedShapes).toBe(2);
    expect(tight.state.shapes.map((sh) => sh.n)).toEqual([2]);
    const restored = undoSession(tight.state);
    expect(restored.frame.crop_px).toEqual([200, 100, 900, 600]);
    expect(restored.shapes.map((sh) => sh.n)).toEqual([1, 2, 3]);

    expect(computeExportDimensions([0, 0, 3136, 1568], 2, "original")).toEqual([3136, 1568]);
    expect(computeExportDimensions([0, 0, 3136, 1568], 2, "logical_1x")).toEqual([1568, 784]);
    expect(computeExportDimensions([0, 0, 3136, 1568], 1, "vision_standard")).toEqual([1568, 784]);
    expect(computeExportDimensions([0, 0, 3136, 1568], 1, "max_2048")).toEqual([2048, 1024]);
    const snapped = snapPoint45([0, 0], [100, 10]);
    expect(snapped[1]).toBeCloseTo(0, 5);
  });
});
