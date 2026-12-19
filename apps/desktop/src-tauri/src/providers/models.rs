//! Free model listing for Mode 1 (HTTP model catalogs) and Mode 2 (official CLI `models`
//! commands). Listing never runs a model. Parsers are pure so every source format is tested;
//! ids that fail `validate_model_id` are dropped, so a listed id can always be saved.

use crate::providers::gate::validate_model_id;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct ModelListEntry {
    /// Value to store as `model_id` (OpenCode ids keep their `opencode/` / `opencode-go/` prefix).
    pub id: String,
    pub name: String,
    /// `zen`, `zen_free`, `go`, `go_free`, `local`, `credit x1.3`, ... `None` when the source has no tier.
    pub tier: Option<String>,
    /// `None` when the source does not say whether the model accepts images.
    pub supports_image: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "../../src/types/generated/")]
pub enum ModelListSource {
    /// Official HTTP model catalog.
    Api,
    /// The official CLI's own model list command.
    Cli,
    /// Built-in fallback (aliases the CLI resolves itself, or nothing).
    Fallback,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct ModelListResult {
    pub source: ModelListSource,
    pub models: Vec<ModelListEntry>,
    pub notes: Vec<String>,
}

/// API wire format a Mode 1 OpenCode model is served with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpencodeWire {
    ChatCompletions,
    Messages,
}

fn entry(id: &str, name: Option<&str>, tier: Option<String>, supports_image: Option<bool>) -> Option<ModelListEntry> {
    let id = id.trim();
    validate_model_id(id).ok()?;
    let name = name.map(str::trim).filter(|n| !n.is_empty()).unwrap_or(id);
    Some(ModelListEntry { id: id.to_string(), name: name.to_string(), tier, supports_image })
}

fn dedup(mut models: Vec<ModelListEntry>) -> Vec<ModelListEntry> {
    let mut seen = std::collections::HashSet::new();
    models.retain(|m| seen.insert(m.id.clone()));
    models
}

fn array<'a>(v: &'a Value, key: &str) -> &'a [Value] {
    v.get(key).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}

/// OpenAI-compatible `GET /v1/models`: `{"data":[{"id":..}]}`.
pub fn parse_openai_models(v: &Value, tier: Option<&str>) -> Vec<ModelListEntry> {
    dedup(
        array(v, "data")
            .iter()
            .filter_map(|m| {
                let id = m.get("id")?.as_str()?;
                entry(id, m.get("name").and_then(Value::as_str), tier.map(str::to_string), None)
            })
            .collect(),
    )
}

/// Ollama `GET /api/tags`: `{"models":[{"name":"llava:latest","details":{"families":[..]}}]}`.
/// A `clip`/`mllama` family marks a vision model; otherwise image support is unknown.
pub fn parse_ollama_tags(v: &Value) -> Vec<ModelListEntry> {
    dedup(
        array(v, "models")
            .iter()
            .filter_map(|m| {
                let id = m.get("name").or_else(|| m.get("model"))?.as_str()?;
                let vision = m["details"]["families"]
                    .as_array()
                    .map(|f| f.iter().any(|x| matches!(x.as_str(), Some("clip" | "mllama"))))
                    .unwrap_or(false);
                entry(id, None, Some("local".into()), vision.then_some(true))
            })
            .collect(),
    )
}

/// Gemini `GET /v1beta/models`: only models that support `generateContent`; `models/` is stripped.
pub fn parse_gemini_models(v: &Value) -> Vec<ModelListEntry> {
    dedup(
        array(v, "models")
            .iter()
            .filter(|m| {
                m["supportedGenerationMethods"]
                    .as_array()
                    .map(|a| a.iter().any(|x| x.as_str() == Some("generateContent")))
                    .unwrap_or(false)
            })
            .filter_map(|m| {
                let raw = m.get("name")?.as_str()?;
                let id = raw.strip_prefix("models/").unwrap_or(raw);
                entry(id, m.get("displayName").and_then(Value::as_str), None, None)
            })
            .collect(),
    )
}

/// Anthropic `GET /v1/models`: `{"data":[{"id","display_name"}],"has_more","last_id"}`.
pub fn parse_anthropic_models(v: &Value) -> Vec<ModelListEntry> {
    dedup(
        array(v, "data")
            .iter()
            .filter_map(|m| entry(m.get("id")?.as_str()?, m.get("display_name").and_then(Value::as_str), None, None))
            .collect(),
    )
}

fn is_free_price(cost: &Value) -> bool {
    let text = &cost["text"];
    text["input"]["price"].as_f64() == Some(0.0) && text["output"]["price"].as_f64() == Some(0.0)
}

fn opencode_catalog_wire(m: &Value) -> Option<OpencodeWire> {
    let api = m.get("api")?.as_object()?;
    if api.contains_key("chat-completions") {
        Some(OpencodeWire::ChatCompletions)
    } else if api.contains_key("messages") {
        Some(OpencodeWire::Messages)
    } else {
        None
    }
}

fn opencode_catalog_image(m: &Value) -> Option<bool> {
    m["modalities"]["input"]
        .as_array()
        .map(|a| a.iter().any(|x| x.as_str().map(|s| s.starts_with("image")).unwrap_or(false)))
}

/// OpenCode Zen / Go `GET .../v1/models`. Lists only chat models this app can call (chat
/// completions or Anthropic messages); ids get the `prefix/` the user sees in OpenCode itself.
/// Tier: `zen` / `go`, with `_free` when both text prices are zero.
pub fn parse_opencode_catalog(v: &Value, prefix: &str, tier: &str) -> Vec<ModelListEntry> {
    dedup(
        array(v, "data")
            .iter()
            .filter(|m| m.get("type").and_then(Value::as_str).unwrap_or("chat") == "chat")
            .filter(|m| opencode_catalog_wire(m).is_some())
            .filter_map(|m| {
                let id = m.get("id")?.as_str()?;
                let t = if is_free_price(&m["cost"]) { format!("{tier}_free") } else { tier.to_string() };
                entry(&format!("{prefix}/{id}"), m.get("name").and_then(Value::as_str), Some(t), opencode_catalog_image(m))
            })
            .collect(),
    )
}

/// Wire format and image support of `bare_id` in an OpenCode catalog.
/// `Err` when the model is missing, not a chat model this app can call, or text-only.
pub fn opencode_model_route(v: &Value, bare_id: &str) -> Result<OpencodeWire, String> {
    let m = array(v, "data")
        .iter()
        .find(|m| m.get("id").and_then(Value::as_str) == Some(bare_id))
        .ok_or_else(|| format!("model '{bare_id}' is not in the provider's model catalog"))?;
    if opencode_catalog_image(m) == Some(false) {
        return Err(format!("model '{bare_id}' does not accept image input"));
    }
    opencode_catalog_wire(m).ok_or_else(|| {
        let api = m.get("recommended_api").and_then(Value::as_str).unwrap_or("unknown");
        format!("model '{bare_id}' is served only through the '{api}' API, which Mode 1 does not call")
    })
}

/// Preview / diagnosis note on an OpenCode model's image support. `Err` when the catalog rules the
/// model out (the run would fail the same way); `Ok(Some(warning))` when image support cannot be
/// confirmed because the catalog is unavailable (the run still falls back to chat completions) or
/// silent about input modalities; `Ok(None)` when the catalog lists image input.
pub fn opencode_image_note(catalog: Result<&Value, &str>, bare_id: &str) -> Result<Option<String>, String> {
    let v = match catalog {
        Ok(v) => v,
        Err(why) => {
            return Ok(Some(format!(
                "OpenCode model catalog unavailable ({why}): image support of '{bare_id}' is unconfirmed; the request falls back to chat completions"
            )))
        }
    };
    opencode_model_route(v, bare_id)?;
    let listed = array(v, "data").iter().find(|m| m.get("id").and_then(Value::as_str) == Some(bare_id));
    Ok(match listed.and_then(opencode_catalog_image) {
        Some(true) => None,
        _ => Some(format!("the OpenCode catalog does not say whether '{bare_id}' accepts images: image support is unconfirmed")),
    })
}

/// V2 lists all providers together, without pricing or input modality metadata.
pub fn parse_opencode_v2_models(text: &str) -> Vec<ModelListEntry> {
    dedup(text.lines().filter_map(|line| {
        let id = line.trim();
        let (provider, model) = id.split_once('/')?;
        let tier = match provider { "opencode" => "zen", "opencode-go" => "go", _ => return None };
        if model.split('/').any(str::is_empty) { return None; }
        entry(id, None, Some(tier.into()), None)
    }).collect())
}

/// `opencode models <provider> --verbose`: `provider/model` header lines, each followed by a JSON
/// object (`name`, `cost`, `capabilities.input.image`).
pub fn parse_opencode_cli_models(text: &str, tier: &str) -> Vec<ModelListEntry> {
    let emit = |out: &mut Vec<ModelListEntry>, header: &str, meta: &Value| {
        let free = meta["cost"]["input"].as_f64() == Some(0.0) && meta["cost"]["output"].as_f64() == Some(0.0);
        let t = if free { format!("{tier}_free") } else { tier.to_string() };
        let image = meta["capabilities"]["input"]["image"].as_bool();
        out.extend(entry(header, meta.get("name").and_then(Value::as_str), Some(t), image));
    };
    let mut out = Vec::new();
    let mut header: Option<&str> = None;
    let mut json: Option<String> = None;
    for line in text.lines() {
        if let Some(buf) = json.as_mut() {
            buf.push_str(line);
            buf.push('\n');
            // Pretty-printed objects close with an unindented `}`.
            if line.trim_end() == "}" {
                let meta = serde_json::from_str::<Value>(buf).unwrap_or(Value::Null);
                if let Some(h) = header.take() {
                    emit(&mut out, h, &meta);
                }
                json = None;
            }
            continue;
        }
        if line.trim_end() == "{" {
            json = Some("{\n".into());
            continue;
        }
        let t = line.trim();
        if t.is_empty() || line.starts_with(char::is_whitespace) || t.contains(' ') || !t.contains('/') {
            continue;
        }
        if let Some(prev) = header.replace(t) {
            emit(&mut out, prev, &Value::Null);
        }
    }
    if let Some(h) = header {
        emit(&mut out, h, &Value::Null);
    }
    dedup(out)
}

/// `agy models`: `id<TAB>Display Name` lines (progress lines without a tab are skipped).
pub fn parse_agy_models(text: &str) -> Vec<ModelListEntry> {
    dedup(
        text.lines()
            .filter_map(|l| {
                let (id, name) = l.split_once('\t')?;
                entry(id, Some(name), None, None)
            })
            .collect(),
    )
}

/// `kiro-cli chat --list-models --format json`: `{"models":[{"model_id","model_name","rate_multiplier","rate_unit"}]}`.
pub fn parse_kiro_models(v: &Value) -> Vec<ModelListEntry> {
    dedup(
        array(v, "models")
            .iter()
            .filter_map(|m| {
                let id = m.get("model_id").or_else(|| m.get("model_name"))?.as_str()?;
                let tier = match (m["rate_multiplier"].as_f64(), m["rate_unit"].as_str()) {
                    (Some(x), Some(unit)) => Some(format!("{} x{x}", unit.to_ascii_lowercase())),
                    (Some(x), None) => Some(format!("x{x}")),
                    _ => None,
                };
                entry(id, m.get("model_name").and_then(Value::as_str), tier, None)
            })
            .collect(),
    )
}

/// `codex debug models`: `{"models":[{"slug","display_name","visibility","input_modalities"}]}`;
/// hidden models are skipped.
pub fn parse_codex_models(v: &Value) -> Vec<ModelListEntry> {
    dedup(
        array(v, "models")
            .iter()
            .filter(|m| m.get("visibility").and_then(Value::as_str) != Some("hide"))
            .filter_map(|m| {
                let image = m["input_modalities"].as_array().map(|a| a.iter().any(|x| x.as_str() == Some("image")));
                entry(m.get("slug")?.as_str()?, m.get("display_name").and_then(Value::as_str), None, image)
            })
            .collect(),
    )
}

/// Claude Code resolves these aliases to the newest model itself.
pub fn claude_alias_fallback() -> Vec<ModelListEntry> {
    [("sonnet", "Sonnet (latest)"), ("opus", "Opus (latest)"), ("haiku", "Haiku (latest)")]
        .iter()
        .filter_map(|(id, name)| entry(id, Some(name), None, Some(true)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_openai_ollama_gemini_and_anthropic_catalogs() {
        let openai = json!({"object":"list","data":[{"id":"gpt-4.1-mini"},{"id":"llava:latest"},{"id":"--bad"},{"id":"gpt-4.1-mini"}]});
        let m = parse_openai_models(&openai, Some("local"));
        assert_eq!(m.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["gpt-4.1-mini", "llava:latest"]);
        assert_eq!(m[0].tier.as_deref(), Some("local"));

        let tags = json!({"models":[
            {"name":"llava:latest","details":{"families":["llama","clip"]}},
            {"name":"qwen3:8b","details":{"families":["qwen3"]}}]});
        let m = parse_ollama_tags(&tags);
        assert_eq!(m[0].supports_image, Some(true));
        assert_eq!(m[1].supports_image, None);
        assert!(m.iter().all(|e| e.tier.as_deref() == Some("local")));

        let gemini = json!({"models":[
            {"name":"models/gemini-2.5-flash","displayName":"Gemini 2.5 Flash","supportedGenerationMethods":["generateContent","countTokens"]},
            {"name":"models/text-embedding-004","supportedGenerationMethods":["embedContent"]}]});
        let m = parse_gemini_models(&gemini);
        assert_eq!(m.len(), 1);
        assert_eq!((m[0].id.as_str(), m[0].name.as_str()), ("gemini-2.5-flash", "Gemini 2.5 Flash"));

        let anthropic = json!({"data":[{"id":"claude-sonnet-5-5","display_name":"Claude Sonnet 5.5","type":"model"}],"has_more":false});
        assert_eq!(parse_anthropic_models(&anthropic)[0].name, "Claude Sonnet 5.5");
    }

    fn opencode_catalog() -> Value {
        json!({"object":"list","data":[
            {"id":"big-pickle","name":"Big Pickle","type":"chat","modalities":{"input":["text"]},
             "cost":{"text":{"input":{"price":0},"output":{"price":0}}},"api":{"chat-completions":{}},"recommended_api":"chat-completions"},
            {"id":"claude-haiku-5-5","name":"Claude Haiku 5.5","type":"chat","modalities":{"input":["text","image/png"]},
             "cost":{"text":{"input":{"price":0.1},"output":{"price":0.5}}},"api":{"messages":{}},"recommended_api":"messages"},
            {"id":"minimax-m4","name":"MiniMax M4","type":"chat","modalities":{"input":["text","image/png"]},
             "cost":{"text":{"input":{"price":0.8},"output":{"price":3.1}}},"api":{"chat-completions":{},"messages":{}}},
            {"id":"gpt-6-luna","name":"GPT-6 Luna","type":"chat","modalities":{"input":["text","image/png"]},
             "cost":{"text":{"input":{"price":0.1},"output":{"price":0.5}}},"api":{"responses":{}},"recommended_api":"responses"},
            {"id":"text-embedding-3-small","type":"embedding","api":{"embeddings":{}}}
        ]})
    }

    #[test]
    fn opencode_catalog_distinguishes_zen_and_go_tiers_and_routes_wire_formats() {
        let v = opencode_catalog();
        let go = parse_opencode_catalog(&v, "opencode-go", "go");
        let ids: Vec<&str> = go.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["opencode-go/big-pickle", "opencode-go/claude-haiku-5-5", "opencode-go/minimax-m4"]);
        assert_eq!(go[0].tier.as_deref(), Some("go_free"));
        assert_eq!(go[1].tier.as_deref(), Some("go"));
        assert_eq!(go[0].supports_image, Some(false));
        let zen = parse_opencode_catalog(&v, "opencode", "zen");
        assert!(zen.iter().all(|e| e.id.starts_with("opencode/")));
        assert_eq!(zen[0].tier.as_deref(), Some("zen_free"));

        assert_eq!(opencode_model_route(&v, "claude-haiku-5-5"), Ok(OpencodeWire::Messages));
        // Both offered: chat completions wins.
        assert_eq!(opencode_model_route(&v, "minimax-m4"), Ok(OpencodeWire::ChatCompletions));
        assert!(opencode_model_route(&v, "gpt-6-luna").unwrap_err().contains("responses"));
        assert!(opencode_model_route(&v, "big-pickle").unwrap_err().contains("image"));
        assert!(opencode_model_route(&v, "nope").unwrap_err().contains("catalog"));
    }

    #[test]
    fn opencode_image_support_is_a_warning_when_unconfirmed_and_an_error_when_ruled_out() {
        let mut v = opencode_catalog();
        assert_eq!(opencode_image_note(Ok(&v), "claude-haiku-5-5"), Ok(None));
        // Catalog unavailable: warn, never block (the run falls back to chat completions).
        let w = opencode_image_note(Err("OpenCode models request timed out"), "minimax-m4").unwrap().unwrap();
        assert!(w.contains("unavailable") && w.contains("unconfirmed") && w.contains("minimax-m4") && w.contains("timed out"));
        // Listed without input modalities: warn.
        v["data"][2].as_object_mut().unwrap().remove("modalities");
        assert!(opencode_image_note(Ok(&v), "minimax-m4").unwrap().unwrap().contains("does not say"));
        // Ruled out by the catalog: the same error the run would give.
        assert!(opencode_image_note(Ok(&v), "big-pickle").unwrap_err().contains("image"));
        assert!(opencode_image_note(Ok(&v), "nope").unwrap_err().contains("catalog"));
    }

    #[test]
    fn parses_cli_model_lists() {
        let verbose = "opencode-go/claude-haiku-5-5\n{\n  \"id\": \"claude-haiku-5-5\",\n  \"name\": \"Claude Haiku 5.5\",\n  \"cost\": {\n    \"input\": 0.1,\n    \"output\": 0.5\n  },\n  \"capabilities\": {\n    \"input\": {\n      \"image\": true\n    }\n  }\n}\nopencode-go/beam-contributor\n{\n  \"name\": \"Beam Contributor\",\n  \"cost\": {\n    \"input\": 0,\n    \"output\": 0\n  },\n  \"capabilities\": {\n    \"input\": {\n      \"image\": false\n    }\n  }\n}\n";
        let m = parse_opencode_cli_models(verbose, "go");
        assert_eq!(m.len(), 2, "{m:?}");
        assert_eq!((m[0].id.as_str(), m[0].tier.as_deref(), m[0].supports_image), ("opencode-go/claude-haiku-5-5", Some("go"), Some(true)));
        assert_eq!((m[1].name.as_str(), m[1].tier.as_deref()), ("Beam Contributor", Some("go_free")));
        // Plain (non-verbose) output still yields ids.
        let plain = parse_opencode_cli_models("opencode/big-pickle\nopencode/iceman-free\n", "zen");
        assert_eq!(plain.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["opencode/big-pickle", "opencode/iceman-free"]);

        let agy = parse_agy_models("Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\nclaude-opus-5-5-low\tClaude Opus 5.5 (Low)\n");
        assert_eq!(agy.len(), 2);
        assert_eq!(agy[1].name, "Claude Opus 5.5 (Low)");

        let kiro = json!({"models":[{"model_name":"auto","model_id":"auto","rate_multiplier":1.0,"rate_unit":"Credit"},
            {"model_name":"claude-sonnet-4.5","model_id":"claude-sonnet-4.5","rate_multiplier":1.3,"rate_unit":"Credit"}],"default_model":"auto"});
        let k = parse_kiro_models(&kiro);
        assert_eq!(k[1].tier.as_deref(), Some("credit x1.3"));

        let codex = json!({"models":[{"slug":"gpt-6.3-astra","display_name":"GPT-6.3-Astra","visibility":"list","input_modalities":["text","image"]},
            {"slug":"gpt-reserve","visibility":"hide"}]});
        let c = parse_codex_models(&codex);
        assert_eq!(c.len(), 1);
        assert_eq!((c[0].name.as_str(), c[0].supports_image), ("GPT-6.3-Astra", Some(true)));

        assert!(claude_alias_fallback().iter().all(|e| validate_model_id(&e.id).is_ok()));
    }
}
