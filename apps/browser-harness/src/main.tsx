import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ERROR_CATALOG, normalizeLanguage, type CaptureRegionMode } from "@draw2prompt/core";
import { Brand, CaptureMode, FileButton, Language, StatusBar } from "../../desktop/src/editor/Controls";
import { Tooltip } from "../../desktop/src/editor/Tooltip";
import { Editor } from "../../desktop/src/editor/Editor";
import { crop, exportPng, formatted, makeFrame, type Frame, type Preferences } from "../../desktop/src/editor/model";
import { messages } from "../../desktop/src/editor/messages";
import "../../desktop/src/styles.css";

const langKey = "draw2prompt.language", modeKey = "draw2prompt.lastCaptureMode";
function initial(): Preferences {
  return {
    output_language: normalizeLanguage(new URLSearchParams(location.search).get("lang") ?? localStorage.getItem(langKey)),
    last_capture_mode: localStorage.getItem(modeKey) === "fullscreen" ? "fullscreen" : "region",
    active_profile: "local_cli_agent", active_host: "codex", execution_policy: "confirm_first",
    render_memo_labels_on_image: true, wsl_path_conversion: false, export_resolution_preset: "original",
    coordinate_style: "percent",
    skill_installed_by_host: {}, edge_snap_strength_pct: 50, internal_shortcuts: {}
  };
}

function imageFrame(source: HTMLCanvasElement, kind: "file" | "clipboard", mode: CaptureRegionMode) {
  const id = "cap_" + Date.now().toString(36);
  return makeFrame({ capture_id: id, session_id: id, generation: 0, frame_token: id,
    source: kind, width_px: source.width, height_px: source.height, scale_factor: null,
    windows: [], origin_x: 0, origin_y: 0 }, source, mode);
}

function demo(mode: CaptureRegionMode) {
  const source = document.createElement("canvas");
  source.width = 1280;
  source.height = 720;
  const c = source.getContext("2d")!;
  c.fillStyle = "#e9e9e4";
  c.fillRect(0, 0, 1280, 720);
  c.fillStyle = "#203332";
  c.font = "bold 28px system-ui";
  c.fillText("Forma   /   Studio", 64, 61);
  c.fillStyle = "#944233";
  c.fillRect(880, 24, 370, 56);
  c.fillStyle = "#fff7ec";
  c.font = "600 18px monospace";
  c.fillText("PRIVATE    •    DEMO ACCOUNT", 919, 59);
  c.fillStyle = "#163e3c";
  c.beginPath();
  c.roundRect(80, 125, 420, 470, 24);
  c.fill();
  c.fillStyle = "#ffa471";
  c.beginPath();
  c.arc(290, 324, 141, 0, 2 * Math.PI);
  c.fill();
  c.fillStyle = "#65c7ac";
  c.beginPath();
  c.moveTo(80, 451);
  c.lineTo(251, 306);
  c.lineTo(376, 419);
  c.lineTo(500, 332);
  c.lineTo(500, 491);
  c.lineTo(80, 491);
  c.fill();
  c.fillStyle = "#e6f9ec";
  c.font = "600 33px system-ui";
  c.fillText("01    Coastline", 115, 555);
  c.strokeStyle = "#697d76";
  c.lineWidth = 3;
  c.setLineDash([10, 8]);
  c.beginPath();
  c.roundRect(780, 125, 420, 470, 24);
  c.stroke();
  c.fillStyle = "#45615a";
  c.font = "52px system-ui";
  c.fillText("+", 970, 374);
  return imageFrame(source, "file", mode);
}

function Harness() {
  const [p, set] = useState(initial);
  const [frame, update] = useState(() => demo(p.last_capture_mode));
  const [notice, notify] = useState("");
  const t = messages(p.output_language);
  useEffect(() => {
    document.documentElement.lang = p.output_language;
    localStorage.setItem(langKey, p.output_language);
    localStorage.setItem(modeKey, p.last_capture_mode);
  }, [p]);
  useEffect(() => {
    const timer = setTimeout(() => notify(""), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function open(file: File, kind: "file" | "clipboard") {
    try {
      const bmp = await createImageBitmap(file);
      const source = document.createElement("canvas");
      source.width = bmp.width;
      source.height = bmp.height;
      source.getContext("2d")!.drawImage(bmp, 0, 0);
      bmp.close();
      update(imageFrame(source, kind, p.last_capture_mode));
    } catch { notify(ERROR_CATALOG.IMAGE_INVALID_OR_TOO_LARGE[p.output_language].cause); }
  }

  useEffect(() => {
    function paste(e: ClipboardEvent) {
      const file = [...(e.clipboardData?.files ?? [])].find(item => item.type.startsWith("image/"));
      if (file) void open(file, "clipboard");
    }
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [p]);

  function select(mode: CaptureRegionMode) {
    set({ ...p, last_capture_mode: mode });
    update(mode === "region" ? { ...frame, selecting: true } :
      crop(frame, [0, 0, frame.source.width, frame.source.height]));
  }

  async function copy(f: Frame, secondary: boolean) {
    const image = (p.active_profile === "gui_web_vlm") !== secondary;
    try {
      if (image) await navigator.clipboard.write([new ClipboardItem({ "image/png": exportPng(f, p) })]);
      else await navigator.clipboard.writeText(formatted(f.session, p, "preview"));
      notify(image ? t.statusPngCopied : t.statusMode0Copied);
    } catch { notify(image ? t.statusClipboardImageUnsupported : ERROR_CATALOG.CLIPBOARD_BUSY[p.output_language].cause); }
  }

  async function download() {
    const url = URL.createObjectURL(await exportPng(frame, p));
    const a = document.createElement("a");
    a.href = url;
    a.download = frame.session.captureId + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(t.statusPngSaved);
  }

  function change(patch: Partial<Preferences>) { set(prev => ({ ...prev, ...patch })); }

  return <div className="app harness"
    onDragOver={e => { if ([...(e.dataTransfer?.items ?? [])].some(i => i.kind === "file")) e.preventDefault(); }}
    onDrop={e => {
      const file = [...(e.dataTransfer?.files ?? [])].find(item => item.type.startsWith("image/"));
      if (file) { e.preventDefault(); void open(file, "file"); }
    }}>
    <Tooltip/>
    <header><Brand/><div className="row">
      <FileButton label={t.openImage} tip={t.tip.file} open={file => void open(file, "file")}/>
      <button id="demoBtn" data-tip={t.tip.demo} onClick={() => update(demo(p.last_capture_mode))}>{t.demoScene}</button>
      <CaptureMode prefs={p} select={select} browser/>
      <button id="recropBtn" data-tip={t.tip.recrop} onClick={() => select("region")}>{t.recrop}</button>
    </div><Language lang={p.output_language} change={change}/></header>
    <StatusBar prefs={p} change={change} backend="mode0" selecting={frame.selecting}/>
    <Editor key={frame.meta.frame_token} frame={frame} prefs={p} update={update} change={change} backend="mode0"
      copy={copy} cancel={() => update({ ...frame, selecting: !frame.selecting })} noWindow={() => select("region")} download={download}/>
    {notice && <div className="toast" role="status">{notice}</div>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<Harness/>);
