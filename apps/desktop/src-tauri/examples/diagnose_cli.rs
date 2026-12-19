//! Free Mode 2 pre-flight on this machine (no model call, no quota):
//! - resolves each CLI the way the app does (npm `.cmd` shims are parsed, never executed),
//! - runs the app's own free diagnosis: `--version`, then the adapter's help (e.g. `codex exec --help`,
//!   `opencode run --help`), which must list every isolation flag the app passes,
//!   with the isolated child environment and whole-tree termination,
//! - with `--models`, also runs each CLI's free model-list command and prints the count.
//!
//! Run: cargo run --example diagnose_cli --manifest-path apps/desktop/src-tauri/Cargo.toml [-- --models]

use draw2prompt_lib::ipc::settings::ALL_CLI_HOSTS;
use draw2prompt_lib::providers::cli::{
    adapter_spec, diagnose_cli_fast, isolation_flags, list_models_via_cli, missing_isolation_flags, resolve_cli,
};
use draw2prompt_lib::storage::{AdapterSupportTier, ConnectionStatus};

fn main() {
    let list_models = std::env::args().any(|a| a == "--models");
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
        if spec.support == AdapterSupportTier::Unsupported || report.binary_path.is_none() {
            continue;
        }
        if report.connection_status != ConnectionStatus::BinaryFound {
            failures += 1;
        }
        let version = report.cli_version.as_deref().unwrap_or("");
        match resolve_cli(host).and_then(|r| missing_isolation_flags(host, &r, version)) {
            Ok(missing) => {
                for f in isolation_flags(host, version).expect("verified CLI version") {
                    let ok = !missing.contains(&f);
                    println!("   help flag  : {f} {}", if ok { "listed" } else { "NOT LISTED" });
                }
            }
            Err(e) => println!("   help flag  : `{}` could not be read: {}", spec.help_args.join(" "), e.detail),
        }
        if list_models {
            match list_models_via_cli(host, None) {
                Ok((models, notes)) => {
                    let tiers: std::collections::BTreeSet<String> =
                        models.iter().filter_map(|m| m.tier.clone()).collect();
                    println!("   models     : {} (tiers: {:?})", models.len(), tiers);
                    for n in notes {
                        println!("   models note: {n}");
                    }
                }
                Err(e) => println!("   models     : {:?} {}", e.code, e.detail),
            }
        }
    }
    if failures > 0 {
        std::process::exit(1);
    }
}
