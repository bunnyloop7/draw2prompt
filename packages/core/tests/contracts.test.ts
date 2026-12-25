import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addStrokeShape,
  applyEdgeSnapPoints,
  bundlePngPlaceholder,
  CANVAS_COMMAND_IDS,
  createCanvasSession,
  DEFAULT_INTERNAL_SHORTCUTS,
  ERROR_CATALOG,
  exportSessionGeometry,
  formatMode0Output,
  MAX_BUNDLE_IMAGES,
  redoSession,
  REFERENCE_IMAGE_PREFIXES,
  releaseEdgeSnap,
  REQUIRED_CANVAS_COMMANDS,
  resolveInternalShortcuts,
  resolveShortcutCommand,
  setGlobalMemo,
  setShapeKind,
  snapLassoShape,
  TEMP_PNG_PATH_PLACEHOLDER,
  undoSession,
  validateInternalShortcuts,
  yieldBundleDefault,
  type OutputLanguage,
  type PointPx,
  type RawPoint
} from "../src/index.js";

const repo = path.resolve(import.meta.dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(repo, rel), "utf8");

const frame = {
  source: "screen" as const,
  width_px: 1920,
  height_px: 1080,
  crop_px: [0, 0, 1920, 1080] as [number, number, number, number],
  scale_factor: 1
};

function blob(cx: number, cy: number, r: number): RawPoint[] {
  const pts: RawPoint[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const rr = r * (1 + 0.25 * Math.sin(a * 3));
    pts.push({ x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) });
  }
  return pts;
}

function lassoSession() {
  let s = createCanvasSession("cap_snap", frame);
  s = addStrokeShape(s, blob(400, 300, 120));
  const id = s.shapes[0]!.id;
  s = setShapeKind(s, id, "lasso");
  return { s, id };
}

describe("edge snap apply / release with Undo/Redo", () => {
  const snapped: PointPx[] = [
    [300, 200],
    [520, 210],
    [500, 420],
    [290, 400]
  ];

  it("applies a snap as one undoable step without touching rawPoints, and redo re-applies it", () => {
    const { s: base, id } = lassoSession();
    const raw = structuredClone(base.shapes[0]!.rawPoints);
    const handDrawn = structuredClone(base.shapes[0]!.displayPointsPx);
    expect(base.shapes[0]!.kind).toBe("lasso");
    expect(base.shapes[0]!.snapApplied).toBe(false);

    const applied = applyEdgeSnapPoints(base, id, snapped);
    expect(applied.shapes[0]!.snapApplied).toBe(true);
    expect(applied.shapes[0]!.displayPointsPx).toEqual(snapped);
    expect(applied.shapes[0]!.rawPoints).toEqual(raw);

    const undone = undoSession(applied);
    expect(undone.shapes[0]!.snapApplied).toBe(false);
    expect(undone.shapes[0]!.displayPointsPx).toEqual(handDrawn);

    const redone = redoSession(undone);
    expect(redone.shapes[0]!.snapApplied).toBe(true);
    expect(redone.shapes[0]!.displayPointsPx).toEqual(snapped);
  });

  it("release restores the hand-drawn path from rawPoints, sets snapDisabled, and undo brings the snap back", () => {
    const { s: base, id } = lassoSession();
    const raw = structuredClone(base.shapes[0]!.rawPoints);
    const handDrawn = structuredClone(base.shapes[0]!.displayPointsPx);
    const applied = applyEdgeSnapPoints(base, id, snapped);

    const released = releaseEdgeSnap(applied, id);
    const shape = released.shapes[0]!;
    expect(shape.snapApplied).toBe(false);
    expect(shape.snapDisabled).toBe(true);
    expect(shape.rawPoints).toEqual(raw);
    expect(shape.displayPointsPx).toEqual(handDrawn);
    // Releasing again is a no-op (no extra undo entry).
    expect(releaseEdgeSnap(released, id)).toBe(released);

    const back = undoSession(released);
    expect(back.shapes[0]!.snapApplied).toBe(true);
    expect(back.shapes[0]!.snapDisabled).toBe(false);
    expect(back.shapes[0]!.displayPointsPx).toEqual(snapped);
  });

  it("strength 0 and non-lasso shapes never snap", () => {
    const { s, id } = lassoSession();
    const src = { rgba: new Uint8ClampedArray(64 * 64 * 4), width: 64, height: 64, strengthPct: 0 };
    expect(snapLassoShape(s, id, src)).toBe(s);
    const rect = setShapeKind(s, id, "rect");
    expect(applyEdgeSnapPoints(rect, id, snapped)).toBe(rect);
  });
});

describe("Mode 0 execution policy and external purpose", () => {
  const langs: OutputLanguage[] = ["en", "zh", "ja", "ko"];
  const fastMarkers: Record<OutputLanguage, string> = {
    en: "[Execution Policy] Fast proceed",
    zh: "[执行条件] 直接执行",
    ja: "[実行条件] 即時実行",
    ko: "[실행 조건] 바로 진행"
  };

  function doc() {
    let s = createCanvasSession("cap_policy", frame);
    s = addStrokeShape(s, blob(400, 300, 120));
    s = setGlobalMemo(s, "keep  the   spacing");
    return exportSessionGeometry(s);
  }

  it("fast_proceed swaps only the policy line in all four languages; confirm_first is the default", () => {
    const d = doc();
    for (const language of langs) {
      const confirm = formatMode0Output(d, { profile: "local_cli_agent", language });
      const explicitConfirm = formatMode0Output(d, {
        profile: "local_cli_agent",
        language,
        executionPolicy: "confirm_first"
      });
      const fast = formatMode0Output(d, {
        profile: "local_cli_agent",
        language,
        executionPolicy: "fast_proceed"
      });
      expect(explicitConfirm).toBe(confirm);
      expect(confirm).not.toContain(fastMarkers[language]);
      expect(fast).toContain(fastMarkers[language]);
      const diff = fast.split("\n").filter((l, i) => l !== confirm.split("\n")[i]);
      expect(diff).toHaveLength(1);
      // Global memo whitespace is preserved verbatim (3561045).
      expect(fast).toContain("keep  the   spacing");
    }
  });

  it("external purpose drops the temp PNG placeholder, reference-image line, local paths and skill prefixes", () => {
    const d = doc();
    for (const language of langs) {
      for (const host of ["claude_code", "codex"] as const) {
        const clipboard = formatMode0Output(d, {
          profile: "local_cli_agent",
          host,
          language,
          skillInstalled: true,
          imagePath: TEMP_PNG_PATH_PLACEHOLDER
        });
        const external = formatMode0Output(d, {
          profile: "local_cli_agent",
          host,
          language,
          skillInstalled: true,
          imagePath: "C:\\Users\\<user>\\AppData\\cap.png",
          wslPath: true,
          purpose: "external"
        });
        expect(clipboard).toContain(TEMP_PNG_PATH_PLACEHOLDER);
        expect(external).not.toContain(TEMP_PNG_PATH_PLACEHOLDER);
        expect(external).not.toContain("C:\\Users");
        expect(external).not.toContain("/mnt/c/");
        expect(external).not.toMatch(/^[/$]drawprompt/m);
        for (const prefix of REFERENCE_IMAGE_PREFIXES) expect(external).not.toContain(prefix);
      }
    }
  });
});

describe("internal shortcuts (event.code, IME guard, overrides)", () => {
  it("resolves by physical code regardless of the IME character and ignores composition", () => {
    expect(resolveShortcutCommand({ code: "KeyZ", key: "ㅋ", ctrlKey: true }, "canvas")).toBe("undo");
    expect(resolveShortcutCommand({ code: "KeyZ", key: "Z", metaKey: true, shiftKey: true }, "canvas")).toBe("redo");
    expect(resolveShortcutCommand({ code: "KeyE", key: "ㄷ" }, "canvas")).toBe("open_editor");
    expect(resolveShortcutCommand({ code: "KeyZ", key: "ㅋ", ctrlKey: true, isComposing: true }, "canvas")).toBeNull();
    expect(resolveShortcutCommand({ code: "Enter", key: "Process", keyCode: 229 }, "canvas")).toBeNull();
    expect(resolveShortcutCommand({ code: "Enter", key: "Enter" }, "text_edit")).toBe("confirm_text_edit");
    expect(resolveShortcutCommand({ code: "KeyE", key: "e" }, "text_edit")).toBeNull();
  });

  it("applies valid overrides, keeps required commands bound, and reports conflicts", () => {
    const merged = resolveInternalShortcuts({ open_editor: ["Shift+KeyO"], cancel_overlay: [] });
    expect(merged.open_editor).toEqual(["Shift+KeyO"]);
    expect(merged.cancel_overlay).toEqual(DEFAULT_INTERNAL_SHORTCUTS.cancel_overlay);
    expect(resolveShortcutCommand({ code: "KeyO", key: "O", shiftKey: true }, "canvas", merged)).toBe("open_editor");

    expect(validateInternalShortcuts({ open_editor: ["KeyR"] })).toEqual([
      expect.objectContaining({ reason: "conflict", binding: "KeyR" })
    ]);
    expect(validateInternalShortcuts({ cancel_overlay: [] })[0]?.reason).toBe("empty_required");
    expect(validateInternalShortcuts({ nope: ["KeyQ"] })[0]?.reason).toBe("unknown_command");
    expect(validateInternalShortcuts({ undo: ["Ctrl+KeyZ"] })[0]?.reason).toBe("invalid_binding");
    expect(validateInternalShortcuts({})).toEqual([]);
  });

  it("the bundle default B yields to a user key instead of blocking or overwriting it", () => {
    expect(validateInternalShortcuts({ toggle_redact_tool: ["KeyB"] })).toEqual([
      expect.objectContaining({ reason: "conflict", binding: "KeyB", conflictsWith: "toggle_redact_tool" })
    ]);
    const yielded = yieldBundleDefault({ toggle_redact_tool: ["KeyB"] });
    expect(yielded).toEqual({ toggle_redact_tool: ["KeyB"], add_to_bundle: [] });
    expect(validateInternalShortcuts(yielded)).toEqual([]);
    expect(resolveShortcutCommand({ code: "KeyB", key: "b" }, "canvas", resolveInternalShortcuts(yielded))).toBe("toggle_redact_tool");
    const kept = { toggle_redact_tool: ["KeyB"], add_to_bundle: ["KeyB"] };
    expect(yieldBundleDefault(kept)).toBe(kept);
    expect(validateInternalShortcuts(kept)[0]?.reason).toBe("conflict");
    const free = { toggle_pin_tool: ["KeyQ"] };
    expect(yieldBundleDefault(free)).toBe(free);
    expect(resolveShortcutCommand({ code: "KeyB", key: "ㅠ" }, "canvas", resolveInternalShortcuts(free))).toBe("add_to_bundle");
  });

  it("matches the Rust settings validator's command table and defaults", () => {
    const rust = read("apps/desktop/src-tauri/src/storage/mod.rs");
    const list = (name: string) =>
      [...(rust.match(new RegExp(`pub const ${name}: &\\[&str\\] = &\\[([\\s\\S]*?)\\];`))?.[1] ?? "").matchAll(/"([^"]+)"/g)].map(
        (m) => m[1]
      );
    expect(list("CANVAS_COMMAND_IDS")).toEqual([...CANVAS_COMMAND_IDS]);
    expect(list("REQUIRED_CANVAS_COMMANDS")).toEqual([...REQUIRED_CANVAS_COMMANDS]);
    const defaults = rust.match(/fn default_internal_shortcuts[\s\S]*?BTreeMap::from\(\[([\s\S]*?)\n\s*\]\)/)?.[1] ?? "";
    const rustDefaults = Object.fromEntries(
      [...defaults.matchAll(/\("([a-z_0-9]+)", vec!\[([^\]]*)\]\)/g)].map((m) => [
        m[1],
        [...m[2]!.matchAll(/"([^"]+)"/g)].map((b) => b[1])
      ])
    );
    expect(rustDefaults).toEqual(DEFAULT_INTERNAL_SHORTCUTS);
  });
});

describe("TS ↔ Rust contract parity", () => {
  const toScreaming = (pascal: string) => pascal.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();

  it("ErrorCode: Rust enum ⇔ generated ErrorCode.ts ⇔ localized catalog keys (1:1)", () => {
    const rust = read("apps/desktop/src-tauri/src/errors.rs");
    const body = rust.match(/pub enum ErrorCode \{([\s\S]*?)\n\}/)?.[1] ?? "";
    const rustCodes = [...body.matchAll(/^\s*([A-Z][A-Za-z0-9]*),?\s*$/gm)].map((m) => toScreaming(m[1]!)).sort();
    const generated = read("apps/desktop/src/types/generated/ErrorCode.ts");
    const genCodes = [...generated.matchAll(/"([A-Z_0-9]+)"/g)].map((m) => m[1]).sort();
    const catalogCodes = Object.keys(ERROR_CATALOG).sort();

    expect(rustCodes.length).toBeGreaterThanOrEqual(23);
    expect(new Set(rustCodes).size).toBe(rustCodes.length);
    expect(genCodes).toEqual(rustCodes);
    expect(catalogCodes).toEqual(rustCodes);
    for (const code of catalogCodes) {
      const entry = ERROR_CATALOG[code as keyof typeof ERROR_CATALOG];
      for (const lang of ["en", "zh", "ja", "ko"] as const) {
        expect(entry[lang].cause.length, `${code}.${lang}`).toBeGreaterThan(0);
        expect(entry[lang].nextAction.length, `${code}.${lang}`).toBeGreaterThan(0);
      }
    }
  });

  it("external-text sanitizer constants match the Mode 0 formatter", () => {
    const rust = read("apps/desktop/src-tauri/src/providers/external.rs");
    const placeholder = rust.match(/TEMP_PNG_PATH_PLACEHOLDER: &str = "([^"]+)"/)?.[1];
    expect(placeholder).toBe(TEMP_PNG_PATH_PLACEHOLDER);
    const arr = (name: string) =>
      [...(rust.match(new RegExp(`pub const ${name}: \\[&str; \\d+\\] =\\s*\\[([\\s\\S]*?)\\];`))?.[1] ?? "").matchAll(/"([^"]+)"/g)].map(
        (m) => m[1]
      );
    expect(arr("REFERENCE_IMAGE_PREFIXES")).toEqual([...REFERENCE_IMAGE_PREFIXES]);

    // Observed headers (en, zh, ja, ko order) must be exactly what Mode 0 emits.
    const observed = arr("OBSERVED_HEADERS");
    let s = createCanvasSession("cap_hdr", frame);
    s = addStrokeShape(s, blob(400, 300, 120));
    const d = exportSessionGeometry(s);
    (["en", "zh", "ja", "ko"] as const).forEach((language, i) => {
      expect(formatMode0Output(d, { profile: "local_cli_agent", language })).toContain(observed[i]);
    });
    // Skill prefixes stripped by Rust cover every host prefix the formatter can emit.
    const skill = arr("SKILL_PREFIXES");
    for (const host of ["claude_code", "codex", "antigravity", "opencode", "kiro"] as const) {
      const out = formatMode0Output(d, { profile: "local_cli_agent", host, skillInstalled: true });
      const first = out.split("\n")[0]!;
      expect(skill.some((p) => first.startsWith(p)), `${host}: ${first}`).toBe(true);
    }
  });

  it("bundle placeholders and image limit match the Rust bundle store", () => {
    const external = read("apps/desktop/src-tauri/src/providers/external.rs");
    const template = external.match(/fn bundle_png_placeholder\(index: usize\) -> String \{\s*format!\("([^"]+)"\)/)?.[1];
    expect(template?.replace("{index}", "3")).toBe(bundlePngPlaceholder(3));
    expect(bundlePngPlaceholder(1)).not.toContain(TEMP_PNG_PATH_PLACEHOLDER);
    expect(read("apps/desktop/src-tauri/src/handoff/mod.rs")).toContain(`pub const MAX_HANDOFF_IMAGES: usize = ${MAX_BUNDLE_IMAGES};`);
    expect(read("apps/desktop/src-tauri/src/bundle.rs")).toContain("pub const MAX_BUNDLE_IMAGES: usize = MAX_HANDOFF_IMAGES;");
  });
});
