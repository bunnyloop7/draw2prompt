import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { ERROR_CATALOG, formatBundleOutput, MAX_BUNDLE_IMAGES, type ErrorCode, type GeometryDocument } from "@draw2prompt/core";
import { TAURI_EVENTS as events, tauriApi as api, type BackendGateStatus, type BundleSnapshot, type CaptureFrameMetaDto,
  type LastResultSummaryDto, type RecentSessionSummary, type SettingsV1Dto, type UpdateCheckResult } from "./tauriApi";
import type { OverlayPreparePayload } from "./types/generated/OverlayPreparePayload";
import type { AnalysisProgress } from "./types/generated/AnalysisProgress";
import { activeBackend, gateFor, makeFrame, payload, permitted, targetId, type Backend, type Frame } from "./editor/model";
import { messages } from "./editor/messages";

const MAX_KEPT_STATE_CHARS = 1_000_000;

export function errorCode(e: unknown): ErrorCode {
  const code = (e as { code?: unknown })?.code;
  return typeof code === "string" && Object.hasOwn(ERROR_CATALOG, code) ? code as ErrorCode : "INTERNAL_STATE_ERROR";
}

type Review = { text: string; conflict: boolean };
type Handoff = Pick<Frame, "session" | "selecting"> & { target?: string };

export function useDesktop(overlay: boolean) {
  const [settings, configure] = useState<SettingsV1Dto>();
  const [gates, setGates] = useState<BackendGateStatus[]>([]);
  const [frame, setFrame] = useState<Frame>();
  const [panel, setPanel] = useState(false);
  const [problem, setProblem] = useState<{ code: ErrorCode; passive: boolean }>();
  const [notice, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<AnalysisProgress>();
  const [review, setReview] = useState<Review>();
  const [recent, setRecent] = useState<RecentSessionSummary | null>(null);
  const [last, setLast] = useState<LastResultSummaryDto | null>(null);
  const [bundle, setBundle] = useState<BundleSnapshot | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult>();
  const current = useRef<Frame | undefined>(undefined);
  const revision = useRef(0);
  const analysis = useRef<{ seq: number; session: string; backend: Backend; host: AnalysisProgress["host"] } | undefined>(undefined);
  const finishedGeneration = useRef(0);
  const pending = useRef<symbol | undefined>(undefined);
  const previous = useRef<HTMLCanvasElement | undefined>(undefined);
  const backend: SettingsV1Dto["default_enter_backend"] = settings ? activeBackend(settings, gates) : "mode0";

  useLayoutEffect(() => {
    current.current = frame;
    if (previous.current && previous.current !== frame?.source) {
      previous.current.width = previous.current.height = 0;
    }
    previous.current = frame?.source;
  }, [frame]);

  function setError(code?: ErrorCode) { setProblem(code && { code, passive: false }); }
  function fail(e: unknown) { setError(errorCode(e)); }
  function act(task: () => Promise<void>, { replace = false, passive = false } = {}) {
    if (pending.current && !replace) return;
    const id = pending.current = Symbol();
    setBusy(true);
    setProblem(shown => passive && !shown?.passive ? shown : undefined);
    notify("");
    void task().catch(e => { if (pending.current === id) setProblem({ code: errorCode(e), passive }); }).finally(() => {
      if (pending.current === id) { pending.current = undefined; setBusy(false); }
    });
  }

  async function refresh() {
    const [prefs, status] = await Promise.all([api.getSettings(), api.getBackendGateStatus()]);
    configure(prefs);
    setGates(status);
    return { prefs, status };
  }

  async function summaries() {
    const [result, cancelled, kept] = await Promise.all([api.getLastResultSummary(), api.getRecentSessionSummary(), api.getBundle()]);
    setLast(result);
    setRecent(cancelled);
    setBundle(kept);
    if (!result) setReview(undefined);
  }

  useEffect(() => {
    if (!last && !recent) return;
    const delay = 300 - Math.max(last?.age_seconds ?? 0, recent?.age_seconds ?? 0);
    const timer = window.setTimeout(() => void summaries().catch(fail), Math.max(1, delay) * 1000);
    return () => clearTimeout(timer);
  }, [last, recent]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 3200);
    return () => clearTimeout(timer);
  }, [notice]);

  function save(patch: Partial<SettingsV1Dto>) {
    if (!settings) return;
    act(async () => {
      if (overlay) {
        if (patch.last_capture_mode) {
          await api.overlaySetCaptureMode(patch.last_capture_mode);
          configure({ ...settings, last_capture_mode: patch.last_capture_mode });
        }
      } else {
        const next = { ...settings, default_enter_backend: backend, ...patch };
        if (next.default_enter_backend !== "mode0" && activeBackend(next, gates) === "mode0") {
          throw { code: "APPROVAL_REQUIRED" };
        }
        configure(await api.saveSettings(next));
      }
    }, { passive: true });
  }

  function reset() {
    revision.current++;
    setProgress(undefined);
    setReview(undefined);
    setFrame(undefined);
    setPanel(false);
    setError(undefined);
    notify("");
  }

  async function analyze(f: Frame, prefs: SettingsV1Dto, b: Backend, primary: boolean) {
    const seq = revision.current;
    setPanel(false);
    setReview(undefined);
    const data = await payload(f, prefs);
    if (seq !== revision.current) return;
    const { prefs: latest, status } = await refresh();
    if (seq !== revision.current || targetId(latest, b) !== targetId(prefs, b)
      || (primary && latest.default_enter_backend !== b) || !permitted(gateFor(latest, status, b), primary)) {
      throw { code: "APPROVAL_REQUIRED" };
    }
    const host = b === "mode2" ? prefs.mode2.active_cli : null;
    // A handoff can submit and receive its first progress event before React
    // commits the frame. Bind events to the request before crossing IPC.
    const job = analysis.current = { seq, session: f.meta.session_id, backend: b, host };
    setProgress({ ...f.meta, backend: b, host, stage: "preparing", elapsed_ms: 0, timeout_ms: prefs[b].timeout_ms, error: null });
    try {
      const outcome = await api.startBackgroundAnalysis({
        capture_id: f.session.captureId, backend: b, host, geometry_json: data.geometryJson,
        mode0_text: data.mode0Text, external_text: data.externalText
      }, data.pngBytes, primary);
      finishedGeneration.current = Math.max(finishedGeneration.current, outcome.generation);
      if (revision.current !== seq || outcome.session_id !== f.meta.session_id || outcome.discarded) return;
      if (outcome.error) throw outcome.error;
      if (!outcome.final_text) throw { code: "PROVIDER_FAILED" };
      setReview({ text: outcome.final_text, conflict: outcome.clipboard_conflict });
      if (outcome.clipboard_conflict) setError("CLIPBOARD_CONFLICT");
      await summaries();
    } finally {
      if (analysis.current === job) analysis.current = undefined;
      if (revision.current === seq) setProgress(undefined);
    }
  }

  async function load({ meta, editor_state_json }: OverlayPreparePayload, handoff = false) {
    const seq = ++revision.current;
    const [raw, { prefs, status }] = await Promise.all([api.getFrameRgbaBinary(meta.frame_token), refresh()]);
    if (seq !== revision.current) return;
    const source = document.createElement("canvas");
    source.width = meta.width_px;
    source.height = meta.height_px;
    const data = new Uint8ClampedArray(raw);
    source.getContext("2d")!.putImageData(new ImageData(data, source.width, source.height), 0, 0);
    if (overlay) {
      const decoded = await api.overlayReportReady(meta.frame_token, "frame_decoded");
      if (decoded.frame_token !== meta.frame_token || seq !== revision.current) return;
    }
    const f = makeFrame(meta, source, meta.source === "screen" ? prefs.last_capture_mode : "fullscreen");
    const restored: Handoff | null = editor_state_json ? JSON.parse(editor_state_json) : null;
    if (restored?.session?.captureId === meta.capture_id) {
      f.session = restored.session;
      f.selecting = restored.selecting;
    }
    setPanel(false);
    setError(undefined);
    setReview(undefined);
    setProgress(undefined);
    notify("");
    setFrame(f);
    void (overlay ? api.getBundle().then(setBundle) : summaries()).catch(fail);
    // Only a freshly consumed, one-shot editor handoff may carry a submit intent.
    if (handoff && restored?.target && restored.session === f.session && !f.selecting) {
      const b = activeBackend(prefs, status);
      if (b === "mode0" || restored.target !== targetId(prefs, b)) throw { code: "APPROVAL_REQUIRED" };
      await analyze(f, prefs, b, true);
    }
  }

  async function capture(open: () => Promise<CaptureFrameMetaDto>) {
    await load({ meta: await open(), editor_state_json: null });
  }

  function serialize(f: Frame, target?: string) {
    return JSON.stringify({ session: f.session, selecting: f.selecting, target } satisfies Handoff);
  }

  function copiedState(f: Frame) {
    const full = serialize(f);
    if (full.length <= MAX_KEPT_STATE_CHARS) return full;
    const slim = serialize({ ...f, session: { ...f.session, undoStack: [], redoStack: [] } });
    return slim.length <= MAX_KEPT_STATE_CHARS ? slim : null;
  }

  async function copy(f: Frame, secondary: boolean, fallback = false) {
    if (!settings) return;
    if (!secondary && !fallback && backend !== "mode0") {
      if (overlay) await api.overlayOpenEditor(serialize(f, targetId(settings, backend)));
      else await analyze(f, settings, backend, true);
      return;
    }
    const profile = settings.active_profile;
    const image = (profile === "gui_web_vlm") !== (secondary && backend === "mode0");
    const { geometryJson, mode0Text, pngBytes } = await payload(f, settings);
    const result = await api.commitMode0Copy({ captureId: f.session.captureId, mode0Text, geometryJson, pngBytes,
      copyMode: image ? "image" : "text", saveTempFile: profile === "local_cli_agent", editorStateJson: copiedState(f) });
    if (!result.clipboard_written) throw { code: result.clipboard_conflict ? "CLIPBOARD_CONFLICT" : "CLIPBOARD_BUSY" };
    if (!overlay) {
      reset();
      await summaries();
      notify("copied");
      if (result.handoff_error) fail(result.handoff_error);
    }
  }

  async function bundleStep(step: (prefs: SettingsV1Dto) => Promise<void>) {
    if (!settings) return;
    try {
      await step(settings);
    } catch (e) {
      await api.getBundle().then(setBundle, () => {});
      throw e;
    }
  }

  const bundleControls = {
    snapshot: bundle,
    add: (f: Frame) => act(() => bundleStep(async prefs => {
      const { geometryJson, pngBytes } = await payload(f, prefs);
      const next = await api.addToBundle({ captureId: f.session.captureId, geometryJson, pngBytes });
      setBundle(next);
      notify(`${messages(prefs.output_language).bundleAdded} (${next.items.length}/${MAX_BUNDLE_IMAGES})`);
    })),
    copy: (f: Frame) => act(() => bundleStep(async prefs => {
      if (!bundle) throw { code: "BUNDLE_UNAVAILABLE" };
      const host = prefs.active_host;
      const bundleText = formatBundleOutput(bundle.items.map(item => JSON.parse(item.geometry_json) as GeometryDocument), {
        host, language: prefs.output_language, executionPolicy: prefs.execution_policy,
        skillInstalled: !!prefs.skill_installed_by_host[host], coordinateStyle: prefs.coordinate_style
      });
      const result = await api.commitBundleCopy({ bundleId: bundle.bundle_id, itemIds: bundle.items.map(item => item.item_id), bundleText });
      setBundle(await api.getBundle());
      if (overlay) await api.cancelSession(serialize(f));
      notify(messages(prefs.output_language).bundleCopied);
      if (result.handoff_error) fail(result.handoff_error);
    })),
    move: (itemId: string, toIndex: number) => act(() => bundleStep(async () => setBundle(await api.moveBundleItem(itemId, toIndex)))),
    remove: (itemId: string) => act(() => bundleStep(async () => setBundle(await api.removeBundleItem(itemId)))),
    clear: () => act(() => bundleStep(async () => {
      await api.clearBundle();
      setBundle(null);
    }))
  };

  async function updates() {
    const report = await api.checkForUpdates();
    setUpdateInfo(report);
    notify([report.current_version, report.latest_version ?? "—"].join(" → "));
  }

  useEffect(() => {
    let alive = true;
    const cleanups: UnlistenFn[] = [];
    async function on<T>(event: string, fn: (payload: T) => void | Promise<void>) {
      const off = await listen<T>(event, e => {
        if (alive) void Promise.resolve(fn(e.payload)).catch(fail);
      });
      if (alive) cleanups.push(off);
      else off();
    }
    async function init() {
      if (overlay) {
        await Promise.all([
          on<OverlayPreparePayload>(events.overlayPrepare, payload => load(payload)),
          on(events.overlayClear, async () => {
            flushSync(reset);
            await api.overlayReportCleared();
          })
        ]);
        if (alive) await api.overlayAttach();
        return;
      }
      await Promise.all([
        on(events.triggerCapture, () => act(() => capture(api.startMonitorCapture))),
        on(events.captureError, fail),
        on<OverlayPreparePayload>(events.captureReady, payload => load(payload)),
        on<OverlayPreparePayload>(events.sessionReopen, payload => load(payload)),
        on(events.editorOpen, async () => {
          const data = await api.takeEditorHandoff();
          if (data && alive) act(() => load(data, true), { replace: true });
        }),
        on(events.updateRequested, () => act(updates)),
        on<AnalysisProgress>(events.analysisProgress, value => {
          const job = analysis.current;
          if (!job || job.seq !== revision.current || value.session_id !== job.session
            || value.backend !== job.backend || value.host !== job.host
            || value.generation <= finishedGeneration.current) return;
          if (value.stage === "running" || value.stage === "preparing" || value.stage === "finalizing") setProgress(value);
          if (value.error) fail(value.error);
        })
      ]);
      if (!alive) return;
      const [, , report] = await Promise.all([refresh(), summaries(), api.getStartupReport()]);
      const problem = report.settings_persist_blocked ?? report.shortcut_error ?? report.autostart_error;
      if (problem) fail(problem);
    }
    function focus() {
      const seq = revision.current;
      if (!overlay && alive) void Promise.all([refresh(), summaries(), api.getSessionState()]).then(([, , state]) => {
        if (alive && seq === revision.current && current.current && current.current.meta.session_id !== state.session_id) reset();
      }).catch(fail);
    }
    window.addEventListener("focus", focus);
    void init().catch(e => { if (alive) fail(e); });
    return () => {
      alive = false;
      for (const off of cleanups) off();
      window.removeEventListener("focus", focus);
    };
  }, []);

  return { settings, gates, frame, setFrame, panel, setPanel, error: problem?.code, setError, notice, notify, busy, progress,
    recent, last, review, setReview, updateInfo, backend, act, refresh, summaries, save, capture, copy, updates, fail,
    bundle: bundleControls,
    expand: (f: Frame) => act(() => api.overlayOpenEditor(serialize(f))),
    cancel: (f: Frame) => act(async () => {
      await api.cancelSession(serialize(f));
      if (!overlay) { reset(); await summaries(); }
    }),
    manual: (b: Backend) => {
      if (frame && settings) act(() => analyze(frame, settings, b, false));
    }
  };
}
export type Desktop = ReturnType<typeof useDesktop>;
