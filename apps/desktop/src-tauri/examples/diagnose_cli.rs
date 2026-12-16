//! Free Mode 2 pre-flight on this machine (no model call, no quota):
//! - resolves each CLI the way the app does (npm `.cmd` shims are parsed, never executed),
//! - runs only `--version` with the isolated child environment and whole-tree termination,
//! - for runnable (Experimental) adapters, checks that every isolation flag the app passes is
//!   listed in the installed CLI's `--help`.
//!
//! Run: cargo run --example diagnose_cli --manifest-path apps/desktop/src-tauri/Cargo.toml

use draw2prompt_lib::ipc::settings::ALL_CLI_HOSTS;
use draw2prompt_lib::platform::{run_managed_process, ProcessSpec};
use draw2prompt_lib::providers::cli::{adapter_spec, build_claude_args, child_env, diagnose_cli_fast, resolve_cli};
use draw2prompt_lib::storage::{AdapterSupportTier, AgentHostId};
use std::sync::atomic::AtomicBool;
use std::time::Duration;

fn help_text(host: AgentHostId) -> Option<String> {
    let resolved = resolve_cli(host).ok()?;
    let mut args = resolved.entry_args.clone();
    args.push("--help".into());
    let env = child_env();
    let cwd = std::env::temp_dir();
    let out = run_managed_process(
        &ProcessSpec {
            program: &resolved.program,
            args: &args,
            cwd: &cwd,
            env: &env,
            stdin: b"",
            timeout: Duration::from_secs(10),
            max_output_bytes: 512 * 1024,
        },
        &AtomicBool::new(false),
    )
    .ok()?;
    Some(format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr)))
}

fn main() {
    let mut failures = 0;
    for host in ALL_CLI_HOSTS {
        let spec = adapter_spec(host).expect("adapter table covers every Mode 2 host");
        let report = diagnose_cli_fast(host);
        println!("== {:?} (`{}`)", host, spec.binary);
        println!("   support    : {:?}", report.adapter_support);
        println!("   status     : {:?}", report.connection_status);
        println!("   executable : {}", report.binary_path.as_deref().unwrap_or("-"));
        println!("   version    : {}", report.cli_version.as_deref().unwrap_or("-"));
        for n in &report.notes {
            println!("   note       : {n}");
        }

        if spec.support == AdapterSupportTier::Experimental && host == AgentHostId::ClaudeCode {
            let argv = build_claude_args("").expect("argv without model");
            let flags: Vec<&str> = argv
                .iter()
                .map(String::as_str)
                .filter(|a| a.starts_with("--"))
                .map(|a| a.split('=').next().unwrap_or(a))
                .collect();
            match help_text(host) {
                Some(help) => {
                    for f in flags {
                        let ok = help.contains(f);
                        if !ok {
                            failures += 1;
                        }
                        println!("   help flag  : {f} {}", if ok { "listed" } else { "NOT LISTED" });
                    }
                }
                None => {
                    failures += 1;
                    println!("   help flag  : --help could not be read");
                }
            }
        }
    }
    if failures > 0 {
        std::process::exit(1);
    }
}
