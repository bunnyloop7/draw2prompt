//! OpenCode 2.6.4 replaces --pure with a private server and ordered policies.
//! Never infer compatibility from a missing flag or retry a failed run with fewer restrictions.
use super::*;
use serde_json::{json, Value};

pub(super) fn is_v2(version: &str) -> Result<bool, AppError> {
    let number = version
        .trim()
        .strip_prefix("opencode ")
        .unwrap_or(version.trim());
    let number = number.strip_prefix('v').unwrap_or(number);
    if number == "2.6.4" {
        Ok(true)
    } else if number.starts_with("1.")
        && number.split('.').count() == 3
        && number.split('.').all(|s| s.parse::<u32>().is_ok())
    {
        Ok(false)
    } else {
        Err(unsupported("unverified OpenCode version"))
    }
}

fn unsupported(reason: &str) -> AppError {
    AppError::new(ErrorCode::CliUnsupported, reason)
}

fn config() -> Value {
    let deny = json!([{"action":"*", "resource":"*", "effect":"deny"}]);
    let policies: Vec<_> = [
        "tool.use",
        "mcp.use",
        "plugin.use",
        "skill.use",
        "websearch.use",
    ]
    .map(|action| json!({"action":action, "resource":"*", "effect":"deny"}))
    .into();
    json!({
        "permissions": deny, "policies": policies,
        "share": "disabled", "snapshots": false, "update": "disable",
        "agents": {"draw2prompt": {
            "mode": "primary", "permissions": deny, "steps": 2,
            "system": "Interpret the attached image and user message only. Never execute tools or commands."
        }}
    })
}

fn sandbox() -> Result<Sandbox, AppError> {
    let name = format!("draw2prompt_cli_{}", uuid::Uuid::new_v4().simple());
    #[cfg(windows)]
    let dir = crate::platform::private_cli_dir(&name);
    #[cfg(unix)]
    let dir = {
        use std::os::unix::fs::DirBuilderExt;
        let path = Path::new("/private/tmp").join(name);
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&path)
            .map(|_| path)
    };
    let sandbox =
        Sandbox(dir.map_err(|_| unsupported("cannot create private OpenCode directory"))?);
    let config_dir = sandbox.path().join("config/opencode");
    std::fs::create_dir_all(&config_dir)
        .and_then(|_| std::fs::write(config_dir.join("opencode.json"), config().to_string()))
        .map_err(|_| unsupported("cannot write isolated OpenCode configuration"))?;
    Ok(sandbox)
}

fn environment(root: &Path) -> Vec<(String, String)> {
    let mut env = cli_env(AgentHostId::Opencode, None, root);
    env.retain(|(k, _)| {
        k != "OPENCODE_CONFIG_CONTENT"
            && !["TEMP", "TMP", "TMPDIR"]
                .iter()
                .any(|v| k.eq_ignore_ascii_case(v))
    });
    for k in ["TEMP", "TMP", "TMPDIR"] {
        env.push((k.into(), root.display().to_string()));
    }
    env.push((
        "OPENCODE_DB".into(),
        root.join("session.db").display().to_string(),
    ));
    env
}

// Reject extra sources, including inherited project and machine-wide overrides.
// Never include diagnostic output (possibly containing secrets) in the error.
fn verify_sources(root: &Path, bytes: &[u8]) -> Result<(), AppError> {
    let invalid = || unsupported("OpenCode did not confirm the isolated configuration");
    let sources: Vec<Value> = serde_json::from_slice(bytes).map_err(|_| invalid())?;
    let dir = root.join("config/opencode");
    let mut confirmed = false;
    for source in sources {
        let path = Path::new(source["path"].as_str().ok_or_else(invalid)?);
        match source["type"].as_str() {
            Some("directory") if path == dir => (),
            Some("document")
                if !confirmed
                    && path == dir.join("opencode.json")
                    && source["info"] == config() =>
            {
                confirmed = true
            }
            _ => return Err(invalid()),
        }
    }
    if !confirmed {
        return Err(invalid());
    }
    Ok(())
}

pub(super) fn prepare(
    resolved: &ResolvedCli,
    key: Option<&str>,
    cancel: &AtomicBool,
) -> Result<(Sandbox, Vec<(String, String)>), AppError> {
    let sandbox = sandbox()?;
    let mut env = environment(sandbox.path());
    let mut args = resolved.entry_args.clone();
    args.extend(strings(&["debug", "config", "--standalone"]));
    let out = run_managed_process(
        &ProcessSpec {
            program: &resolved.program,
            args: &args,
            cwd: sandbox.path(),
            env: &env,
            stdin: b"",
            timeout: HELP_TIMEOUT,
            max_output_bytes: 512 * 1024,
        },
        cancel,
    )?;
    if !out.success {
        return Err(unsupported("OpenCode configuration check failed"));
    }
    verify_sources(sandbox.path(), &out.stdout)?;
    if let Some(key) = key.map(str::trim).filter(|k| !k.is_empty()) {
        env.push(("OPENCODE_API_KEY".into(), key.into()));
    }
    Ok((sandbox, env))
}

pub(super) fn args(model: &str) -> Result<Vec<String>, AppError> {
    validate_cli_model(AgentHostId::Opencode, model)?;
    let mut args = strings(&[
        "run",
        "--standalone",
        "--agent=draw2prompt",
        "--title=draw2prompt",
        "--format",
        "json",
    ]);
    if !model.is_empty() {
        args.push(format!("--model={model}"));
    }
    args.push(format!("--file={SANDBOX_IMAGE}"));
    Ok(args)
}

pub(super) fn parse(stdout: &str) -> Result<CliAnswer, AppError> {
    let invalid = || unsupported("unverified OpenCode event stream; result discarded");
    let mut started = false;
    let mut finished = false;
    for line in stdout.lines().filter(|s| !s.trim().is_empty()) {
        let v: Value = serde_json::from_str(line).map_err(|_| invalid())?;
        let part = &v["part"];
        match v["type"].as_str() {
            Some("error") => {
                return Err(cli_error(
                    v["error"]["message"].as_str().unwrap_or("OpenCode error"),
                ))
            }
            Some("step_start") if !started && part["type"] == "step-start" => started = true,
            Some("text" | "reasoning") if started && !finished && v["type"] == part["type"] => (),
            Some("step_finish") if started && !finished && part["type"] == "step-finish" => {
                match part["reason"].as_str() {
                    Some("stop") => finished = true,
                    Some("length") => {
                        return Err(AppError::new(
                            ErrorCode::ProviderTruncated,
                            "OpenCode response truncated",
                        ))
                    }
                    _ => return Err(invalid()),
                }
            }
            _ => return Err(invalid()),
        }
    }
    if !finished {
        return Err(invalid());
    }
    parse_opencode_json(stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_falls_back_to_a_relaxed_command() {
        assert!(!is_v2("1.19.6").unwrap());
        assert!(is_v2("opencode v2.6.4").unwrap());
        for unknown in ["", "opencode v2.6.40", "2.6.4-dev", "3.0.0"] {
            assert!(is_v2(unknown).is_err());
        }
        let model = "opencode-go/deepseek-v4.1-flash#high";
        let argv = args(model).unwrap();
        for flag in [
            "--standalone",
            "--agent=draw2prompt",
            "--file=input.png",
            "--title=draw2prompt",
        ] {
            assert!(argv.iter().any(|a| a == flag));
        }
        assert!(argv.contains(&format!("--model={model}")));
        assert!(!argv.iter().any(|a| a == "--auto" || a == "--pure"));
        assert!(build_opencode_args(model).is_err());
        for bad in ["x/#high", "x/y#", "x/y#a#b", "x/y#h i", "x/y#h/z"] {
            assert!(args(bad).is_err());
        }
    }

    #[test]
    fn verifies_deny_rules_and_rejects_other_config_sources() {
        let root = Path::new("sandbox");
        let dir = root.join("config/opencode");
        let document = json!({"type":"document","path":dir.join("opencode.json"),"info":config()});
        let sources = json!([document, {"type":"directory","path":dir}]);
        assert!(verify_sources(root, sources.to_string().as_bytes()).is_ok());
        let policy = &sources[0]["info"];
        assert_eq!(
            policy["permissions"],
            json!([{"action":"*","resource":"*","effect":"deny"}])
        );
        assert_eq!(
            policy["agents"]["draw2prompt"]["permissions"],
            policy["permissions"]
        );
        for action in [
            "tool.use",
            "plugin.use",
            "mcp.use",
            "skill.use",
            "websearch.use",
        ] {
            assert!(policy["policies"]
                .as_array()
                .unwrap()
                .contains(&json!({"action":action,"resource":"*","effect":"deny"})));
        }
        let mut changed = sources.clone();
        changed[0]["info"]["policies"][0]["effect"] = json!("allow");
        for invalid in [
            json!([]),
            changed,
            json!([document, document]),
            json!([document,{"type":"directory","path":"outside"}]),
        ] {
            assert!(verify_sources(root, invalid.to_string().as_bytes()).is_err());
        }
    }

    #[test]
    fn removes_private_config_and_database_even_on_early_return() {
        let s = sandbox().unwrap();
        let root = s.path().to_owned();
        let env = environment(&root);
        for key in ["OPENCODE_DB", "XDG_CONFIG_HOME", "TEMP", "TMP", "TMPDIR"] {
            let values: Vec<_> = env
                .iter()
                .filter(|(k, _)| k.eq_ignore_ascii_case(key))
                .collect();
            assert_eq!(values.len(), 1);
            assert!(Path::new(&values[0].1).starts_with(&root));
        }
        assert!(env
            .iter()
            .all(|(k, _)| k != "OPENCODE_CONFIG_CONTENT" && k != "OPENCODE_API_KEY"));
        std::fs::write(root.join("session.db"), "fixture").unwrap();
        drop(s);
        assert!(!root.exists());
    }

    #[test]
    fn requires_complete_tool_free_json_events() {
        let start = r#"{"type":"step_start","part":{"type":"step-start"}}"#;
        let answer = r#"{"type":"text","part":{"type":"text","text":"Green"}}"#;
        let finish = r#"{"type":"step_finish","part":{"type":"step-finish","reason":"stop"}}"#;
        let ok = format!("{start}\n{answer}\n{finish}");
        assert_eq!(parse(&ok).unwrap().text, "Green");
        for extra in [
            "bad",
            r#"{"type":"tool_use","part":{"state":{"status":"completed"}}}"#,
            r#"{"type":"text","part":{"type":"tool","text":"Green"}}"#,
            r#"{"type":"new_tool"}"#,
        ] {
            assert!(parse(&format!("{start}\n{extra}\n{answer}\n{finish}")).is_err());
        }
        assert!(parse(&format!("{start}\n{answer}")).is_err());
        assert_eq!(
            parse(&ok.replace("stop", "length")).unwrap_err().code,
            ErrorCode::ProviderTruncated
        );
    }

    #[test]
    fn separates_tiers_without_guessing_cost_or_image_support() {
        let models = crate::providers::models::parse_opencode_v2_models(
            "opencode-go/m\nopencode/m-free\nopencode-go/m\nother/m\nopencode/\nopencode-go/x y\nopencode-go//x\n");
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].tier.as_deref(), Some("go"));
        assert_eq!(models[1].tier.as_deref(), Some("zen"));
        assert!(models.iter().all(|m| m.supports_image.is_none()));
    }
}
