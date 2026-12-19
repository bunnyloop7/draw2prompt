import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  cycleShapeKind, deleteSelectedItem, exportSessionGeometry, GLOBAL_MEMO_MAX_LENGTH, moveSelectedItem, redoSession, releaseEdgeSnap,
  resolveInternalShortcuts, resolveShortcutCommand, SEMANTIC_COLORS, setGlobalMemoDraft, commitGlobalMemo, setManualShapeLinks,
  setShapeKind, SHAPE_MEMO_MAX_LENGTH, snapLassoShape, undoSession, updateShapeMemo, updateShapeSemantic, type CanvasSessionState,
  type SemanticRole, type ShapeKind
} from "@draw2prompt/core";
import { actionLabel, Icon, keyLabel, OutputOptions, shortcutLabel } from "./Controls";
import { crop, formatted, safeText, snapSource, type ChangePrefs, type Frame, type Preferences } from "./model";
import { Stage } from "./Stage";
import { messages } from "./messages";
import type { DefaultEnterBackend } from "../tauriApi";

const roles = Object.keys(SEMANTIC_COLORS) as SemanticRole[];
const kinds: ShapeKind[] = ["arrow", "lasso", "line", "rect", "ellipse"];
interface Props {
  frame: Frame;
  prefs: Preferences;
  update: (next: Frame) => void;
  change: ChangePrefs;
  backend: DefaultEnterBackend;
  overlay?: boolean;
  busy?: boolean;
  reviewing?: boolean;
  fallback?: () => void;
  copy: (frame: Frame, secondary: boolean) => void;
  cancel: (frame: Frame) => void;
  expand?: (frame: Frame) => void;
  ready?: (token: string) => void;
  noWindow: () => void;
  extra?: ReactNode;
  download?: () => void;
}

export function Editor({ frame: f, prefs: p, update, change, backend, overlay, copy, cancel, expand,
  ready, noWindow, busy, reviewing, fallback, extra, download }: Props) {
  const s = f.session, t = messages(p.output_language);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [link, setLink] = useState<"from" | "to" | null>(null);
  const [strength, setStrength] = useState<number>();
  const globalInput = useRef<HTMLInputElement>(null);
  const selected = s.shapes.find(shape => shape.id === s.selectedShapeId);
  const shortcuts = resolveInternalShortcuts(p.internal_shortcuts);
  const dimensions = s.frame.crop_px.slice(2).join(" × ");
  const bind = (id: keyof typeof shortcuts) => keyLabel(p, id);
  const keys = (id: keyof typeof shortcuts) => shortcuts[id].map(shortcutLabel).join(" / ");
  const session = (next: CanvasSessionState) => {
    setLink(null);
    update({ ...f, session: next });
  };

  function select(id: string | null, redact?: string) {
    if (selected && link) {
      if (!id || id === selected.id) return;
      const toggle = (ids: string[]) => ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id];
      session(setManualShapeLinks(s, selected.id, link === "from" ? toggle(selected.fromIds) : selected.fromIds,
        link === "to" ? toggle(selected.toIds) : selected.toIds));
    } else session({ ...s, selectedShapeId: id, selectedRedactionId: redact ?? null });
  }

  function edit(id: string) {
    setLink(null);
    setDraft(s.shapes.find(shape => shape.id === id)?.memo ?? "");
    setEditing(id);
  }

  function submit(next: Frame, secondary: boolean) {
    if (busy) return;
    if (next.selecting) {
      change({ last_capture_mode: "fullscreen" });
      update(crop(next, [0, 0, next.source.width, next.source.height]));
    } else copy(next, secondary);
  }

  function draw(role: SemanticRole) { session({ ...s, activeSemantic: role, activeTool: "draw" }); }
  function redact() { session({ ...s, activeTool: s.activeTool === "redact" ? "draw" : "redact" }); }
  function applyMemo() {
    if (!editing) return f;
    const next = { ...f, session: updateShapeMemo(s, editing, draft) };
    setEditing(null);
    update(next);
    return next;
  }

  // Swap the keyboard handler in the same commit as the frame. An Enter
  // dispatched immediately after loading an image must never crop the old one.
  useLayoutEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (busy || e.defaultPrevented) return;
      const el = e.target;
      if (el instanceof HTMLElement && (el.matches("input,select,textarea,[contenteditable=true]") ||
        ((e.code === "Space" || e.code === "Enter") &&
          (el.closest("summary") || (el.closest("button") && el.matches(":focus-visible")))))) return;
      const cmd = resolveShortcutCommand(e, "canvas", shortcuts);
      if (cmd) {
        if (e.repeat || editing) return;
        // Keep native Tab navigation outside the canvas, including the toolbar and dialogs.
        if (e.code === "Tab" && (reviewing || f.selecting || !s.shapes.length ||
          (el !== document.body && !(el instanceof HTMLCanvasElement)))) return;
        e.preventDefault();
        if (reviewing) {
          if (cmd === "confirm_copy_secondary") fallback?.();
          if (cmd === "cancel_overlay") cancel(f);
          return;
        }
        if (cmd === "cancel_overlay") {
          if (link) setLink(null);
          else cancel(f);
        } else if (cmd === "open_editor") {
          if (expand) expand(f);
          else document.querySelector<HTMLElement>(".layers")?.focus();
        } else if (cmd === "confirm_copy_primary" || cmd === "confirm_copy_secondary") {
          submit(f, cmd === "confirm_copy_secondary");
        } else if (!f.selecting) {
          switch (cmd) {
            case "undo": session(undoSession(s)); break;
            case "redo": session(redoSession(s)); break;
            case "cycle_last_shape_kind": session(cycleShapeKind(s)); break;
            case "delete_selected": session(deleteSelectedItem(s)); break;
            case "toggle_redact_tool": redact(); break;
            case "edit_selected_memo":
              if (selected) edit(selected.id);
              else globalInput.current?.focus();
              break;
            case "set_semantic_default": draw("unspecified"); break;
            case "set_semantic_1": draw("target"); break;
            case "set_semantic_2": draw("subject_motion"); break;
            case "set_semantic_3": draw("camera_motion"); break;
            case "set_semantic_4": draw("composition"); break;
          }
        }
        return;
      }
      if (!editing && !reviewing && !f.selecting && (s.selectedShapeId || s.selectedRedactionId) &&
        !e.ctrlKey && !e.metaKey && !e.altKey &&
        (el === document.body || el instanceof HTMLCanvasElement)) {
        const dir = e.code === "ArrowLeft" ? [-1, 0] : e.code === "ArrowRight" ? [1, 0]
          : e.code === "ArrowUp" ? [0, -1] : e.code === "ArrowDown" ? [0, 1] : null;
        if (dir) {
          e.preventDefault();
          const scale = s.frame.scale_factor && s.frame.scale_factor > 0 ? s.frame.scale_factor : 1;
          const step = (e.shiftKey ? 10 : 1) * scale;
          const next = moveSelectedItem(s, dir[0]! * step, dir[1]! * step, { recordUndo: !e.repeat });
          if (next !== s) session(next);
        }
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  const actions = <div className="tools row">
    {!f.selecting && <>
      {roles.map((role, i) => <button key={role} data-semantic={role}
        aria-pressed={s.activeTool === "draw" && s.activeSemantic === role} onClick={() => draw(role)}
        data-tip={t.semanticNames[role] + " · " + t.tip.semantic}
        data-keys={keys(i ? ("set_semantic_" + i) as keyof typeof shortcuts : "set_semantic_default")}>
        <i style={{ background: SEMANTIC_COLORS[role] }}/>{t.semanticNames[role]}
      </button>)}
      <button id="redactBtn" aria-pressed={s.activeTool === "redact"} data-tip={t.tip.redact} data-keys={keys("toggle_redact_tool")} onClick={redact}>
        <Icon name="redact"/>{t.redact}</button>
      <button id="undoBtn" data-tip={t.tip.undo} data-keys={keys("undo")} aria-label={t.undo} disabled={!s.undoStack.length} onClick={() => session(undoSession(s))}><Icon name="undo"/></button>
      <button id="redoBtn" data-tip={t.tip.redo} data-keys={keys("redo")} aria-label={t.redo} disabled={!s.redoStack.length} onClick={() => session(redoSession(s))}><Icon name="redo"/></button>
    </>}
    {expand && <button data-tip={t.tip.expand} data-keys={keys("open_editor")} onClick={() => expand(f)}><Icon name="edit"/>{t.editorTab} <kbd>{bind("open_editor")}</kbd></button>}
    <button data-tip={download ? t.tip.toggleCrop : t.tip.close} data-keys={keys("cancel_overlay")} aria-label={t.cancel} onClick={() => cancel(f)}><Icon name="close"/></button>
  </div>;

  const chips = !f.selecting && (selected || s.selectedRedactionId) && <div id="chipBar" className="chips row">
    {selected && <>
      <b>#{selected.n}</b>
      {kinds.map(kind => <button key={kind} data-kind={kind} data-tip={t.shapeKinds[kind] + " · " + t.tip.kind}
        data-keys={keys("cycle_last_shape_kind")} aria-label={t.shapeKinds[kind]}
        aria-pressed={selected.kind === kind} onClick={() => session(setShapeKind(s, selected.id, kind))}>
        <Icon name={kind}/>{selected.kind === kind && t.shapeKinds[kind]}</button>)}
      {selected.kind === "lasso" && <button data-tip={selected.snapApplied ? t.tip.release : t.tip.snap} disabled={!selected.snapApplied && !p.edge_snap_strength_pct}
        onClick={() => session(selected.snapApplied ? releaseEdgeSnap(s, selected.id)
          : snapLassoShape(s, selected.id, snapSource(f, p.edge_snap_strength_pct)))}>
        {selected.snapApplied ? t.release : t.snap}</button>}
      <button onClick={() => edit(selected.id)} data-tip={t.tip.memo} data-keys={keys("edit_selected_memo")}><Icon name="memo"/>{t.memo}</button>
      {(selected.kind === "line" || selected.kind === "arrow") && (["from", "to"] as const).map(dir => {
        const ids = dir === "from" ? selected.fromIds : selected.toIds;
        return <span className="row" key={dir}>
          <button data-tip={t.tip[dir]} data-link={dir} aria-pressed={link === dir} onClick={() => setLink(link === dir ? null : dir)}>
            {t[dir]} {ids.map(id => "#" + s.shapes.find(item => item.id === id)?.n).join(", ") || "＋"}
          </button>
          {!!ids.length && <button data-tip={t[dir] + " · " + t.tip.unlink} aria-label={dir === "from" ? t.fromLinkNone : t.toLinkNone}
            onClick={() => session(setManualShapeLinks(s, selected.id, dir === "from" ? [] : selected.fromIds,
              dir === "to" ? [] : selected.toIds))}><Icon name="close"/></button>}
        </span>;
      })}
    </>}
    <button className="danger" data-tip={t.tip.delete} data-keys={keys("delete_selected")} onClick={() => session(deleteSelectedItem(s))}>{t.deleteBtn}</button>
  </div>;

  return <main className="workspace" aria-busy={!!busy} onClickCapture={e => {
    if (e.detail && e.target instanceof Element) e.target.closest("button")?.blur();
  }}>
    <div className="board" inert={busy || reviewing}>
      {actions}
      <Stage frame={f} prefs={p} update={update} link={link ? selected?.id : undefined} edit={edit}
        select={select} ready={ready} noWindow={noWindow}/>
      {chips}
      {!f.selecting && <div className="bottom row">
        <input ref={globalInput} id="globalMemoInput" placeholder={t.globalMemoPlaceholder}
          aria-label={t.globalMemoPlaceholder} data-tip={t.globalMemoPlaceholder + " · " + t.tip.editMemo}
          data-keys={!selected ? keys("edit_selected_memo") : undefined} value={s.globalMemo ?? ""}
          maxLength={GLOBAL_MEMO_MAX_LENGTH}
          onFocus={e => { e.target.dataset.original = e.target.value; }}
          onChange={e => session(setGlobalMemoDraft(s, e.target.value))}
          onBlur={e => {
            // Leaving the field confirms the edit: one undo entry for the whole edit.
            const original = e.currentTarget.dataset.original;
            delete e.currentTarget.dataset.original;
            if (original !== undefined) session(commitGlobalMemo(s, original));
          }}
          onKeyDown={e => {
            const cmd = resolveShortcutCommand(e.nativeEvent, "text_edit");
            if (!cmd) return;
            e.preventDefault();
            const input = e.currentTarget, original = input.dataset.original ?? "";
            delete input.dataset.original;
            // Esc restores the value the edit started from without an undo entry.
            const next = cmd === "cancel_text_edit" ? setGlobalMemoDraft(s, original) : commitGlobalMemo(s, original);
            session(next);
            input.blur();
            if (cmd === "confirm_copy_primary") submit({ ...f, session: next }, false);
          }}/>
        {download && <button onClick={download} id="downloadPngBtn" data-tip={t.tip.download}>{t.savePngBtn}</button>}
        <button id="copySecondaryBtn" data-keys={keys("confirm_copy_secondary")}
          data-tip={actionLabel(p, backend, true) + " · " + t.tip.offline} disabled={busy} onClick={() => submit(f, true)}>
          {actionLabel(p, backend, true)} <kbd>{bind("confirm_copy_secondary")}</kbd></button>
        <button className="primary" id="copyPrimaryBtn" data-keys={keys("confirm_copy_primary")}
          data-tip={actionLabel(p, backend) + " · " + (backend === "mode0" ? t.tip.offline : t.tip.analyze)} disabled={busy} onClick={() => submit(f, false)}>
          <Icon name={backend === "mode0" ? "copy" : "send"}/>{actionLabel(p, backend)} <kbd>{bind("confirm_copy_primary")}</kbd></button>
      </div>}
    </div>
    {!overlay && <aside className="inspector">
      {extra}
      <section className="layers" tabIndex={-1} inert={busy || reviewing}>
        <h3><Icon name="layers"/>{t.layers} <small>{dimensions} px</small></h3>
        {!s.shapes.length && !s.redactions.length && <small>{t.empty}</small>}
        <div id="shapeList">
          {s.shapes.map(shape => <button key={shape.id} data-tip={t.tip.layer} aria-pressed={shape === selected} onClick={() => select(shape.id)}
            onDoubleClick={() => edit(shape.id)}>
            <i style={{ background: SEMANTIC_COLORS[shape.semantic] }}/>#{shape.n} {t.shapeKinds[shape.kind]}
            <span>{shape.memo ? safeText(shape.memo) : t.semanticNames[shape.semantic]}</span>
          </button>)}
          {s.redactions.map(r => <button key={r.id} data-tip={t.tip.mask} aria-pressed={s.selectedRedactionId === r.id} onClick={() => select(null, r.id)}>
            <Icon name="redact"/>{t.redact} · {r.id}</button>)}
        </div>
        {selected && <label>{t.semanticColorLabel}
          <select data-tip={t.tip.recolor} value={selected.semantic} onChange={e => session(updateShapeSemantic(s, selected.id, e.target.value as SemanticRole))}>
            {roles.map(role => <option key={role} value={role}>{t.semanticNames[role]}</option>)}
          </select></label>}
        <label>{t.edgeSnapStrengthLabel(strength ?? p.edge_snap_strength_pct)}
          <input data-tip={t.tip.strength} type="range" min="0" max="100" value={strength ?? p.edge_snap_strength_pct}
            onChange={e => setStrength(Number(e.target.value))}
            onPointerUp={e => { change({ edge_snap_strength_pct: Number(e.currentTarget.value) }); setStrength(undefined); }}
            onKeyUp={e => { change({ edge_snap_strength_pct: Number(e.currentTarget.value) }); setStrength(undefined); }}/>
        </label>
        {selected?.kind === "lasso" && <button data-tip={t.tip.snap} disabled={!p.edge_snap_strength_pct}
          onClick={() => session(snapLassoShape(s, selected.id, snapSource(f, p.edge_snap_strength_pct)))}>
          {t.edgeSnapBtn(p.edge_snap_strength_pct)}</button>}
        <small>{t.snapHint}</small>
      </section>
      <details open><summary data-tip={t.mode0PreviewTitle + " · " + t.tip.toggle}>{t.mode0PreviewTitle}</summary><pre id="promptPreview">{formatted(s, p, "preview")}</pre></details>
      <details><summary data-tip={t.geometryJsonTitle + " · " + t.tip.toggle}>{t.geometryJsonTitle}</summary><pre id="jsonPreview">{JSON.stringify(exportSessionGeometry(s),
        (key, value) => (key === "memo" || key === "global_memo") && typeof value === "string" ? safeText(value) : value, 2)}</pre></details>
      <details open={!!download} inert={busy || reviewing}><summary data-tip={t.outputProfileSettingsTitle + " · " + t.tip.toggle}>{t.outputProfileSettingsTitle}</summary><OutputOptions prefs={p} change={change}/></details>
    </aside>}
    {editing && <div className="scrim"><div role="dialog" aria-label={t.memo} className="dialog">
      <h3><Icon name="memo"/>{t.memo} #{selected?.n}</h3>
      <input autoFocus id="shapeMemo" data-tip={t.memo + " · " + t.tip.editMemo} value={draft} maxLength={SHAPE_MEMO_MAX_LENGTH} placeholder={t.shapeMemoPlaceholder(selected?.n ?? 0)}
        onChange={e => setDraft(e.target.value)} onKeyDown={e => {
          const cmd = resolveShortcutCommand(e.nativeEvent, "text_edit");
          if (!cmd) return;
          e.preventDefault();
          if (cmd === "cancel_text_edit") setEditing(null);
          else {
            const next = applyMemo();
            if (cmd === "confirm_copy_primary") submit(next, false);
          }
        }}/>
      <div className="row"><button data-tip={t.tip.cancelMemo} data-keys="Esc" onClick={() => setEditing(null)}>{t.cancel}</button>
        <button className="primary" data-tip={t.tip.saveMemo} data-keys="Enter" onClick={applyMemo}>{t.save} <kbd>Enter</kbd></button></div>
    </div></div>}
  </main>;
}
