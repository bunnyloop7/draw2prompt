import { useRef } from "react";
import { computeExportDimensions, LANGUAGE_OPTIONS, resolveInternalShortcuts, type CaptureRegionMode, type CropPx, type OutputLanguage } from "@draw2prompt/core";
import type { DefaultEnterBackend } from "../tauriApi";
import { hosts, type ChangePrefs, type Preferences } from "./model";
import { messages } from "./messages";

const paths = {
  capture: "M3 9V5q0-2 2-2h4m6 0h4q2 0 2 2v4m0 6v4q0 2-2 2h-4m-6 0H5q-2 0-2-2v-4M8 12h8m-4-4v8",
  file: "M2 19V6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v10H2zm0-8h20",
  paste: "M8 5H5v16h14V5h-3M8 3h8v4H8zm0 9h8m-8 4h6",
  undo: "M3 10h12a6 6 0 0 1 0 12h-4M9 4l-6 6 6 6",
  redo: "M21 10H9a6 6 0 0 0 0 12h4m2-18 6 6-6 6",
  settings: "M3 6h4m4 0h10M3 17h10m4 0h4M7 3h4v6H7zm6 11h4v6h-4z",
  lock: "M5 10h14v11H5zm3 0V7a4 4 0 1 1 8 0v3m-4 5v2",
  send: "M3 4l18 8-18 8 3-8zM6 12h15",
  redact: "M3 6h18v12H3zM6 15l4-6m0 6 4-6m0 6 4-6",
  memo: "M4 3h16v13l-5 5H4zm11 18v-5h5M8 8h8m-8 4h5",
  layers: "M2 8l10-5 10 5-10 5zm0 4 10 5 10-5M2 16l10 5 10-5",
  arrow: "M4 20 20 4M8 4h12v12",
  line: "M4 20 20 4",
  ellipse: "M21 12a9 8 0 1 1-18 0 9 8 0 1 1 18 0",
  rect: "M3 5h18v14H3z",
  lasso: "M6 17C0 14 1 5 12 4s14 12 0 14q-7 1-6-3c2-4 8 6 2 7",
  copy: "M8 8h12v13H8zM4 16V3h11",
  close: "M6 6l12 12M6 18 18 6",
  back: "M20 12H4m7-7-7 7 7 7",
  edit: "M4 16 16 4l4 4L8 20H4zm9-9 4 4",
  pin: "M12 21s-6-5.5-6-10.5a6 6 0 1 1 12 0C18 15.5 12 21 12 21zm0-8.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  loupe: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 5 5",
  crop: "M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14",
  zoomIn: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 5 5M8 11h6m-3-3v6",
  zoomOut: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 5 5M8 11h6",
  alert: "M12 3 22 20H2zm0 6v5m0 3v.01"
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export function Brand() {
  return <strong className="brand"><svg viewBox="0 0 32 32" width="30" height="30" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="30" height="30" rx="9" fill="currentColor"/>
    <path d="M7 20C5 10 19 5 18 13S4 28 12 18L24 9M17 9h7v7M16 24h9" stroke="#102623"
      strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"/></svg>draw2prompt</strong>;
}

export function FileButton({ label, tip, open }: { label: string; tip: string; open: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <button data-tip={tip} onClick={() => input.current?.click()}><Icon name="file"/>{label}</button>
    <input ref={input} type="file" id="fileInput" accept="image/png,image/jpeg,image/webp,image/bmp" hidden
      onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) open(file);
      }}/>
  </>;
}

export function Language({ lang, change }: { lang: OutputLanguage; change: ChangePrefs }) {
  return <select data-tip={messages(lang).tip.language} aria-label={messages(lang).languageLabel} id="topbarLangSelect" value={lang}
    onChange={e => change({ output_language: e.target.value as OutputLanguage })}>
    {LANGUAGE_OPTIONS.map(o => <option key={o.code} value={o.code}>{o.nativeLabel}</option>)}
  </select>;
}

export function CaptureMode({ prefs: p, select, browser }: {
  prefs: Preferences; select: (mode: CaptureRegionMode) => void; browser?: boolean
}) {
  const t = messages(p.output_language);
  return <select id="captureModeSelect" aria-label={t.captureModeTitle} data-tip={browser ? t.tip.browserMode : t.tip.mode} value={p.last_capture_mode}
    onChange={e => {
      select(e.target.value as CaptureRegionMode);
      e.currentTarget.blur();
    }}>
    <option value="region">{t.captureModeRegion}</option>
    {!browser && <option value="window">{t.captureModeWindow}</option>}
    <option value="fullscreen">{t.captureModeFullscreen}</option>
  </select>;
}

const apple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Display form of a binding: `Mod+KeyZ` -> `Ctrl+Z` (`Cmd+Z` on Apple platforms), `Digit1` -> `1`. */
export function shortcutLabel(binding: string) {
  return binding.replace(/Key(?=[A-Z])|Digit(?=\d)/g, "").replace("Mod+", apple ? "Cmd+" : "Ctrl+");
}

export function keyLabel(p: Preferences, id: keyof ReturnType<typeof resolveInternalShortcuts>) {
  const binding = resolveInternalShortcuts(p.internal_shortcuts)[id][0];
  return binding ? shortcutLabel(binding) : "";
}

export function actionLabel(p: Preferences, backend: DefaultEnterBackend, secondary = false) {
  const t = messages(p.output_language);
  if (backend !== "mode0" && !secondary) return t.analyze + " · Mode " + backend.at(-1);
  const image = (p.active_profile === "gui_web_vlm") !== (secondary && backend === "mode0");
  return (backend !== "mode0" ? "Mode 0 · " : "") + (image ? t.copyImage : t.copyText);
}

export function Profile({ prefs: p, change }: { prefs: Preferences; change?: ChangePrefs }) {
  const t = messages(p.output_language);
  const profiles = { local_cli_agent: t.profileLocalCli, gui_web_vlm: t.profileGuiWeb, video_image_tool: t.profileVideoImage };
  if (!change) return <b>{profiles[p.active_profile]}</b>;
  return <select data-tip={t.tip.profile} id="profileSelect" aria-label={t.profileLabel} value={p.active_profile}
    onChange={e => change({ active_profile: e.target.value as Preferences["active_profile"] })}>
    {Object.entries(profiles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
  </select>;
}

export function StatusBar({ prefs: p, backend, destination, change, selecting, hold }: {
  prefs: Preferences; backend: DefaultEnterBackend; destination?: string; change?: ChangePrefs; selecting?: boolean
  hold?: string;
}) {
  const t = messages(p.output_language);
  const key = keyLabel(p, "confirm_copy_primary");
  return <div className="statusbar" id="statusPill">
    <Profile prefs={p} change={change}/>
    <span><kbd aria-disabled={!!hold}>{key}</kbd>{hold ?? (selecting ? t.captureModeFullscreen : actionLabel(p, backend))}</span>
    <span className={destination ? "outgoing" : "offline"} title={destination}>
      <Icon name={destination ? "send" : "lock"}/>{t.external} <b>{destination || t.externalOff}</b>
    </span>
  </div>;
}

export function OutputOptions({ prefs: p, change, frame }: {
  prefs: Preferences; change: ChangePrefs; frame?: { crop_px: CropPx; scale_factor: number | null }
}) {
  const t = messages(p.output_language);
  const host = p.active_host;
  const size = (preset: Preferences["export_resolution_preset"]) => frame
    ? " · " + computeExportDimensions(frame.crop_px, frame.scale_factor, preset).join(" × ") + " px" : "";
  return <div className="fields">
    <label>{t.hostLabel}<select data-tip={t.tip.host} id="hostSelect" value={host}
      onChange={e => change({ active_host: e.target.value as Preferences["active_host"] })}>
      {Object.entries(hosts).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
    </select></label>
    <label>{t.policy}<select data-tip={t.tip.policy} value={p.execution_policy}
      onChange={e => change({ execution_policy: e.target.value as Preferences["execution_policy"] })}>
      <option value="confirm_first">{t.confirm}</option><option value="fast_proceed">{t.fast}</option>
    </select></label>
    <small>{t.policyHint}</small>
    <label><input type="checkbox" data-tip={t.tip.skill} id="skillToggle" checked={!!p.skill_installed_by_host[host]}
      onChange={e => change({ skill_installed_by_host: { ...p.skill_installed_by_host, [host]: e.target.checked } })}/>
      {t.skillInstalledLabel} · {hosts[host]}</label>
    <label><input type="checkbox" data-tip={t.tip.memoLabels} id="memoLabelToggle" checked={p.render_memo_labels_on_image}
      onChange={e => change({ render_memo_labels_on_image: e.target.checked })}/>{t.renderMemoLabelsLabel}</label>
    <label><input type="checkbox" data-tip={t.tip.wsl} id="wslToggle" checked={p.wsl_path_conversion}
      onChange={e => change({ wsl_path_conversion: e.target.checked })}/>{t.wslPathLabel}</label>
    <label>{t.exportResLabel}<select data-tip={t.tip.exportRes} id="exportResSelect" value={p.export_resolution_preset}
      onChange={e => change({ export_resolution_preset: e.target.value as Preferences["export_resolution_preset"] })}>
      <option value="original">{t.resOriginal}{size("original")}</option>
      <option value="logical_1x">{t.resLogical1x}{size("logical_1x")}</option>
      <option value="vision_standard">{t.resVisionStandard}{size("vision_standard")}</option>
      <option value="vision_high">{t.resVisionHigh}{size("vision_high")}</option>
      <option value="max_2048">{t.resMax2048}{size("max_2048")}</option>
    </select></label>
    <label>{t.coordStyleLabel}<select data-tip={t.tip.coordStyle} id="coordStyleSelect"
      value={p.coordinate_style === "percent_and_px" ? "percent_and_px" : "percent"}
      onChange={e => change({ coordinate_style: e.target.value as Preferences["coordinate_style"] })}>
      <option value="percent">{t.coordPercent}</option>
      <option value="percent_and_px">{t.coordPercentPx}</option>
    </select></label>
  </div>;
}
