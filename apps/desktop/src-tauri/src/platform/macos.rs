use super::{CapturedMonitor, WindowRect};
use crate::errors::{AppError, ErrorCode};
use std::io::Write;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Captures the active monitor on macOS 14+ using the system ScreenCaptureKit-backed
/// `screencapture -x -t png` one-shot bridge until native SCScreenshotManager bindings are
/// verified on M4 Pro hardware.
pub fn capture_monitor_at_cursor() -> Result<CapturedMonitor, AppError> {
    let tmp = std::env::temp_dir().join(format!("draw2prompt_mac_{}.png", uuid::Uuid::new_v4()));
    let status = Command::new("/usr/sbin/screencapture")
        .args(["-x", "-m", "-t", "png"])
        .arg(&tmp)
        .status()
        .map_err(|e| {
            AppError::new(
                ErrorCode::ScreenPermissionDenied,
                format!("screencapture invocation failed: {e}"),
            )
        })?;

    if !status.success() || !tmp.exists() {
        let _ = std::fs::remove_file(&tmp);
        return Err(AppError::new(
            ErrorCode::ScreenPermissionDenied,
            "macOS Screen Recording permission denied or capture cancelled",
        ));
    }

    let bytes = std::fs::read(&tmp).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        AppError::new(ErrorCode::ScreenPermissionDenied, format!("read failed: {e}"))
    })?;
    let _ = std::fs::remove_file(&tmp);

    let img = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)
        .map_err(|e| AppError::new(ErrorCode::ImageInvalidOrTooLarge, format!("decode failed: {e}")))?
        .to_rgba8();
    let (w, h) = img.dimensions();

    Ok(CapturedMonitor {
        width_px: w,
        height_px: h,
        origin_x: 0,
        origin_y: 0,
        scale_factor: 2.0,
        rgba: img.into_raw(),
        windows: Vec::<WindowRect>::new(),
    })
}

/// Runs an external CLI in its own process group (`PGID`) and performs
/// SIGTERM -> grace -> SIGKILL -> reap on timeout.
pub fn run_managed_process(
    exe: &Path,
    args: &[String],
    cwd: &Path,
    stdin_payload: &str,
    timeout_ms: u32,
) -> Result<String, AppError> {
    let mut cmd = Command::new(exe);
    cmd.args(args)
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    unsafe {
        cmd.pre_exec(|| {
            libc::setpgid(0, 0);
            Ok(())
        });
    }

    let mut child = cmd.spawn().map_err(|e| {
        AppError::new(
            ErrorCode::CliNotFound,
            format!("failed spawning {}: {e}", exe.display()),
        )
    })?;

    let pgid = child.id() as libc::pid_t;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(stdin_payload.as_bytes());
    }

    let deadline = Instant::now() + Duration::from_millis(timeout_ms as u64);
    let timed_out = loop {
        match child.try_wait() {
            Ok(Some(_)) => break false,
            Ok(None) => {
                if Instant::now() >= deadline {
                    break true;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(e) => {
                unsafe {
                    libc::killpg(pgid, libc::SIGKILL);
                }
                return Err(AppError::new(
                    ErrorCode::ProcessCleanupFailed,
                    format!("wait error: {e}"),
                ));
            }
        }
    };

    if timed_out {
        unsafe {
            libc::killpg(pgid, libc::SIGTERM);
        }
        std::thread::sleep(Duration::from_millis(300));
        unsafe {
            libc::killpg(pgid, libc::SIGKILL);
        }
        let _ = child.wait();
        return Err(AppError::new(
            ErrorCode::ProviderTimeout,
            format!("CLI timed out after {}ms", timeout_ms),
        ));
    }

    let output = child.wait_with_output().map_err(|e| {
        AppError::new(
            ErrorCode::ProcessCleanupFailed,
            format!("failed collecting output: {e}"),
        )
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::new(
            ErrorCode::CliUnverified,
            format!("CLI exited with {:?}: {}", output.status.code(), stderr),
        ));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}
