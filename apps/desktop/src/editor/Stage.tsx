import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type PointerEvent } from "react";
import {
  addPinShape, addRedactionBox, addStrokeShape, clamp, computeAdaptiveStrokeWidth, computeBBoxPx,
  getSelectionHandles, moveSelectedEndpoint, moveSelectedItem, recropSessionWithReport, renderAnnotations,
  renderLoupe, renderSelectionReadout, resizeSelectedItem, SEMANTIC_COLORS, snapPoint45,
  type CropPx, type HandleId, type PointPx, type RawPoint
} from "@draw2prompt/core";
import { crop, hitTest, recallRegion, rectBetween, rememberRegion, snapSource, windowAt, type Frame, type Preferences } from "./model";
import { keyLabel } from "./Controls";
import { messages } from "./messages";

interface Props {
  frame: Frame;
  prefs: Preferences;
  update: (f: Frame) => void;
  link?: string;
  select: (shape: string | null, redact?: string) => void;
  edit: (id: string) => void;
  ready?: (token: string) => void;
  noWindow: () => void;
  recropping?: boolean;
  onRecropDone?: (dropped: number) => void;
  showLoupe?: boolean;
  zoom: number;
  pan: [number, number];
  setZoom: (next: number) => void;
  setPan: (next: [number, number]) => void;
  cursorHexRef?: MutableRefObject<string | null>;
}

type DragAction =
  | { kind: "stroke" }
  | { kind: "pan"; startClient: [number, number]; origPan: [number, number] }
  | { kind: "move"; lastPt: PointPx; moved: boolean }
  | { kind: "resize"; handle: Exclude<HandleId, "start" | "end">; origBox: [number, number, number, number]; moved: boolean }
  | { kind: "endpoint"; handle: "start" | "end"; anchor: PointPx; moved: boolean };

function computeResizedBox(
  orig: [number, number, number, number],
  handle: Exclude<HandleId, "start" | "end">,
  pt: PointPx,
  square: boolean
): [number, number, number, number] {
  let x1 = orig[0], y1 = orig[1], x2 = orig[0] + orig[2], y2 = orig[1] + orig[3];
  if (handle.includes("w")) x1 = pt[0];
  if (handle.includes("e")) x2 = pt[0];
  if (handle.includes("n")) y1 = pt[1];
  if (handle.includes("s")) y2 = pt[1];
  let nx = Math.min(x1, x2), ny = Math.min(y1, y2), nw = Math.abs(x2 - x1), nh = Math.abs(y2 - y1);
  if (square && handle.length === 2) {
    const side = Math.max(nw, nh);
    nx = handle.includes("w") ? orig[0] + orig[2] - side : orig[0];
    ny = handle.includes("n") ? orig[1] + orig[3] - side : orig[1];
    nw = side;
    nh = side;
  }
  return [nx, ny, nw, nh];
}

export function Stage({
  frame: f, prefs: p, update, link, select, edit, ready, noWindow,
  recropping, onRecropDone, showLoupe, zoom, pan, setZoom, setPan, cursorHexRef
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const selectingRef = useRef(false);
  const drag = useRef<RawPoint[]>([]);
  const pointer = useRef<number | null>(null);
  const action = useRef<DragAction | null>(null);
  const hover = useRef<CropPx | null>(null);
  const cursorPx = useRef<PointPx | null>(null);
  const raf = useRef(0);
  const frameRef = useRef(f);
  frameRef.current = f;
  const [spaceDown, setSpaceDown] = useState(false);
  const [cursorStyle, setCursorStyle] = useState<string>("crosshair");
  const s = f.session;
  const t = messages(p.output_language);
  const selecting = f.selecting || !!recropping;
  selectingRef.current = selecting;
  const windowMode = f.selecting && !recropping && p.last_capture_mode === "window" && f.meta.source === "screen";
  const directEdit = s.activeTool !== "redact" || !s.selectedShapeId;

  useEffect(() => {
    setZoom(1);
    setPan([0, 0]);
  }, [f.meta.frame_token]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    function onWheel(e: globalThis.WheelEvent) {
      if (selectingRef.current || (!e.ctrlKey && !e.metaKey)) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const next = clamp(Math.round(zoomRef.current * factor * 100) / 100, 0.5, 6);
      setZoom(next);
      if (next === 1) setPan([0, 0]);
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.code !== "Space") return;
      const el = e.target;
      if (el instanceof HTMLElement && el.matches("input,select,textarea,button,[contenteditable=true]")) return;
      setSpaceDown(e.type === "keydown");
    }
    const onBlur = () => setSpaceDown(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  function sampleRgb(px: PointPx): [number, number, number] {
    const [ox, oy] = selecting ? [0, 0] : [s.frame.crop_px[0], s.frame.crop_px[1]];
    const sx = clamp(Math.floor(ox + px[0]), 0, Math.max(0, f.source.width - 1));
    const sy = clamp(Math.floor(oy + px[1]), 0, Math.max(0, f.source.height - 1));
    const d = f.source.getContext("2d")!.getImageData(sx, sy, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!];
  }

  function paint() {
    const el = canvas.current;
    if (!el) return;
    const cur = frameRef.current;
    const cs = cur.session;
    const isSel = cur.selecting || !!recropping;
    const [x, y, w, h] = isSel ? [0, 0, cur.source.width, cur.source.height] : cs.frame.crop_px;
    if (el.width !== w) el.width = w;
    if (el.height !== h) el.height = h;
    const ctx = el.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(cur.source, x, y, w, h, 0, 0, w, h);
    const points = drag.current;
    const box = points.length > 1 ? rectBetween(points[0]!, points.at(-1)!) : null;
    ctx.save();
    if (isSel) {
      const region = windowMode ? hover.current : box;
      const stroke = computeAdaptiveStrokeWidth(w, h);
      ctx.fillStyle = "rgba(9,15,25,.48)";
      ctx.fillRect(0, 0, w, h);
      const prior = recropping ? cs.frame.crop_px : windowMode ? null : recallRegion(cur);
      if (prior && !region) {
        ctx.drawImage(cur.source, ...prior, ...prior);
        ctx.lineWidth = stroke;
        ctx.strokeStyle = "#94a3b8";
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(...prior);
        ctx.setLineDash([]);
      }
      if (region && region[2] && region[3]) {
        ctx.drawImage(cur.source, ...region, ...region);
        ctx.lineWidth = stroke;
        ctx.strokeStyle = "#64e4ca";
        ctx.strokeRect(...region);
        renderSelectionReadout(ctx, region, w, h, { strokeWidthPx: stroke });
      }
    } else {
      renderAnnotations(ctx, w, h, cs.shapes, cs.redactions, {
        selectedShapeId: cs.selectedShapeId, selectedRedactionId: cs.selectedRedactionId,
        renderMemoLabels: p.render_memo_labels_on_image,
        showHandles: true
      });
      if (action.current?.kind === "stroke") {
        if (box && cs.activeTool === "redact") {
          ctx.fillStyle = "#0b0f19";
          ctx.fillRect(...box);
          renderSelectionReadout(ctx, box, w, h, { accentColor: "#38bdf8" });
        } else if (points.length > 1 && cs.activeTool === "draw") {
          ctx.beginPath();
          ctx.lineWidth = 4;
          ctx.lineJoin = ctx.lineCap = "round";
          ctx.strokeStyle = SEMANTIC_COLORS[cs.activeSemantic];
          ctx.moveTo(points[0]!.x, points[0]!.y);
          for (const pt of points.slice(1)) ctx.lineTo(pt.x, pt.y);
          ctx.stroke();
        }
      }
    }
    if (showLoupe && cursorPx.current) {
      const rgb = sampleRgb(cursorPx.current);
      renderLoupe(ctx, cur.source, isSel ? [0, 0] : [x, y], cursorPx.current, rgb, w, h);
    }
    ctx.restore();
  }

  function schedule() {
    if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; paint(); });
  }

  useLayoutEffect(() => {
    hover.current = null;
    paint();
    return () => { cancelAnimationFrame(raf.current); raf.current = 0; };
  }, [f, p, recropping, showLoupe]);

  useLayoutEffect(() => {
    const el = canvas.current!;
    function align() {
      if (zoom !== 1 || pan[0] !== 0 || pan[1] !== 0) {
        el.style.transform = `translate(${pan[0]}px, ${pan[1]}px) scale(${zoom})`;
        return;
      }
      el.style.transform = "";
      const box = el.getBoundingClientRect();
      el.style.transform = "translate(" + (Math.round(box.left) - box.left) + "px," +
        (Math.round(box.top) - box.top) + "px)";
    }
    const observer = new ResizeObserver(align);
    observer.observe(el.parentElement!);
    observer.observe(el);
    align();
    return () => observer.disconnect();
  }, [selecting, zoom, pan]);

  useLayoutEffect(() => {
    canvas.current?.focus({ preventScroll: true });
    if (!ready) return;
    let id = 0, done = false;
    const report = () => {
      if (done || !canvas.current?.getBoundingClientRect().width) return;
      done = true;
      ready(f.meta.frame_token);
    };
    id = requestAnimationFrame(() => { id = requestAnimationFrame(report); });
    const timer = window.setTimeout(() => {
      if (!done) canvas.current?.getContext("2d")?.getImageData(0, 0, 1, 1);
      report();
    }, 140);
    return () => { cancelAnimationFrame(id); clearTimeout(timer); };
  }, [f.meta.frame_token]);

  function point(e: PointerEvent<HTMLCanvasElement>): RawPoint {
    const el = e.currentTarget, rect = el.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) * el.width / rect.width, 0, el.width),
      y: clamp((e.clientY - rect.top) * el.height / rect.height, 0, el.height),
      altHeld: e.altKey
    };
  }

  function findHandle(pt: PointPx, ratio: number) {
    const cur = frameRef.current.session;
    const handles = getSelectionHandles(cur.shapes, cur.redactions, cur.selectedShapeId, cur.selectedRedactionId);
    const tol = 10 * ratio;
    for (const h of handles) {
      if (Math.hypot(pt[0] - h.x, pt[1] - h.y) <= tol) return h;
    }
    return null;
  }

  function hitsSelectedBody(pt: PointPx, ratio: number): boolean {
    const cur = frameRef.current.session;
    if (cur.selectedShapeId) {
      return hitTest(cur, pt, 7 * ratio) === cur.selectedShapeId;
    }
    if (cur.selectedRedactionId) {
      const r = cur.redactions.find(item => item.id === cur.selectedRedactionId);
      if (r) {
        const [x, y, w, h] = r.bboxPx;
        return pt[0] >= x && pt[0] <= x + w && pt[1] >= y && pt[1] <= y + h;
      }
    }
    return false;
  }

  function updateCursorColor(pt: PointPx) {
    cursorPx.current = pt;
    if (cursorHexRef) {
      const rgb = sampleRgb(pt);
      cursorHexRef.current = "#" + rgb.map(c => c.toString(16).padStart(2, "0")).join("").toUpperCase();
    }
  }

  function reset() {
    pointer.current = null;
    action.current = null;
    drag.current = [];
    schedule();
  }

  function finish(e: PointerEvent<HTMLCanvasElement>) {
    if (e.pointerId !== pointer.current) return;
    const end = point(e), start = drag.current[0]!;
    const pts = drag.current;
    const act = action.current;
    if (pts.at(-1)?.x !== end.x || pts.at(-1)?.y !== end.y) {
      if (e.shiftKey && act?.kind === "stroke" && !selecting && s.activeTool === "draw") {
        const snapped = snapPoint45([start.x, start.y], [end.x, end.y]);
        pts.push({ x: snapped[0], y: snapped[1], altHeld: end.altHeld });
      } else {
        pts.push(end);
      }
    }
    reset();

    if (!act || act.kind === "pan") return;
    if (act.kind === "resize" || act.kind === "endpoint") return;
    if (act.kind === "move") {
      if (act.moved) return;
      const ratio = e.currentTarget.width / e.currentTarget.getBoundingClientRect().width;
      const hit = hitTest(s, [end.x, end.y], 7 * ratio, link);
      const redact = [...s.redactions].reverse().find(({ bboxPx: [x, y, w, h] }) =>
        end.x >= x && end.x <= x + w && end.y >= y && end.y <= y + h);
      select(hit, !hit ? redact?.id : undefined);
      return;
    }

    const box = rectBetween(start, end);
    if (selecting) {
      const rect = windowMode ? windowAt(f.meta, end) : box;
      if (!rect) noWindow();
      else if (rect[2] >= 2 && rect[3] >= 2) {
        if (!windowMode) rememberRegion(f, rect);
        if (recropping) {
          const res = recropSessionWithReport(s, rect);
          update({ ...f, selecting: false, session: res.state });
          onRecropDone?.(res.droppedShapes + res.droppedRedactions);
        } else {
          update(crop(f, rect));
        }
      }
      return;
    }

    const ratio = e.currentTarget.width / e.currentTarget.getBoundingClientRect().width;
    if (!link && s.activeTool === "pin" && pts.every(pt => Math.hypot(pt.x - start.x, pt.y - start.y) <= 6 * ratio)) {
      update({ ...f, session: addPinShape(s, [end.x, end.y]) });
      return;
    }

    if (link || pts.every(pt => Math.hypot(pt.x - start.x, pt.y - start.y) <= 3 * ratio)) {
      const hit = hitTest(s, [end.x, end.y], 7 * ratio, link);
      const redact = [...s.redactions].reverse().find(({ bboxPx: [x, y, w, h] }) =>
        end.x >= x && end.x <= x + w && end.y >= y && end.y <= y + h);
      select(hit, !hit ? redact?.id : undefined);
    } else {
      const finalPts = e.shiftKey && s.activeTool === "draw"
        ? [start, { ...end, x: snapPoint45([start.x, start.y], [end.x, end.y])[0], y: snapPoint45([start.x, start.y], [end.x, end.y])[1] }]
        : pts;
      const session = s.activeTool === "redact" ? addRedactionBox(s, box)
        : addStrokeShape(s, finalPts, { edgeSnap: snapSource(f, p.edge_snap_strength_pct) });
      update({ ...f, session });
    }
  }

  return <div className="stage" ref={stageRef}>
    <canvas id="stageCanvas" ref={canvas} tabIndex={0} aria-label={t.editorTab}
      style={{ cursor: spaceDown ? "grab" : cursorStyle }}
      data-tip={link ? t.pick : selecting ? windowMode ? t.windowHint : t.tip.region
        : s.activeTool === "redact" ? t.tip.redact : s.activeTool === "pin" ? t.tip.pin : t.tip.draw}
      data-keys={selecting ? keyLabel(p, "confirm_copy_primary") : undefined}
      onPointerDown={e => {
        if (pointer.current !== null) return;
        if (e.button === 1 || (e.button === 0 && spaceDown && !selecting)) {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          pointer.current = e.pointerId;
          action.current = { kind: "pan", startClient: [e.clientX, e.clientY], origPan: pan };
          return;
        }
        if (e.button !== 0) return;
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        pointer.current = e.pointerId;
        const pt = point(e);
        drag.current = [pt];
        updateCursorColor([pt.x, pt.y]);

        if (!selecting && !link && directEdit) {
          const ratio = e.currentTarget.width / e.currentTarget.getBoundingClientRect().width;
          const handle = findHandle([pt.x, pt.y], ratio);
          if (handle) {
            if (handle.id === "start" || handle.id === "end") {
              const shape = s.shapes.find(item => item.id === s.selectedShapeId);
              const other = shape ? (handle.id === "start" ? shape.displayPointsPx.at(-1)! : shape.displayPointsPx[0]!) : [pt.x, pt.y] as PointPx;
              action.current = { kind: "endpoint", handle: handle.id, anchor: other, moved: false };
              return;
            }
            const shape = s.shapes.find(item => item.id === s.selectedShapeId);
            const red = s.redactions.find(item => item.id === s.selectedRedactionId);
            const origBox = shape ? computeBBoxPx(shape.displayPointsPx) : red ? red.bboxPx : null;
            if (origBox) {
              action.current = { kind: "resize", handle: handle.id, origBox: [...origBox] as [number, number, number, number], moved: false };
              return;
            }
          }
          if (s.activeTool !== "pin" && hitsSelectedBody([pt.x, pt.y], ratio)) {
            action.current = { kind: "move", lastPt: [pt.x, pt.y], moved: false };
            return;
          }
        }
        action.current = { kind: "stroke" };
      }}
      onPointerMove={e => {
        const pt = point(e);
        updateCursorColor([pt.x, pt.y]);

        if (pointer.current === null) {
          if (windowMode) {
            hover.current = windowAt(f.meta, pt);
            schedule();
          } else if (showLoupe) {
            schedule();
          }
          if (!selecting && !link && directEdit) {
            const ratio = e.currentTarget.width / e.currentTarget.getBoundingClientRect().width;
            const h = findHandle([pt.x, pt.y], ratio);
            if (h) setCursorStyle(h.cursor);
            else if (s.activeTool !== "pin" && hitsSelectedBody([pt.x, pt.y], ratio)) setCursorStyle("move");
            else setCursorStyle("crosshair");
          } else {
            setCursorStyle("crosshair");
          }
          return;
        }

        if (e.pointerId !== pointer.current) return;
        const act = action.current;
        if (!act) return;

        if (act.kind === "pan") {
          setPan([act.origPan[0] + (e.clientX - act.startClient[0]), act.origPan[1] + (e.clientY - act.startClient[1])]);
          return;
        }

        const cur = frameRef.current;
        if (act.kind === "move") {
          const ratio = e.currentTarget.width / e.currentTarget.getBoundingClientRect().width;
          if (!act.moved && Math.hypot(pt.x - act.lastPt[0], pt.y - act.lastPt[1]) <= 3 * ratio) return;
          const dx = pt.x - act.lastPt[0];
          const dy = pt.y - act.lastPt[1];
          const next = moveSelectedItem(cur.session, dx, dy, { recordUndo: !act.moved });
          act.lastPt = [pt.x, pt.y];
          if (next !== cur.session) {
            act.moved = true;
            update({ ...cur, session: next });
          }
          return;
        }

        if (act.kind === "resize") {
          const nextBox = computeResizedBox(act.origBox, act.handle, [pt.x, pt.y], e.shiftKey);
          const next = resizeSelectedItem(cur.session, nextBox, { recordUndo: !act.moved });
          if (next !== cur.session) {
            act.moved = true;
            update({ ...cur, session: next });
          }
          return;
        }

        if (act.kind === "endpoint") {
          const targetPt: PointPx = e.shiftKey ? snapPoint45(act.anchor, [pt.x, pt.y]) : [pt.x, pt.y];
          const next = moveSelectedEndpoint(cur.session, act.handle, targetPt, { recordUndo: !act.moved });
          if (next !== cur.session) {
            act.moved = true;
            update({ ...cur, session: next });
          }
          return;
        }

        if (e.shiftKey && !selecting && cur.session.activeTool === "draw" && drag.current.length >= 1) {
          const start = drag.current[0]!;
          const snapped = snapPoint45([start.x, start.y], [pt.x, pt.y]);
          drag.current = [start, { x: snapped[0], y: snapped[1], altHeld: pt.altHeld }];
        } else {
          drag.current.push(pt);
        }
        schedule();
      }}
      onPointerLeave={() => {
        cursorPx.current = null;
        if (windowMode) hover.current = null;
        schedule();
      }}
      onPointerCancel={reset} onLostPointerCapture={e => { if (pointer.current === e.pointerId) reset(); }}
      onPointerUp={finish}
      onDoubleClick={() => { if (!selecting && !link && s.selectedShapeId) edit(s.selectedShapeId); }}/>
    {(link || selecting) && <div className="hint" id="cropHint">{link ? t.pick : windowMode ? t.windowHint : t.cropHint.replace("Enter", keyLabel(p, "confirm_copy_primary"))}</div>}
  </div>;
}
