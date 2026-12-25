#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if draw2prompt_lib::handoff::mcp::is_mcp_stdio_launch(std::env::args_os()) {
        std::process::exit(draw2prompt_lib::handoff::mcp::run_stdio());
    }
    draw2prompt_lib::run()
}
