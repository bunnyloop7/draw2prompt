import { useEffect, type ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ERROR_CATALOG, normalizeLanguage, type CaptureRegionMode } from "@draw2prompt/core";
import { Brand, CaptureMode, Icon, Language, StatusBar } from "./editor/Controls";
import { crop, safeText } from "./editor/model";
import { messages } from "./editor/messages";
import { Editor } from "./editor/Editor";
import { Settings } from "./Settings";
import { tauriApi as api } from "./tauriApi";
import { useDesktop, type Desktop } from "./useDesktop";

function Recent({ d }: { d: Desktop }) {
  const t = messages(d.settings!.output_language);
  if (!d.last && !d.recent) return null;
  return <section className="recent">
    <h3>{t.recent}</h3>
    {d.recent && <button onClick={() => d.act(async () => {
      const result = await api.reopenRecentSession();
      if (result.opened_in === "overlay") await d.summaries();
    })}>{t.reopen} · {d.recent.width_px} × {d.recent.height_px}</button>}
    {d.last && <div className="row">
      {[false, true].map(image => <button key={String(image)} onClick={() => d.act(async () => {
        await api.recopyLastResult(image);
        d.notify("copied");
      })}>{image ? t.recopyPngBtn : t.recopyTextBtn}</button>)}
    </div>}
  </section>;
}

function Review({ d }: { d: Desktop }) {
  const t = messages(d.settings!.output_language);
  const progress = d.progress;
  if (progress) return <section className="analysis" role="status">
    <h3>{progress.stage === "running" ? t.running : progress.stage === "finalizing" ? t.finalizing : t.busy}
      <small>{(progress.elapsed_ms / 1000).toFixed(1)} / {progress.timeout_ms / 1000} s</small></h3>
    <progress max={progress.timeout_ms} value={progress.elapsed_ms}/>
    <button onClick={() => void api.cancelAnalysis().then(cancelled => {
      if (cancelled) d.setError("PROVIDER_CANCELLED");
    }).catch(d.fail)}>{t.cancel}</button>
  </section>;
  if (!d.review && !d.error) return null;
  return <section className="analysis">
    {d.review && <>
      <h3>{d.review.conflict ? "CLIPBOARD_CONFLICT" : t.ready}</h3>
      <pre id="analysisPreview">{safeText(d.review.text)}</pre>
      <button className="primary" onClick={() => d.act(async () => {
        await api.copyAnalysisResult();
        d.setReview(undefined);
        await d.summaries();
        d.notify("copied");
      })}>{t.copyResult}</button>
      <button onClick={() => { d.setReview(undefined); d.setError(undefined); }}>{t.editorTab}</button>
    </>}
    {d.frame && !d.frame.selecting && <button onClick={() => d.act(() => d.copy(d.frame!, false, true))}>{t.fallback}</button>}
  </section>;
}

function Overlay({ children, parked }: { children: ReactNode; parked: boolean }) {
  return <div className="app overlay" data-parked={parked}>{!parked && children}</div>;
}

export function App() {
  const overlay = getCurrentWindow().label === "overlay";
  const d = useDesktop(overlay);
  const { settings: p, frame: f, backend, error, act } = d;
  const lang = normalizeLanguage(p?.output_language);
  const t = messages(lang);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const problem = error && ERROR_CATALOG[error][lang];
  const feedback = problem ? <div role="alert" className="alert">
    <div><b>{error}</b> {problem.cause} {problem.nextAction} {problem.retryMeaningful ? t.retry : t.resolve}</div>
    <button aria-label={t.close} onClick={() => d.setError(undefined)}><Icon name="close"/></button>
  </div> : d.notice ? <div className="toast" role="status">{d.notice === "copied" ? t.copied : d.notice}</div> : null;
  if (!p) return overlay ? <Overlay parked>{null}</Overlay> : <div className="app"><Brand/>{feedback || t.busy}</div>;

  function choose(mode: CaptureRegionMode) {
    d.save({ last_capture_mode: mode });
    if (f && f.meta.source === "screen" && !d.panel) {
      d.setFrame(mode === "fullscreen" ? crop(f, [0, 0, f.source.width, f.source.height]) : { ...f, selecting: true });
    }
  }

  const mode = <CaptureMode prefs={p} select={choose}/>;
  const transfer = d.progress?.backend ?? backend;
  const status = <StatusBar prefs={p} change={overlay || d.progress || d.review ? undefined : d.save} backend={backend} selecting={!d.panel && f?.selecting}
    hold={d.progress ? t.running : d.review ? t.ready : undefined}
    destination={transfer === "mode0" ? undefined : p[transfer].model_id || t.defaultModel}/>;
  const editor = f && <Editor key={f.meta.frame_token} frame={f} prefs={p} overlay={overlay}
    update={d.setFrame} change={d.save} backend={backend} busy={d.busy || !!d.progress} reviewing={!!d.review}
    fallback={() => act(() => d.copy(f, false, true))}
    cancel={d.cancel} expand={overlay ? d.expand : undefined} extra={overlay ? null : <Review d={d}/>}
    copy={(frame, secondary) => act(() => d.copy(frame, secondary))}
    noWindow={() => { choose("region"); d.notify(t.noWindow); }}
    ready={overlay ? token => { void api.overlayReportReady(token, "composited").catch(d.fail); } : undefined}/>;

  if (overlay) return <Overlay parked={!f}>
    <header>{status}{mode}</header>
    {editor}{feedback}
  </Overlay>;

  const open = <div className="row sources">
    <button className="primary" onClick={() => act(() => d.capture(api.startMonitorCapture))}>
      <Icon name="capture"/>{t.screenCapture}</button>
    {mode}
    <button onClick={() => act(() => d.capture(api.openClipboardImage))}><Icon name="paste"/>{t.openClipboard}</button>
    <label className="button"><Icon name="file"/>{t.openFile}
      <input type="file" id="fileInput" accept="image/png,image/jpeg,image/webp,image/bmp" hidden
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) act(() => d.capture(async () => {
            if (file.size > 50 * 1024 * 1024) throw { code: "IMAGE_INVALID_OR_TOO_LARGE" };
            return api.openStillImageBytes(Array.from(new Uint8Array(await file.arrayBuffer())));
          }));
        }}/>
    </label>
  </div>;
  return <div className="app desktop">
    <header inert={!!d.progress || !!d.review}>
      <Brand/>
      {f && !d.panel && open}
      <div className="row">
        <Language lang={lang} change={d.save}/>
        <button disabled={d.busy || !!d.progress} onClick={() => { d.setPanel(!d.panel); d.setError(undefined); }}>
          <Icon name={d.panel ? "back" : "settings"}/>{d.panel ? t.editorTab : t.settings}
        </button>
      </div>
    </header>
    {status}
    {feedback}
    {d.panel ? <Settings d={d}/> : editor || <main className="home">
      <div className="welcome">
        <svg viewBox="0 0 240 130" width="215" fill="none" aria-hidden="true">
          <rect x="28" y="12" width="179" height="106" rx="10" fill="#1c262e" stroke="#42505b"/>
          <path d="M28 34h179" stroke="#394650"/>
          {[41,50,59].map(x => <circle key={x} cx={x} cy="23" r="2" fill="#667783"/>)}
          <circle cx="74" cy="75" r="24" fill="#56cfaf"/>
          <path d="M92 61q-33-31-51 2t25 43q38 6 39-30t-44-37" stroke="#ff9275" strokeWidth="3" strokeLinecap="round"/>
          <rect x="140" y="50" width="48" height="48" rx="8" stroke="#86949e" strokeDasharray="4 4"/>
          <path d="M85 76q33-31 72-6m-6-15 7 15-18 2" stroke="#ff9275" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="m167 77 11 42 8-15 19-5z" fill="#e6efef" stroke="#142426" strokeWidth="3"/>
        </svg>
        <h1>{t.newCapture}</h1><p>{t.intro}</p>
        {open}
        <div className="keys">{p.global_shortcut.split("+").map(k => <kbd key={k}>{k}</kbd>)}</div>
        <Recent d={d}/>
      </div>
    </main>}
    {d.busy && !d.progress && <div className="busy" role="status">{t.busy}…</div>}
  </div>;
}
