import { useEffect, useState } from "react";
import { CANVAS_COMMAND_IDS, DEFAULT_INTERNAL_SHORTCUTS, resolveInternalShortcuts,
  validateInternalShortcuts, type CanvasCommandId } from "@draw2prompt/core";
import { OutputOptions } from "./editor/Controls";
import { messages } from "./editor/messages";
import { gateFor, hosts, payload, permitted, safeText, type Backend } from "./editor/model";
import { tauriApi as api, type AgentHostId, type DefaultEnterBackend, type DoctorApprovalTicket,
  type Mode1ConfigInput, type Mode2ConfigInput, type ProviderTarget, type SettingsV1Dto } from "./tauriApi";
import type { Desktop } from "./useDesktop";

function Shortcuts({ d }: { d: Desktop }) {
  const p = d.settings!, t = messages(p.output_language);
  const [global, setGlobal] = useState(p.global_shortcut);
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const current = resolveInternalShortcuts(p.internal_shortcuts);
  const patch = Object.fromEntries(Object.entries(bindings).map(([id, value]) =>
    [id, value.trim() ? value.split(",").map(binding => binding.trim()) : []]));
  const next = { ...p.internal_shortcuts, ...patch };
  const issues = validateInternalShortcuts(next);
  const names: Record<CanvasCommandId, string> = {
    confirm_copy_primary: t.primary, confirm_copy_secondary: t.secondary, cancel_overlay: t.cancel,
    open_editor: t.editorTab, edit_selected_memo: t.memo, cycle_last_shape_kind: t.cycle, delete_selected: t.deleteBtn,
    undo: t.undo, redo: t.redo, set_semantic_default: t.semanticNames.unspecified, set_semantic_1: t.semanticNames.target,
    set_semantic_2: t.semanticNames.subject_motion, set_semantic_3: t.semanticNames.camera_motion,
    set_semantic_4: t.semanticNames.composition, toggle_redact_tool: t.redact
  };
  return <>
    <h2>{t.global}</h2>
    <div className="row"><input aria-label={t.global} value={global} onChange={e => setGlobal(e.target.value)}/>
      <button disabled={!global.trim()} onClick={() => d.act(async () => {
        const settings = await api.updateGlobalShortcut(global.trim());
        await d.refresh();
        d.notify(t.statusShortcutUpdated(settings.global_shortcut));
      })}>{t.applyShortcutBtn}</button></div>
    <h2>{t.internal}</h2>
    <p>{t.shortcutHelp}</p>
    <div className="bindings">
      {CANVAS_COMMAND_IDS.map(id => <label key={id}>{names[id]}
        <input name={id} placeholder={DEFAULT_INTERNAL_SHORTCUTS[id].join(", ")} value={bindings[id] ?? current[id].join(", ")}
          aria-invalid={issues.some(issue => issue.command === id || issue.conflictsWith === id)}
          onChange={e => setBindings({ ...bindings, [id]: e.target.value })}/></label>)}
    </div>
    {!!issues.length && <p role="alert">{t.invalid} {issues.map(i => names[i.command as CanvasCommandId]).join(", ")}</p>}
    <div className="row"><button className="primary" disabled={!!issues.length} onClick={() => d.act(async () => {
      await api.saveSettings({ ...p, default_enter_backend: d.backend, internal_shortcuts: next });
      await d.refresh();
      setBindings({});
      d.notify(t.saved);
    })}>{t.save}</button>
    <button onClick={() => { setBindings({}); d.save({ internal_shortcuts: {} }); }}>{t.reset}</button></div>
  </>;
}

const cliNames: Record<Exclude<AgentHostId, "generic">, string> = {
  codex: "codex", claude_code: "claude", antigravity: "agy", opencode: "opencode", kiro: "kiro-cli"
};
const tiers = { supported: "Supported", experimental: "Experimental", unsupported: "Unsupported" };
const modelPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

function mode1Input({ mode1: m }: SettingsV1Dto): Mode1ConfigInput {
  return { provider_kind: m.provider_kind, endpoint_url: m.endpoint_url, model_id: m.model_id,
    is_local_server: m.is_local_server, timeout_ms: m.timeout_ms };
}
function mode2Input({ mode2: m }: SettingsV1Dto): Mode2ConfigInput {
  return { active_cli: m.active_cli, model_id: m.model_id, timeout_ms: m.timeout_ms };
}

function Provider({ d, b }: { d: Desktop; b: Backend }) {
  const p = d.settings!, t = messages(p.output_language);
  const [one, setOne] = useState(() => mode1Input(p));
  const [two, setTwo] = useState(() => mode2Input(p));
  const [key, setKey] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ticket, setTicket] = useState<DoctorApprovalTicket>();
  const [preview, setPreview] = useState<{ url: string; prompt: string; size: string }>();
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
  const model = config.model_id || t.defaultModel;
  const frame = d.frame;
  const invalid = (first || !!config.model_id) && !modelPattern.test(config.model_id);

  useEffect(() => {
    if (!ticket) return;
    const timer = setTimeout(() => setTicket(undefined), ticket.expires_in_sec * 1000);
    return () => clearTimeout(timer);
  }, [ticket]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  useEffect(() => {
    setTicket(undefined);
    setPreview(undefined);
    setConfirmDelete(false);
  }, [config, p.output_language, p.active_profile, frame]);
  useEffect(() => { setKey(""); }, [one.endpoint_url, one.provider_kind]);

  async function diagnose() {
    const report = host ? await api.diagnoseCliFast(host) : await api.diagnoseMode1Fast();
    await d.refresh();
    if (report.connection_status === "failed") {
      const missing = report.notes.some(n => n.startsWith("API key missing"));
      throw { code: host ? "CLI_NOT_FOUND" : missing ? "MISSING_CREDENTIAL" : "PROVIDER_FAILED" };
    }
    d.notify(t[report.connection_status]);
  }

  async function showPreview() {
    if (!frame || frame.selecting) return;
    const data = await payload(frame, p);
    const info = await api.previewExternalPayload(data);
    const png = await api.previewExternalPng({ geometryJson: data.geometryJson, pngBytes: data.pngBytes });
    const url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
    setPreview({ url, size: info.png_width + " × " + info.png_height + " px", prompt: safeText(info.prompt) });
  }

  return <>
    <h2>{first ? "Mode 1 · BYOK / Ollama" : "Mode 2 · CLI"}</h2>
    <p>{first ? t.byok : t.cli}</p>
    <div className="config">
      {first ? <label>{t.provider}<select value={one.provider_kind}
        onChange={e => setOne({ ...one, provider_kind: e.target.value as Mode1ConfigInput["provider_kind"] })}>
        <option value="openai_compatible">OpenAI-compatible / Ollama</option>
        <option value="gemini">Gemini</option><option value="anthropic">Anthropic</option>
      </select></label> : <label>CLI<select name="active_cli" value={two.active_cli}
        onChange={e => setTwo({ ...two, active_cli: e.target.value as AgentHostId })}>
        {Object.entries(cliNames).map(([id, name]) => {
          const g = d.gates.find(item => item.host === id);
          return <option key={id} value={id}>{hosts[id as AgentHostId]} ({name}) · {g ? tiers[g.adapter_support] : "—"}</option>;
        })}
      </select></label>}
      <label>model_id<input name="model_id" maxLength={128} value={config.model_id} aria-invalid={invalid}
        placeholder={first ? "model_id" : t.defaultModel} onChange={e => first
          ? setOne({ ...one, model_id: e.target.value }) : setTwo({ ...two, model_id: e.target.value })}/></label>
      <label>{t.timeout}<input type="number" min={5} max={300} value={config.timeout_ms / 1000} onChange={e => {
        const timeout_ms = Math.round(Number(e.target.value) * 1000);
        if (first) setOne({ ...one, timeout_ms });
        else setTwo({ ...two, timeout_ms });
      }}/></label>
    </div>
    {first && <>
      <label>URL<input name="endpoint_url" type="url" autoComplete="off" value={one.endpoint_url}
        onChange={e => setOne({ ...one, endpoint_url: e.target.value.trim() })}/></label>
      <small>{t.keyHelp}</small>
      <label><input type="checkbox" checked={one.is_local_server}
        onChange={e => setOne({ ...one, is_local_server: e.target.checked })}/>{t.local}</label>
    </>}
    <div className="row">
      <button className="primary" disabled={!dirty || invalid || config.timeout_ms < 5000 || config.timeout_ms > 300000}
        onClick={() => d.act(async () => {
          const saved = first ? await api.updateMode1Config(one) : await api.updateMode2Config(two);
          setOne(mode1Input(saved));
          setTwo(mode2Input(saved));
          await d.refresh();
          d.notify(t.saved);
        })}>{t.save}</button>
      {dirty && <small>{invalid ? t.invalid : t.saveFirst}</small>}
    </div>
    {first && <section>
      <label>{t.key}<input type="password" autoComplete="new-password" spellCheck={false} value={key}
        disabled={dirty} placeholder={t.apiKeyPlaceholder} onChange={e => setKey(e.target.value)}/></label>
      <div className="row">
        <button disabled={dirty || !key.trim()} onClick={() => d.act(async () => {
          setKey(""); setTicket(undefined); setPreview(undefined);
          await api.saveMode1ApiKey(key);
          await d.refresh();
          d.notify(t.statusApiKeySaved);
        })}>{t.saveKeychainBtn}</button>
        <button className="danger" disabled={dirty} onClick={() => {
          if (!confirmDelete) setConfirmDelete(true);
          else d.act(async () => {
            setConfirmDelete(false); setKey(""); setTicket(undefined); setPreview(undefined);
            await api.clearMode1ApiKey();
            await d.refresh();
            d.notify(t.saved);
          });
        }}>{t.forget}{confirmDelete ? " ?" : ""}</button>
        {confirmDelete && <button onClick={() => setConfirmDelete(false)}>{t.cancel}</button>}
      </div>
    </section>}
    <section>
      <div className="gates">
        <div>{t.adapter}<b>{gate && tiers[gate.adapter_support]}</b></div>
        <div>{t.connection}<b>{dirty || !gate || (gate.connection_status === "verified" && !verified) ? t.unchecked : t[gate.connection_status]}</b></div>
        <div>{t.consent}<b>{!dirty && gate?.consent_valid ? "ON" : "OFF"}</b></div>
      </div>
      {unsupported && <p className="warning">{t.unsupported}</p>}
      {gate?.adapter_support === "experimental" && <p className="warning">{t.experimental}</p>}
      {installation?.detected_cli_version && <small>{safeText(installation.detected_cli_version)}</small>}
      <div className="row">
        <button disabled={dirty} onClick={() => d.act(diagnose)}>{t.diagnose}</button>
        <button disabled={dirty || unsupported || !reachable || !!ticket} onClick={() => d.act(async () => {
          setTicket(await api.requestDoctorApproval(target));
        })}>{t.reviewDoctor}</button>
      </div>
      <small>{t.cost}</small>
      {ticket && !dirty && <div className="approval" role="group" aria-label={t.reviewDoctor}>
        <b>{safeText(ticket.target_identity)} · {safeText(ticket.model_id || t.defaultModel)} · {ticket.expires_in_sec} s</b>
        <p>{t.cost}</p>
        <div className="row">
          <button className="caution" disabled={!reachable || unsupported} onClick={() => d.act(async () => {
            setTicket(undefined);
            const report = await api.runDoctorLive(ticket.target, ticket.nonce);
            await d.refresh();
            if (!report.ok) throw report.error;
            d.notify(t.verified);
          })}>{t.runDoctor}</button>
          <button onClick={() => setTicket(undefined)}>{t.cancel}</button>
        </div>
      </div>}
    </section>
    <section>
      <h3>{t.consent}</h3>
      <p>{t.terms}</p>
      <small>{safeText(identity)} · {safeText(model)} · {first && one.is_local_server ? t.local : t.remote}</small>
      {(!frame || frame.selecting) && <small>{t.needFrame}</small>}
      <div className="row">
        <button disabled={dirty || unsupported || !frame || frame.selecting}
          onClick={() => d.act(showPreview)}>{t.preview}</button>
        {gate?.consent_valid && <button disabled={dirty} onClick={() => d.act(async () => {
          await api.recordProviderConsent(target, false);
          setPreview(undefined);
          await d.refresh();
        })}>{t.revoke}</button>}
      </div>
      {preview && !dirty && <div className="preview">
        <img src={preview.url} alt={t.preview}/>
        <small>{preview.size} · {t.redact} × {frame?.session.redactions.length}</small>
        <pre>{preview.prompt}</pre>
        {!gate?.consent_valid && <button disabled={unsupported || !reachable} onClick={() => d.act(async () => {
          await api.recordProviderConsent(target, true);
          await d.refresh();
        })}>{t.accept}</button>}
        <button className="caution" disabled={!permitted(gate, false)} onClick={() => d.manual(b)}>
          {t.manual} · {safeText(model)}</button>
      </div>}
    </section>
  </>;
}

export function Settings({ d }: { d: Desktop }) {
  const p = d.settings!, t = messages(p.output_language);
  const [section, show] = useState<"general" | "keys" | Backend>("general");
  const items = { general: t.settings, keys: t.shortcuts, mode1: "Mode 1 · API", mode2: "Mode 2 · CLI" };
  return <main className="settings">
    <nav>{(Object.keys(items) as (keyof typeof items)[]).map(id =>
      <button key={id} aria-pressed={id === section} onClick={() => { show(id); d.setError(undefined); }}>{items[id]}</button>)}</nav>
    <fieldset disabled={d.busy} key={section}>
      {section === "general" ? <>
        <h2>{t.outputProfileSettingsTitle}</h2>
        <label>{t.defaultEnterBackendLabel}
          <select name="default_enter_backend" value={d.backend} onChange={e => d.save({ default_enter_backend: e.target.value as DefaultEnterBackend })}>
            <option value="mode0">{t.backendMode0Option}</option>
            {(["mode1", "mode2"] as const).map(b => <option key={b} value={b} disabled={!permitted(gateFor(p, d.gates, b), true)}>
              {items[b]} · {p[b].model_id || t.defaultModel}
            </option>)}
          </select>
        </label>
        <OutputOptions prefs={p} change={d.save}/>
        <section>
          <label><input type="checkbox" checked={p.launch_on_startup} onChange={e => {
            const enabled = e.target.checked;
            d.act(async () => { await api.setLaunchOnStartup(enabled); await d.refresh(); });
          }}/>{t.startup}</label>
          <button onClick={() => d.act(d.updates)}>{t.updates}</button>
        </section>
      </> : section === "keys" ? <Shortcuts d={d}/> : <Provider d={d} b={section}/>}
    </fieldset>
  </main>;
}
