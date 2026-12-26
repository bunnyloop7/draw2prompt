import { useEffect, useRef, useState } from "react";
import { CANVAS_COMMAND_IDS, DEFAULT_INTERNAL_SHORTCUTS, resolveInternalShortcuts,
  validateInternalShortcuts, yieldBundleDefault, type CanvasCommandId } from "@draw2prompt/core";
import { keyLabel, OutputOptions } from "./editor/Controls";
import { messages } from "./editor/messages";
import { gateFor, gateLock, hosts, payload, permitted, safeText, type Backend } from "./editor/model";
import { tauriApi as api, type AdapterSupportTier, type AgentHostId, type DefaultEnterBackend, type DoctorApprovalTicket,
  type McpHostCommand, type Mode1ConfigInput, type Mode1ProviderPreset, type Mode2ConfigInput, type ModelListEntry, type ModelListResult,
  type ProviderTarget, type SettingsV1Dto } from "./tauriApi";
import type { Desktop } from "./useDesktop";

function Shortcuts({ d }: { d: Desktop }) {
  const p = d.settings!, t = messages(p.output_language);
  const [global, setGlobal] = useState(p.global_shortcut);
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const current = resolveInternalShortcuts(p.internal_shortcuts);
  const patch = Object.fromEntries(Object.entries(bindings).map(([id, value]) =>
    [id, value.trim() ? value.split(",").map(binding => binding.trim()) : []]));
  const next = yieldBundleDefault({ ...p.internal_shortcuts, ...patch });
  const issues = validateInternalShortcuts(next);
  const names: Record<CanvasCommandId, string> = {
    confirm_copy_primary: t.primary, confirm_copy_secondary: t.secondary, cancel_overlay: t.cancel,
    open_editor: t.editorTab, edit_selected_memo: t.memo, cycle_last_shape_kind: t.cycle, delete_selected: t.deleteBtn,
    undo: t.undo, redo: t.redo, set_semantic_default: t.semanticNames.unspecified, set_semantic_1: t.semanticNames.target,
    set_semantic_2: t.semanticNames.subject_motion, set_semantic_3: t.semanticNames.camera_motion,
    set_semantic_4: t.semanticNames.composition, set_semantic_5: t.semanticNames.keep_fixed,
    toggle_redact_tool: t.redact, toggle_pin_tool: t.pin, pick_color: t.pickColor, add_to_bundle: t.addBundle
  };
  return <>
    <h2>{t.global}</h2>
    <div className="row"><input data-tip={t.tip.global} aria-label={t.global} value={global} onChange={e => setGlobal(e.target.value)}/>
      <button data-tip={t.tip.apply} disabled={!global.trim()} onClick={() => d.act(async () => {
        const settings = await api.updateGlobalShortcut(global.trim());
        await d.refresh();
        d.notify(t.statusShortcutUpdated(settings.global_shortcut));
      })}>{t.applyShortcutBtn}</button></div>
    <h2>{t.internal}</h2>
    <p>{t.shortcutHelp}</p>
    <div className="bindings">
      {CANVAS_COMMAND_IDS.map(id => <label key={id}>{names[id]}
        <input data-tip={names[id] + " · " + t.shortcutHelp} name={id} placeholder={DEFAULT_INTERNAL_SHORTCUTS[id].join(", ")} value={bindings[id] ?? current[id].join(", ")}
          aria-invalid={issues.some(issue => issue.command === id || issue.conflictsWith === id)}
          onChange={e => setBindings({ ...bindings, [id]: e.target.value })}/></label>)}
    </div>
    {!!issues.length && <p role="alert">{t.invalid} {issues.map(i => names[i.command as CanvasCommandId]).join(", ")}</p>}
    <div className="row"><button data-tip={t.tip.saveKeys} className="primary" disabled={!!issues.length} onClick={() => d.act(async () => {
      await api.saveSettings({ ...p, default_enter_backend: d.backend, internal_shortcuts: next });
      await d.refresh();
      setBindings({});
      d.notify(t.saved);
    })}>{t.save}</button>
    <button data-tip={t.tip.reset} onClick={() => { setBindings({}); d.save({ internal_shortcuts: {} }); }}>{t.reset}</button></div>
  </>;
}

function AgentAccess({ d }: { d: Desktop }) {
  const p = d.settings!, t = messages(p.output_language), enabled = p.agent_handoff_enabled;
  const [confirming, setConfirming] = useState(false);
  const [commands, setCommands] = useState<McpHostCommand[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api.getMcpRegistrationCommands().then(list => { if (live) setCommands(list); }, () => { if (live) setCommands([]); });
    return () => { live = false; };
  }, [enabled]);
  const change = (next: boolean) => d.act(async () => {
    await api.setAgentHandoffEnabled(next);
    setConfirming(false);
    await d.refresh();
  });
  return <section className="agent-access">
    <label><input data-tip={t.tip.agentHandoff} type="checkbox" checked={enabled || confirming} onChange={e => {
      if (e.target.checked) setConfirming(true);
      else if (confirming) setConfirming(false);
      else change(false);
    }}/>{t.agentHandoff}</label>
    {(enabled || confirming) && <p className="warning" role="note">{t.agentHandoffConsent}</p>}
    {confirming && !enabled && <div className="row">
      <button data-tip={t.tip.agentHandoffEnable} className="primary" onClick={() => change(true)}>{t.agentHandoffEnable}</button>
      <button data-tip={t.tip.agentHandoffCancel} onClick={() => setConfirming(false)}>{t.cancel}</button>
    </div>}
    {enabled && !!commands.length && <>
      <p>{t.agentHandoffCommands}</p>
      <ul className="mcp-commands">
        {commands.map(c => <li key={c.host}>
          <strong>{hosts[c.host]}</strong> <small>{imageReceiptHosts.has(c.host) ? t.imageReceiptVerified : t.imageReceiptUnverified}</small>
          <code>{c.command}</code>
          <button data-tip={t.tip.copyCommand} aria-label={`${t.copyCommand} · ${hosts[c.host]}`} onClick={() => d.act(async () => {
            await api.copyMcpRegistrationCommand(c.host);
            d.notify("copied");
          })}>{t.copyCommand}</button>
        </li>)}
      </ul>
    </>}
  </section>;
}

const imageReceiptHosts: ReadonlySet<AgentHostId> = new Set(["codex", "claude_code", "opencode", "kiro"]);
const cliNames: Record<Exclude<AgentHostId, "generic" | "kiro">, string> = {
  codex: "codex", claude_code: "claude", antigravity: "agy", opencode: "opencode"
};
const tierLabel = (t: ReturnType<typeof messages>, tier: AdapterSupportTier) =>
  tier === "supported" ? t.tierSupported : tier === "experimental" ? t.tierExperimental : "—";
const modelPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

function mode1Input({ mode1: m }: SettingsV1Dto): Mode1ConfigInput {
  return { provider_kind: m.provider_kind, endpoint_url: m.endpoint_url, model_id: m.model_id,
    is_local_server: m.is_local_server, timeout_ms: m.timeout_ms };
}
function mode2Input({ mode2: m }: SettingsV1Dto): Mode2ConfigInput {
  return { active_cli: m.active_cli, model_id: m.model_id, timeout_ms: m.timeout_ms };
}

function ModelPicker({ d, config, change }: {
  d: Desktop; config: Mode1ConfigInput | Mode2ConfigInput; change: (id: string) => void;
}) {
  const t = messages(d.settings!.output_language);
  const [list, setList] = useState<ModelListResult>();
  const [plan, setPlan] = useState("");
  const grouped = "active_cli" in config && config.active_cli === "opencode";
  const plans = grouped ? [["zen", "OpenCode Zen"], ["go", "OpenCode Go"]] as const : [];
  const models = list?.models ?? [];
  const selected = models.find(m => m.id === config.model_id);
  const inPlan = (m: ModelListEntry, id: string) => m.tier === id || m.tier === id + "_free";
  const visible = selected && (!plan || inPlan(selected, plan));
  const image = (m: ModelListEntry) => m.supports_image === null ? t.imageUnknown
    : m.supports_image ? t.imageYes : t.imageNo;
  const describe = (m: ModelListEntry) => [safeText(m.name || m.id), m.tier, image(m)].filter(Boolean).join(" · ");
  const option = (m: ModelListEntry) => <option key={m.id} value={m.id}>{describe(m)}</option>;

  async function load() {
    setList(undefined);
    setPlan("");
    setList(await ("active_cli" in config ? api.listMode2Models(config.active_cli) : api.listMode1Models(config)));
  }

  return <div className="picker">
    <div className="row">
      <button data-tip={t.tip.load} onClick={() => d.act(load)}>{t.loadModels}</button>
      {grouped && <select name="plan" data-tip={t.tip.filter} aria-label={t.plan} value={plan}
        disabled={!models.length} onChange={e => setPlan(e.target.value)}>
        <option value="">{t.allTiers}</option>
        {plans.map(([id, name]) => <option value={id} key={id}
          disabled={!models.some(m => inPlan(m, id))}>{name}</option>)}
      </select>}
      <select name="model" aria-label={t.chooseModel} data-tip={t.tip.model} disabled={!models.length}
        value={visible ? selected.id : ""} onChange={e => change(e.target.value)}>
        <option value="">{t.chooseModel} · {t.manualId}</option>
        {plans.filter(([id]) => !plan || id === plan).map(([id, name]) => {
          const group = models.filter(m => inPlan(m, id));
          return group.length > 0 && <optgroup key={id} label={name}>{group.map(option)}</optgroup>;
        })}
        {!plan && models.filter(m => !plans.some(([id]) => inPlan(m, id))).map(option)}
      </select>
    </div>
    {list && <small aria-live="polite">
      {list.source === "fallback" ? t.aliases : (list.source === "api" ? t.sourceApi : t.sourceCli) + " · " + models.length}
      {!models.length && " · " + t.noModels}
      {selected && <span className={selected.supports_image === false ? "warning" : ""}> · {describe(selected)}</span>}
    </small>}
  </div>;
}

function Keychain({ d, host, presetId, blocked, invalidate }: {
  d: Desktop; host: AgentHostId | null; presetId?: string; blocked: boolean; invalidate: () => void;
}) {
  const t = messages(d.settings!.output_language);
  const [present, setPresent] = useState<boolean | null>();
  const [confirm, setConfirm] = useState(false);
  const [filled, setFilled] = useState(false);
  const [revision, setRevision] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (blocked) return;
    let active = true;
    const check = host ? api.hasMode2ApiKey(host) : api.hasMode1ApiKey(presetId);
    void check.then(value => { if (active) setPresent(value); }, error => {
      if (active) { setPresent(null); d.fail(error); }
    });
    return () => { active = false; };
  }, [host, presetId, blocked, revision]);

  async function write(remove: boolean) {
    const key = input.current!.value.trim();
    input.current!.value = "";
    setFilled(false);
    setConfirm(false);
    invalidate();
    try {
      if (remove) await (host ? api.clearMode2ApiKey(host) : api.clearMode1ApiKey(presetId));
      else await (host ? api.saveMode2ApiKey(host, key) : api.saveMode1ApiKey(key, presetId));
    } finally {
      // The credential may already have changed even if persisting verification failed.
      setPresent(undefined);
      setRevision(n => n + 1);
      await d.refresh();
    }
    d.notify(remove ? t.keyDeleted : t.statusApiKeySaved);
  }

  return <section className="keychain">
    <div className="key-title">
      <label htmlFor="providerKey">{host ? hosts[host] + " · " + t.cliKey : t.key}</label>
      <small aria-live="polite" data-saved={present === true}>
        {blocked ? t.saveFirst : present === undefined ? t.busy : present === null ? t.unchecked
          : present ? t.keyPresent : t.keyAbsent}
      </small>
    </div>
    <div className="row">
      <input ref={input} id="providerKey" type="password" autoComplete="new-password" spellCheck={false}
        disabled={blocked} data-tip={t.tip.key} placeholder={t.apiKeyPlaceholder}
        onChange={e => { setFilled(!!e.target.value.trim()); setConfirm(false); }}/>
      <button data-tip={t.tip.saveKey} disabled={blocked || !filled || present == null}
        onClick={() => d.act(() => write(false))}>{t.saveKeychainBtn}</button>
      <button className="danger" data-tip={t.tip.deleteKey} disabled={blocked || !present} onClick={() => {
        if (confirm) d.act(() => write(true));
        else setConfirm(true);
      }}>{t.forget}{confirm ? " ?" : ""}</button>
      {confirm && <button data-tip={t.tip.keepKey} onClick={() => setConfirm(false)}>{t.cancel}</button>}
    </div>
    {host && <small>{t.cliLogin}</small>}
  </section>;
}

function Provider({ d, b }: { d: Desktop; b: Backend }) {
  const p = d.settings!, t = messages(p.output_language);
  const [one, setOne] = useState(() => mode1Input(p));
  const [two, setTwo] = useState(() => mode2Input(p));
  const [presets, setPresets] = useState<Mode1ProviderPreset[]>([]);
  const [revision, resetList] = useState(0);
  const [ticket, setTicket] = useState<DoctorApprovalTicket>();
  const [preview, setPreview] = useState<{ url: string; prompt: string; size: string; warnings: string[] }>();
  const [notes, setNotes] = useState<{ failed: boolean; lines: string[] }>();
  const first = b === "mode1";
  const config = first ? one : two;
  const dirty = JSON.stringify(config) !== JSON.stringify(first ? mode1Input(p) : mode2Input(p));
  const host = first ? null : two.active_cli;
  const target: ProviderTarget = { backend: b, host };
  const gate = d.gates.find(g => g.backend === b && g.host === host);
  const verified = gate?.connection_status === "verified" && gate.fingerprint_valid;
  const reachable = gate?.connection_status === "binary_found" || verified;
  const unsupported = !gate || gate.adapter_support === "unsupported";
  const installation = host && p.mode2.cli_states[host];
  const identity = first ? one.endpoint_url : hosts[two.active_cli];
  const model = config.model_id || (first ? t.chooseModel : t.defaultModel);
  const frame = d.frame;
  const matches = (a: Mode1ConfigInput | Mode1ProviderPreset, other: Mode1ConfigInput) =>
    a.provider_kind === other.provider_kind && a.endpoint_url === other.endpoint_url && a.is_local_server === other.is_local_server;
  const preset = first ? presets.find(m => matches(m, one)) : undefined;
  const prefix = first ? presets.find(m => m.provider_kind === one.provider_kind)?.model_prefix : undefined;
  const openCodeCli = !first && two.active_cli === "opencode";
  const modelBase = openCodeCli ? config.model_id.replace(/#[A-Za-z0-9_-]+$/, "") : config.model_id;
  const invalid = config.model_id.length > 128 || ((first || !!config.model_id) && !modelPattern.test(modelBase)) ||
    !!(prefix && config.model_id.includes("/") && (!config.model_id.startsWith(prefix)
      || config.model_id === prefix || config.model_id.slice(prefix.length).includes("/"))) ||
    (openCodeCli && !!modelBase && (!modelBase.includes("/") || modelBase.split("/").some(part => !part)));
  const scope = host ?? JSON.stringify([one.provider_kind, one.endpoint_url, one.is_local_server]);
  const lock = gateLock(gate, true);
  function changeModel(model_id: string) {
    if (first) setOne({ ...one, model_id });
    else setTwo({ ...two, model_id });
  }

  useEffect(() => {
    if (!first) return;
    let active = true;
    void api.getMode1ProviderPresets().then(items => { if (active) setPresets(items); },
      error => { if (active) d.fail(error); });
    return () => { active = false; };
  }, [first]);

  useEffect(() => {
    if (!ticket) return;
    const timer = setTimeout(() => setTicket(undefined), ticket.expires_in_sec * 1000);
    return () => clearTimeout(timer);
  }, [ticket]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  useEffect(() => {
    setTicket(undefined);
    setPreview(undefined);
    setNotes(undefined);
  }, [config, p.output_language, p.active_profile, frame]);

  async function diagnose() {
    setTicket(undefined);
    setNotes(undefined);
    const report = host ? await api.diagnoseCliFast(host) : await api.diagnoseMode1Fast();
    await d.refresh();
    setNotes({ failed: report.connection_status === "failed", lines: report.notes.map(safeText) });
    if (report.connection_status === "failed") {
      if (host && (report.binary_path || report.adapter_support === "unsupported")) {
        d.notify(t.cliCheckFailed);
        return;
      }
      throw { code: report.error_code ?? (host ? "CLI_NOT_FOUND" : "PROVIDER_FAILED") };
    }
    d.notify(t[report.connection_status]);
  }

  async function showPreview() {
    if (!frame || frame.selecting) return;
    const data = await payload(frame, p);
    const info = await api.previewExternalPayload({ ...data, backend: b });
    const png = await api.previewExternalPng(info.preview_token);
    const url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
    setPreview({ url, size: info.png_width + " × " + info.png_height + " px", prompt: safeText(info.prompt),
      warnings: (info.warnings ?? []).map(safeText) });
  }

  return <>
    <h2>{first ? t.mode1Title : t.mode2Title}</h2>
    <p>{first ? t.byok : t.cli}</p>
    <div className="config">
      {first ? <label>{t.provider}<select name="preset" data-tip={t.tip.preset} value={preset?.id ?? ""}
        onChange={e => {
          const item = presets.find(m => m.id === e.target.value);
          if (!item) return;
          setOne({ ...one, provider_kind: item.provider_kind, endpoint_url: item.endpoint_url,
            is_local_server: item.is_local_server, model_id: matches(item, p.mode1) ? p.mode1.model_id : "" });
        }}>
        {!preset && <option disabled value="">{t.custom} · {one.provider_kind}</option>}
        {presets.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select></label> : <label>{t.cliLabel}<select name="active_cli" data-tip={t.tip.cli} value={two.active_cli}
        onChange={e => {
          const active_cli = e.target.value as AgentHostId;
          setTwo({ ...two, active_cli, model_id: active_cli === p.mode2.active_cli ? p.mode2.model_id : "" });
        }}>
        {Object.entries(cliNames).map(([id, name]) => {
          const g = d.gates.find(item => item.backend === "mode2" && item.host === id);
          return <option key={id} value={id}>{hosts[id as AgentHostId]} ({name}) · {g ? tierLabel(t, g.adapter_support) : "—"}</option>;
        })}
      </select></label>}
      <label>{t.timeout}<input data-tip={t.tip.timeout} type="number" min={5} max={300}
        value={config.timeout_ms / 1000} onChange={e => {
          const timeout_ms = Math.round(Number(e.target.value) * 1000);
          if (first) setOne({ ...one, timeout_ms });
          else setTwo({ ...two, timeout_ms });
        }}/></label>
    </div>
    {!first && <small>{t.kiroMode0Note}</small>}
    {first && <div className="endpoint">
      <label>{t.url}<input name="endpoint_url" data-tip={t.keyHelp} type="url" autoComplete="off" value={one.endpoint_url}
        onChange={e => setOne({ ...one, endpoint_url: e.target.value.trim() })}/></label>
      <label><input type="checkbox" data-tip={t.tip.local} checked={one.is_local_server}
        onChange={e => setOne({ ...one, is_local_server: e.target.checked })}/>{t.local}</label>
    </div>}
    <Keychain key={scope} d={d} host={host} presetId={matches(one, p.mode1) ? undefined : preset?.id}
      blocked={first && !preset && !matches(one, p.mode1)}
      invalidate={() => {
        setTicket(undefined);
        setPreview(undefined);
        setNotes(undefined);
        resetList(n => n + 1);
      }}/>
    <section>
      <ModelPicker key={scope + "/" + revision} d={d} config={config} change={changeModel}/>
      <div className="row model-id">
        <label>{t.modelId}<input name="model_id" data-tip={first ? t.tip.modelId : t.tip.cliModel}
          autoComplete="off" spellCheck={false} maxLength={128} value={config.model_id} aria-invalid={invalid}
          placeholder={first ? (prefix ?? "") + "model_id" : t.defaultModel} onChange={e => changeModel(e.target.value)}/></label>
        <button className="primary" data-tip={t.tip.save}
          disabled={!dirty || invalid || config.timeout_ms < 5000 || config.timeout_ms > 300000}
          onClick={() => d.act(async () => {
            const saved = first ? await api.updateMode1Config(one) : await api.updateMode2Config(two);
            setOne(mode1Input(saved));
            setTwo(mode2Input(saved));
            await d.refresh();
            d.notify(t.saved);
          })}>{t.save}</button>
      </div>
      {dirty && <small>{invalid ? t.tip.modelId + (prefix ? " · " + prefix + "…" : "") : t.saveFirst}</small>}
    </section>
    <section>
      <div className="gates">
        <div>{t.adapter}<b>{gate && tierLabel(t, gate.adapter_support)}</b></div>
        <div>{t.connection}<b>{dirty || !gate || (gate.connection_status === "verified" && !verified) ? t.unchecked : t[gate.connection_status]}</b></div>
        <div>{t.consent}<b>{!dirty && gate?.consent_valid ? t.consentOn : t.consentOff}</b></div>
      </div>
      <small className="gate-lock">{t.defaultEnterBackendLabel} {dirty ? t.saveFirst : lock ? t[lock] : t.eligible}</small>
      {host && gate?.adapter_support === "experimental" && <p className="warning">{t.experimental}</p>}
      {installation?.detected_cli_version && <small>{safeText(installation.detected_cli_version)}</small>}
      <div className="row">
        <button data-tip={t.tip.diagnose} disabled={dirty} onClick={() => d.act(diagnose)}>{t.diagnose}</button>
        <button data-tip={t.tip.doctor} disabled={dirty || unsupported || !reachable || !!ticket} onClick={() => d.act(async () => {
          setTicket(await api.requestDoctorApproval(target));
        })}>{t.reviewDoctor}</button>
      </div>
      {notes && !dirty && notes.lines.length > 0 && <ul className={"notes" + (notes.failed ? " warning" : "")}
        aria-label={t.checkNotes} aria-live="polite">{notes.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>}
      <small>{t.cost}</small>
      {ticket && !dirty && <div className="approval" role="group" aria-label={t.reviewDoctor}>
        <b>{safeText(ticket.target_identity)} · {safeText(ticket.model_id || t.defaultModel)} · {ticket.expires_in_sec}{t.seconds}</b>
        <p>{t.cost}</p>
        <div className="row">
          <button data-tip={t.tip.approve} className="caution" disabled={!reachable || unsupported} onClick={() => d.act(async () => {
            setTicket(undefined);
            const report = await api.runDoctorLive(ticket.target, ticket.nonce);
            await d.refresh();
            setNotes({ failed: !report.ok, lines: (report.evidence ?? []).map(safeText) });
            if (!report.ok) throw report.error;
            d.notify(t.verified);
          })}>{t.runDoctor}</button>
          <button data-tip={t.tip.cancelDoctor} onClick={() => setTicket(undefined)}>{t.cancel}</button>
        </div>
      </div>}
    </section>
    <section>
      <h3>{t.consent}</h3>
      <p>{t.terms}</p>
      {host === "antigravity" && <small>{t.agySandboxNote}</small>}
      <small>{safeText(identity)} · {safeText(model)} · {first && one.is_local_server ? t.local : t.remote}</small>
      {(!frame || frame.selecting) && <small>{t.needFrame}</small>}
      <div className="row">
        <button data-tip={t.tip.preview} disabled={dirty || unsupported || !frame || frame.selecting}
          onClick={() => d.act(showPreview)}>{t.preview}</button>
        {!dirty && gate?.consent_valid && <button data-tip={t.tip.revoke} onClick={() => d.act(async () => {
          await api.recordProviderConsent(target, false);
          setPreview(undefined);
          await d.refresh();
        })}>{t.revoke}</button>}
      </div>
      {preview && !dirty && <div className="preview">
        <img src={preview.url} alt={t.preview}/>
        <small>{preview.size} · {t.redact} × {frame?.session.redactions.length}</small>
        {preview.warnings.map((warning, i) => <p key={i} className="warning">{warning}</p>)}
        <pre>{preview.prompt}</pre>
        {!gate?.consent_valid && <button data-tip={t.tip.consent} disabled={unsupported || !reachable} onClick={() => d.act(async () => {
          await api.recordProviderConsent(target, true);
          await d.refresh();
        })}>{t.accept}</button>}
        <button data-tip={t.tip.analyze} className="caution" disabled={!permitted(gate, false)} onClick={() => d.manual(b)}>
          {t.manual} · {safeText(model)}</button>
      </div>}
    </section>
  </>;
}

export function Settings({ d }: { d: Desktop }) {
  const p = d.settings!, t = messages(p.output_language);
  const [section, show] = useState<"general" | "keys" | Backend>("general");
  const items = { general: t.settings, keys: t.shortcuts, mode1: t.navMode1, mode2: t.navMode2 };
  return <main className="settings">
    <nav>{(Object.keys(items) as (keyof typeof items)[]).map(id =>
      <button key={id} data-tip={t.tip[id]} disabled={d.busy} aria-pressed={id === section} onClick={e => {
        e.currentTarget.closest("main")!.scrollTop = 0;
        show(id);
        d.setError(undefined);
        d.notify("");
      }}>{items[id]}</button>)}
      {d.notice && !d.error && <div className="toast" role="status">{d.notice === "copied" ? t.copied : d.notice}</div>}
    </nav>
    <fieldset disabled={d.busy} key={section}>
      {section === "general" ? <>
        <h2>{t.outputProfileSettingsTitle}</h2>
        <label>{t.defaultEnterBackendLabel}
          <select name="default_enter_backend" data-tip={t.tip.backend} data-keys={keyLabel(p, "confirm_copy_primary")} value={d.backend} onChange={e => d.save({ default_enter_backend: e.target.value as DefaultEnterBackend })}>
            <option value="mode0">{t.backendMode0Option}</option>
            {(["mode1", "mode2"] as const).map(b => <option key={b} value={b} disabled={!permitted(gateFor(p, d.gates, b), true)}>
              {items[b]} · {b === "mode2" && hosts[p.mode2.active_cli] + " · "}{p[b].model_id || t.defaultModel}
            </option>)}
          </select>
        </label>
        <div className="default-gates">
          {(["mode1", "mode2"] as const).map(b => {
            const lock = gateLock(gateFor(p, d.gates, b), true);
            return <small key={b} data-ready={!lock}>{items[b]} · {lock ? t[lock] : t.eligible}</small>;
          })}
        </div>
        <OutputOptions prefs={p} change={d.save}/>
        <section>
          <label><input data-tip={t.tip.startup} type="checkbox" checked={p.launch_on_startup} onChange={e => {
            const enabled = e.target.checked;
            d.act(async () => { await api.setLaunchOnStartup(enabled); await d.refresh(); });
          }}/>{t.startup}</label>
          <div className="row">
            <button data-tip={t.tip.updates} onClick={() => d.act(d.updates)}>{t.updates}</button>
            {d.updateInfo?.update_available && d.updateInfo.release_url && (
              <a className="button" href={d.updateInfo.release_url} target="_blank" rel="noreferrer" data-tip={t.tip.openRelease}>
                {t.openRelease}{d.updateInfo.latest_version ? ` (${d.updateInfo.latest_version})` : ""}
              </a>
            )}
          </div>
        </section>
        <AgentAccess d={d}/>
      </> : section === "keys" ? <Shortcuts d={d}/> : <Provider d={d} b={section}/>}
    </fieldset>
  </main>;
}
