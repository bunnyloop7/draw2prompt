import { useLayoutEffect, useRef, type PointerEvent } from "react";
import {
  addRedactionBox, addStrokeShape, clamp, computeAdaptiveStrokeWidth, renderAnnotations,
  renderSelectionReadout, SEMANTIC_COLORS, type CropPx, type RawPoint
} from "@draw2prompt/core";
import { crop, hitTest, rectBetween, snapSource, windowAt, type Frame, type Preferences } from "./model";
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
}

export function Stage({ frame: f, prefs: p, update, link, select, edit, ready, noWindow }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<RawPoint[]>([]);
  const pointer = useRef<number | null>(null);
  const hover = useRef<CropPx | null>(null);
  const raf = useRef(0);
  const s = f.session;
  const t = messages(p.output_language);
  const windowMode = f.selecting && p.last_capture_mode === "window" && f.meta.source === "screen";

  function paint() {
    const el = canvas.current!;
    const [x, y, w, h] = f.selecting ? [0, 0, f.source.width, f.source.height] : s.frame.crop_px;
    if (el.width !== w) el.width = w;
    if (el.height !== h) el.height = h;
    const ctx = el.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(f.source, x, y, w, h, 0, 0, w, h);
    const points = drag.current;
    const box = points.length > 1 ? rectBetween(points[0]!, points.at(-1)!) : null;
    ctx.save();
    if (f.selecting) {
      const region = windowMode ? hover.current : box;
      const stroke = computeAdaptiveStrokeWidth(w, h);
      ctx.fillStyle = "rgba(9,15,25,.48)";
      ctx.fillRect(0, 0, w, h);
      if (region && region[2] && region[3]) {
        ctx.drawImage(f.source, ...region, ...region);
        ctx.lineWidth = stroke;
        ctx.strokeStyle = "#64e4ca";
        ctx.strokeRect(...region);
        renderSelectionReadout(ctx, region, w, h, { strokeWidthPx: stroke });
      }
    } else {
      renderAnnotations(ctx, w, h, s.shapes, s.redactions, {
        selectedShapeId: s.selectedShapeId, selectedRedactionId: s.selectedRedactionId,
        renderMemoLabels: p.render_memo_labels_on_image
      });
      if (box && s.activeTool === "redact") {
        ctx.fillStyle = "#0b0f19";
        ctx.fillRect(...box);
        renderSelectionReadout(ctx, box, w, h, { accentColor: "#38bdf8" });
      } else if (points.length > 1) {
        ctx.beginPath();
        ctx.lineWidth = 4;
        ctx.lineJoin = ctx.lineCap = "round";
        ctx.strokeStyle = SEMANTIC_COLORS[s.activeSemantic];
        ctx.moveTo(points[0]!.x, points[0]!.y);
        for (const pt of points.slice(1)) ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }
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
  }, [f, p]);

  useLayoutEffect(() => {
    // Some WebKit ports quantize pointer coordinates. Keep the canvas origin
    // on a CSS pixel even if flex centring left a fractional offset.
    const el = canvas.current!;
    function align() {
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
  }, [f.selecting]);

  useLayoutEffect(() => {
    canvas.current?.focus({ preventScroll: true });
    if (!ready) return;
    // The stage is painted synchronously above. A parked WebView may suspend rAF.
    // In that case synchronously flush layout and the raster before acknowledging.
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

  function reset() {
    pointer.current = null;
    drag.current = [];
    schedule();
  }

  function finish(e: PointerEvent<HTMLCanvasElement>) {
    if (e.pointerId !== pointer.current) return;
    const end = point(e), start = drag.current[0]!;
    const pts = drag.current;
    if (pts.at(-1)?.x !== end.x || pts.at(-1)?.y !== end.y) pts.push(end);
    reset();
    const box = rectBetween(start, end);
    if (f.selecting) {
      const rect = windowMode ? windowAt(f.meta, end) : box;
      if (!rect) noWindow();
      else if (rect[2] >= 2 && rect[3] >= 2) update(crop(f, rect));
      return;
    }
    const ratio = e.currentTarget.width / e.currentTarget.getBoundingClientRect().width;
    if (link || pts.every(pt => Math.hypot(pt.x - start.x, pt.y - start.y) <= 3 * ratio)) {
      const hit = hitTest(s, [end.x, end.y], 7 * ratio, link);
      const redact = [...s.redactions].reverse().find(({ bboxPx: [x,y,w,h] }) =>
        end.x >= x && end.x <= x + w && end.y >= y && end.y <= y + h);
      select(hit, !hit ? redact?.id : undefined);
    } else {
      const session = s.activeTool === "redact" ? addRedactionBox(s, box)
        : addStrokeShape(s, pts, { edgeSnap: snapSource(f, p.edge_snap_strength_pct) });
      update({ ...f, session });
    }
  }

  return <div className="stage">
    <canvas id="stageCanvas" ref={canvas} tabIndex={0} aria-label={t.editorTab}
      data-tip={link ? t.pick : f.selecting ? windowMode ? t.windowHint : t.tip.region
        : s.activeTool === "redact" ? t.tip.redact : t.tip.draw}
      data-keys={f.selecting ? keyLabel(p, "confirm_copy_primary") : undefined}
      onPointerDown={e => {
        if (pointer.current !== null || e.button !== 0) return;
        e.currentTarget.focus({ preventScroll: true });
        e.currentTarget.setPointerCapture(e.pointerId);
        pointer.current = e.pointerId;
        drag.current = [point(e)];
      }}
      onPointerMove={e => {
        if (windowMode) hover.current = windowAt(f.meta, point(e));
        else if (e.pointerId === pointer.current) drag.current.push(point(e));
        else return;
        schedule();
      }}
      onPointerLeave={() => { if (windowMode) { hover.current = null; schedule(); } }}
      onPointerCancel={reset} onLostPointerCapture={e => { if (pointer.current === e.pointerId) reset(); }}
      onPointerUp={finish}
      onDoubleClick={() => { if (!f.selecting && !link && s.selectedShapeId) edit(s.selectedShapeId); }}/>
    {(link || f.selecting) && <div className="hint" id="cropHint">{link ? t.pick : windowMode ? t.windowHint : t.cropHint.replace("Enter", keyLabel(p, "confirm_copy_primary"))}</div>}
  </div>;
}
