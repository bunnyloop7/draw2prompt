import type { CanvasInputMode } from "../types.js";

/** Canvas-mode commands whose key bindings users may customize. */
export type CanvasCommandId =
  | "confirm_copy_primary"
  | "confirm_copy_secondary"
  | "cancel_overlay"
  | "open_editor"
  | "edit_selected_memo"
  | "cycle_last_shape_kind"
  | "delete_selected"
  | "undo"
  | "redo"
  | "set_semantic_1"
  | "set_semantic_2"
  | "set_semantic_3"
  | "set_semantic_4"
  | "set_semantic_5"
  | "set_semantic_default"
  | "toggle_redact_tool"
  | "toggle_pin_tool"
  | "pick_color"
  | "add_to_bundle";

/** Memo text-edit mode commands (fixed bindings: Enter / Esc / Mod+Enter). */
export type TextEditCommandId = "confirm_text_edit" | "cancel_text_edit";

export type CommandId = CanvasCommandId | TextEditCommandId;

export const CANVAS_COMMAND_IDS: readonly CanvasCommandId[] = [
  "confirm_copy_primary",
  "confirm_copy_secondary",
  "cancel_overlay",
  "open_editor",
  "edit_selected_memo",
  "cycle_last_shape_kind",
  "delete_selected",
  "undo",
  "redo",
  "set_semantic_1",
  "set_semantic_2",
  "set_semantic_3",
  "set_semantic_4",
  "set_semantic_5",
  "set_semantic_default",
  "toggle_redact_tool",
  "toggle_pin_tool",
  "pick_color",
  "add_to_bundle"
];

/** Commands that must always keep at least one binding. */
export const REQUIRED_CANVAS_COMMANDS: readonly CanvasCommandId[] = [
  "confirm_copy_primary",
  "cancel_overlay"
];

export interface KeyLikeEvent {
  code: string;
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * IME composition guard covering both Chromium/WebView2 and WebKit (bug 165004).
 */
export function isImeComposing(event: KeyLikeEvent): boolean {
  return Boolean(event.isComposing) || event.keyCode === 229;
}

/**
 * Binding grammar: `[Mod+][Shift+][Alt+]<KeyboardEvent.code>` where Mod means Ctrl (Windows)
 * or Cmd (macOS). Codes are physical (`event.code`) so Korean/Japanese/Chinese IME layouts
 * resolve identically. Mirrored by the Rust settings validator.
 */
const CODE_RE =
  /^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9]|Enter|NumpadEnter|Escape|Tab|Delete|Backspace|Space|Insert|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right)|F(?:[1-9]|1[0-9]|2[0-4])|Minus|Equal|BracketLeft|BracketRight|Semicolon|Quote|Comma|Period|Slash|Backslash|Backquote)$/;

export interface ParsedKeyBinding {
  code: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

export function parseKeyBinding(binding: string): ParsedKeyBinding | null {
  if (typeof binding !== "string" || binding.length === 0 || binding.length > 48) return null;
  const parts = binding.split("+");
  const code = parts.pop();
  if (!code || !CODE_RE.test(code)) return null;
  const parsed: ParsedKeyBinding = { code, mod: false, shift: false, alt: false };
  for (const m of parts) {
    if (m === "Mod" && !parsed.mod) parsed.mod = true;
    else if (m === "Shift" && !parsed.shift) parsed.shift = true;
    else if (m === "Alt" && !parsed.alt) parsed.alt = true;
    else return null;
  }
  return parsed;
}

export function formatKeyBinding(b: ParsedKeyBinding): string {
  return `${b.mod ? "Mod+" : ""}${b.shift ? "Shift+" : ""}${b.alt ? "Alt+" : ""}${b.code}`;
}

export function normalizeKeyBinding(binding: string): string | null {
  const parsed = parseKeyBinding(binding);
  return parsed ? formatKeyBinding(parsed) : null;
}

export type InternalShortcutMap = Readonly<Record<CanvasCommandId, readonly string[]>>;
export type InternalShortcutOverrides = Readonly<Record<string, readonly string[]>>;

export const DEFAULT_INTERNAL_SHORTCUTS: InternalShortcutMap = {
  confirm_copy_primary: ["Enter"],
  confirm_copy_secondary: ["Shift+Enter"],
  cancel_overlay: ["Escape"],
  open_editor: ["KeyE"],
  edit_selected_memo: ["KeyM"],
  cycle_last_shape_kind: ["Tab"],
  delete_selected: ["Delete", "Backspace"],
  undo: ["Mod+KeyZ"],
  redo: ["Mod+Shift+KeyZ", "Mod+KeyY"],
  set_semantic_1: ["Digit1"],
  set_semantic_2: ["Digit2"],
  set_semantic_3: ["Digit3"],
  set_semantic_4: ["Digit4"],
  set_semantic_5: ["Digit5"],
  set_semantic_default: ["Digit0"],
  toggle_redact_tool: ["KeyR"],
  toggle_pin_tool: ["KeyP"],
  pick_color: ["KeyC"],
  add_to_bundle: ["KeyB"]
};

function isCanvasCommand(id: string): id is CanvasCommandId {
  return (CANVAS_COMMAND_IDS as readonly string[]).includes(id);
}

export interface ShortcutValidationIssue {
  command: string;
  binding?: string;
  reason: "unknown_command" | "invalid_binding" | "empty_required" | "conflict";
  conflictsWith?: CanvasCommandId;
}

/**
 * Merges user overrides (settings.internal_shortcuts) over defaults. Unknown commands and
 * invalid bindings are ignored so a corrupt override never disables canvas shortcuts.
 */
export function resolveInternalShortcuts(
  overrides?: InternalShortcutOverrides | null
): InternalShortcutMap {
  const merged: Record<CanvasCommandId, readonly string[]> = { ...DEFAULT_INTERNAL_SHORTCUTS };
  if (!overrides) return merged;
  for (const [command, bindings] of Object.entries(overrides)) {
    if (!isCanvasCommand(command) || !Array.isArray(bindings)) continue;
    const normalized = [
      ...new Set(
        bindings
          .map((b) => normalizeKeyBinding(b))
          .filter((b): b is string => b !== null)
      )
    ];
    // Required commands are never unbound; an override made only of invalid bindings keeps defaults.
    if (normalized.length === 0 && (REQUIRED_CANVAS_COMMANDS.includes(command) || bindings.length > 0)) {
      continue;
    }
    merged[command] = normalized;
  }
  return merged;
}

export function yieldBundleDefault<T extends InternalShortcutOverrides>(overrides: T): T {
  if ("add_to_bundle" in overrides) return overrides;
  const taken = new Set(Object.values(overrides).flatMap((bindings) => bindings.map(normalizeKeyBinding)));
  return DEFAULT_INTERNAL_SHORTCUTS.add_to_bundle.some((b) => taken.has(b)) ? { ...overrides, add_to_bundle: [] } as T : overrides;
}

export function validateInternalShortcuts(
  overrides: InternalShortcutOverrides
): ShortcutValidationIssue[] {
  const issues: ShortcutValidationIssue[] = [];
  for (const [command, bindings] of Object.entries(overrides)) {
    if (!isCanvasCommand(command)) {
      issues.push({ command, reason: "unknown_command" });
      continue;
    }
    for (const b of bindings) {
      if (normalizeKeyBinding(b) === null) {
        issues.push({ command, binding: b, reason: "invalid_binding" });
      }
    }
    if (bindings.length === 0 && REQUIRED_CANVAS_COMMANDS.includes(command)) {
      issues.push({ command, reason: "empty_required" });
    }
  }
  if (issues.length > 0) return issues;

  const merged = resolveInternalShortcuts(overrides);
  const owner = new Map<string, CanvasCommandId>();
  for (const command of CANVAS_COMMAND_IDS) {
    for (const b of merged[command]) {
      const key = normalizeKeyBinding(b);
      if (!key) continue;
      const prev = owner.get(key);
      if (prev && prev !== command) {
        issues.push({ command, binding: key, reason: "conflict", conflictsWith: prev });
      } else {
        owner.set(key, command);
      }
    }
  }
  return issues;
}

export function matchesKeyBinding(event: KeyLikeEvent, binding: ParsedKeyBinding): boolean {
  return (
    event.code === binding.code &&
    Boolean(event.ctrlKey || event.metaKey) === binding.mod &&
    Boolean(event.shiftKey) === binding.shift &&
    Boolean(event.altKey) === binding.alt
  );
}

const parsedCache = new WeakMap<object, ReadonlyArray<[CanvasCommandId, ParsedKeyBinding]>>();

function parsedBindings(map: InternalShortcutMap): ReadonlyArray<[CanvasCommandId, ParsedKeyBinding]> {
  const cached = parsedCache.get(map);
  if (cached) return cached;
  const list: Array<[CanvasCommandId, ParsedKeyBinding]> = [];
  for (const command of CANVAS_COMMAND_IDS) {
    for (const b of map[command] ?? []) {
      const parsed = parseKeyBinding(b);
      if (parsed) list.push([command, parsed]);
    }
  }
  parsedCache.set(map, list);
  return list;
}

/**
 * Resolves keyboard shortcuts using physical event.code so Korean/non-Latin IME
 * states do not break canvas shortcuts. Composition events never resolve to a command.
 * Text-edit mode uses fixed bindings: Enter confirms the memo, Esc cancels the edit,
 * Mod+Enter confirms and copies immediately.
 */
export function resolveShortcutCommand(
  event: KeyLikeEvent,
  inputMode: CanvasInputMode,
  shortcuts: InternalShortcutMap = DEFAULT_INTERNAL_SHORTCUTS
): CommandId | null {
  if (isImeComposing(event)) return null;
  const mod = Boolean(event.ctrlKey || event.metaKey);

  if (inputMode === "text_edit") {
    if (event.code === "Enter" || event.code === "NumpadEnter") {
      if (event.altKey || event.shiftKey) return null;
      return mod ? "confirm_copy_primary" : "confirm_text_edit";
    }
    if (event.code === "Escape" && !mod) return "cancel_text_edit";
    return null;
  }

  for (const [command, binding] of parsedBindings(shortcuts)) {
    if (matchesKeyBinding(event, binding)) return command;
  }
  return null;
}
