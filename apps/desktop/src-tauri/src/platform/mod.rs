use crate::errors::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use ts_rs::TS;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub(crate) use windows::private_cli_dir;

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct WindowRect {
    pub title: String,
    /// Relative to the captured monitor's top-left physical pixel origin
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

pub struct CapturedMonitor {
    pub width_px: u32,
    pub height_px: u32,
    /// Physical pixel origin of the monitor in the virtual desktop (Windows) or
    /// points * scale of the display origin (macOS).
    pub origin_x: i32,
    pub origin_y: i32,
    pub scale_factor: f64,
    pub rgba: Vec<u8>,
    pub windows: Vec<WindowRect>,
}

/// Captures the monitor under the cursor into memory (never via a temp file).
pub fn capture_monitor_at_cursor() -> Result<CapturedMonitor, AppError> {
    #[cfg(target_os = "windows")]
    {
        windows::capture_monitor_at_cursor()
    }
    #[cfg(target_os = "macos")]
    {
        macos::capture_monitor_at_cursor()
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Err(AppError::new(
            ErrorCode::ScreenPermissionDenied,
            "unsupported OS for native screen capture",
        ))
    }
}

/// macOS screen-recording permission outcome. A denial that persists after the system prompt
/// was already shown in this process means the user must relaunch the app (TCC caches the
/// decision per process), hence `RESTART_REQUIRED`.
pub fn screen_permission_error(preflight_granted: bool, already_requested: bool) -> Option<ErrorCode> {
    if preflight_granted {
        None
    } else if already_requested {
        Some(ErrorCode::ScreenPermissionRestartRequired)
    } else {
        Some(ErrorCode::ScreenPermissionDenied)
    }
}

// ---------------------------------------------------------------------------
// Clipboard
// ---------------------------------------------------------------------------

/// Monotonic clipboard change token: Windows `GetClipboardSequenceNumber`, macOS
/// `NSPasteboard.changeCount`. `None` where the OS offers no such counter.
pub fn clipboard_change_token() -> Option<u64> {
    #[cfg(target_os = "windows")]
    {
        Some(windows::clipboard_sequence() as u64)
    }
    #[cfg(target_os = "macos")]
    {
        Some(macos::clipboard_change_count())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        None
    }
}

/// True when the current clipboard content is flagged private by a password manager
/// (Windows exclusion formats, macOS `org.nspasteboard.ConcealedType`).
pub fn clipboard_has_privacy_marker() -> bool {
    #[cfg(target_os = "windows")]
    {
        windows::clipboard_has_privacy_marker()
    }
    #[cfg(target_os = "macos")]
    {
        macos::clipboard_has_privacy_marker()
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        false
    }
}

/// Writes text. Windows/macOS add "exclude from clipboard history / cloud sync" markers.
pub fn write_clipboard_text(text: &str) -> Result<(), AppError> {
    #[cfg(target_os = "windows")]
    {
        windows::write_clipboard(windows::ClipboardPayload::Text(text))
    }
    #[cfg(target_os = "macos")]
    {
        macos::write_clipboard_text(text)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let mut clipboard = arboard::Clipboard::new()
            .map_err(|e| AppError::new(ErrorCode::ClipboardBusy, format!("clipboard open failed: {e}")))?;
        clipboard
            .set_text(text.to_string())
            .map_err(|e| AppError::new(ErrorCode::ClipboardBusy, format!("clipboard set_text failed: {e}")))
    }
}

/// Writes an image. Windows: `CF_DIBV5` + registered `PNG` + privacy markers; macOS: PNG + TIFF
/// with the transient marker on the current host only.
pub fn write_clipboard_png(png_bytes: &[u8]) -> Result<(), AppError> {
    let decoded = image::load_from_memory_with_format(png_bytes, image::ImageFormat::Png)
        .map_err(|e| {
            AppError::new(
                ErrorCode::ImageInvalidOrTooLarge,
                format!("png decode before clipboard failed: {e}"),
            )
        })?
        .to_rgba8();
    let (w, h) = decoded.dimensions();
    #[cfg(target_os = "windows")]
    {
        let dib = build_dibv5(w, h, decoded.as_raw());
        windows::write_clipboard(windows::ClipboardPayload::Image { dibv5: &dib, png: png_bytes })
    }
    #[cfg(target_os = "macos")]
    {
        let _ = (w, h);
        macos::write_clipboard_png(png_bytes)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let img_data = arboard::ImageData {
            width: w as usize,
            height: h as usize,
            bytes: std::borrow::Cow::Owned(decoded.into_raw()),
        };
        let mut clipboard = arboard::Clipboard::new()
            .map_err(|e| AppError::new(ErrorCode::ClipboardBusy, format!("clipboard open failed: {e}")))?;
        clipboard
            .set_image(img_data)
            .map_err(|e| AppError::new(ErrorCode::ClipboardBusy, format!("clipboard set_image failed: {e}")))
    }
}

/// Reads a clipboard image with change-token bracketing (a mid-read change discards the
/// snapshot) and password-manager privacy-marker refusal.
pub fn read_clipboard_image() -> Result<(u32, u32, Vec<u8>), AppError> {
    if clipboard_has_privacy_marker() {
        return Err(AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            "clipboard content is marked private/concealed by a password manager",
        ));
    }
    let before = clipboard_change_token();
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| AppError::new(ErrorCode::ClipboardBusy, format!("clipboard open failed: {e}")))?;
    let img = clipboard.get_image().map_err(|e| {
        AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            format!("no image on clipboard: {e}"),
        )
    })?;
    if before.is_some() && before != clipboard_change_token() {
        return Err(AppError::new(
            ErrorCode::ClipboardBusy,
            "clipboard changed mid-read; snapshot discarded",
        ));
    }
    let (w, h) = (img.width as u32, img.height as u32);
    crate::image_input::check_dimensions(w, h)?;
    let mut rgba = img.bytes.into_owned();
    if rgba.len() != (w as usize) * (h as usize) * 4 {
        return Err(AppError::new(
            ErrorCode::ImageInvalidOrTooLarge,
            "clipboard image buffer size mismatch",
        ));
    }
    // Clipboard bitmaps frequently carry garbage alpha; captures are treated as opaque.
    if rgba.chunks_exact(4).all(|p| p[3] == 0) {
        for p in rgba.chunks_exact_mut(4) {
            p[3] = 255;
        }
    }
    Ok((w, h, rgba))
}

/// Builds a `CF_DIBV5` payload: 124-byte `BITMAPV5HEADER` (BI_BITFIELDS, BGRA masks, sRGB),
/// followed by bottom-up 32-bit BGRA rows.
pub fn build_dibv5(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    const HEADER: usize = 124;
    const BI_BITFIELDS: u32 = 3;
    const LCS_SRGB: u32 = 0x7352_4742;
    const LCS_GM_IMAGES: u32 = 4;
    let (w, h) = (width as usize, height as usize);
    let mut out = Vec::with_capacity(HEADER + w * h * 4);
    let push_u32 = |v: &mut Vec<u8>, x: u32| v.extend_from_slice(&x.to_le_bytes());
    push_u32(&mut out, HEADER as u32);
    out.extend_from_slice(&(width as i32).to_le_bytes());
    out.extend_from_slice(&(height as i32).to_le_bytes()); // positive = bottom-up
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    push_u32(&mut out, BI_BITFIELDS);
    push_u32(&mut out, (w * h * 4) as u32);
    out.extend_from_slice(&[0u8; 16]); // x/y pels per meter, clr used, clr important
    push_u32(&mut out, 0x00FF_0000);
    push_u32(&mut out, 0x0000_FF00);
    push_u32(&mut out, 0x0000_00FF);
    push_u32(&mut out, 0xFF00_0000);
    push_u32(&mut out, LCS_SRGB);
    out.extend_from_slice(&[0u8; 36 + 12]); // endpoints + gamma RGB
    push_u32(&mut out, LCS_GM_IMAGES);
    out.extend_from_slice(&[0u8; 12]); // profile data, profile size, reserved
    debug_assert_eq!(out.len(), HEADER);
    for row in (0..h).rev() {
        let start = row * w * 4;
        for px in rgba[start..start + w * 4].chunks_exact(4) {
            out.extend_from_slice(&[px[2], px[1], px[0], px[3]]);
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Overlay window parking (pre-warm without throttling)
// ---------------------------------------------------------------------------

/// Keeps the overlay mapped but invisible and click-through so its webview is not throttled.
pub fn park_overlay_window(window: &tauri::WebviewWindow) -> Result<(), AppError> {
    let _ = window.set_ignore_cursor_events(true);
    #[cfg(target_os = "windows")]
    {
        let hwnd = window
            .hwnd()
            .map_err(|e| AppError::new(ErrorCode::OverlayNotReady, format!("overlay hwnd: {e}")))?;
        windows::park_window(hwnd.0 as _)
    }
    #[cfg(target_os = "macos")]
    {
        let w = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(ns) = w.ns_window() {
                    macos::park_ns_window(ns);
                }
            })
            .map_err(|e| AppError::new(ErrorCode::OverlayNotReady, format!("overlay park: {e}")))
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        window
            .hide()
            .map_err(|e| AppError::new(ErrorCode::OverlayNotReady, format!("overlay hide: {e}")))
    }
}

#[cfg(windows)]
pub fn cloak_window(window: &tauri::WebviewWindow, cloaked: bool) -> Result<(), AppError> {
    let hwnd = window
        .hwnd()
        .map_err(|e| AppError::internal(format!("window hwnd: {e}")))?;
    windows::set_cloaked(hwnd.0 as _, cloaked)
}

/// Uncloaks (alpha 1), accepts input and focuses the overlay. Call only after the current frame
/// token is composited.
pub fn reveal_overlay_window(window: &tauri::WebviewWindow) -> Result<(), AppError> {
    let _ = window.set_ignore_cursor_events(false);
    #[cfg(target_os = "windows")]
    {
        let hwnd = window
            .hwnd()
            .map_err(|e| AppError::new(ErrorCode::OverlayNotReady, format!("overlay hwnd: {e}")))?;
        windows::reveal_window(hwnd.0 as _)?;
    }
    #[cfg(target_os = "macos")]
    {
        let w = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(ns) = w.ns_window() {
                    macos::reveal_ns_window(ns);
                }
            })
            .map_err(|e| AppError::new(ErrorCode::OverlayNotReady, format!("overlay reveal: {e}")))?;
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = window.show();
    }
    #[cfg(not(target_os = "windows"))]
    let _ = window.set_focus();
    Ok(())
}

// ---------------------------------------------------------------------------
// Managed external processes (Mode 2): whole-tree termination is mandatory
// ---------------------------------------------------------------------------

pub struct ProcessSpec<'a> {
    pub program: &'a Path,
    pub args: &'a [String],
    pub cwd: &'a Path,
    /// The child environment is cleared and receives only these variables.
    pub env: &'a [(String, String)],
    pub stdin: &'a [u8],
    pub timeout: Duration,
    /// Per-stream cap; exceeding it kills the tree and returns `PROVIDER_TRUNCATED`.
    pub max_output_bytes: usize,
}

#[derive(Debug)]
pub struct ProcessOutput {
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
    pub exit_code: Option<i32>,
    pub success: bool,
}

enum Outcome {
    Exited(ExitStatus),
    Cancelled,
    TimedOut,
    Overflow,
    WaitError(String),
}

fn spawn_reader<R: Read + Send + 'static>(
    stream: Option<R>,
    cap: usize,
    overflow: Arc<AtomicBool>,
) -> thread::JoinHandle<Vec<u8>> {
    thread::spawn(move || {
        let mut kept = Vec::new();
        let Some(mut stream) = stream else { return kept };
        let mut buf = [0u8; 8192];
        loop {
            match stream.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let room = cap.saturating_sub(kept.len());
                    kept.extend_from_slice(&buf[..n.min(room)]);
                    if n > room {
                        // Keep draining so the child never blocks on a full pipe.
                        overflow.store(true, Ordering::SeqCst);
                    }
                }
            }
        }
        kept
    })
}

/// Runs `spec` bound to a Windows Job Object (`KILL_ON_JOB_CLOSE`, assigned while suspended) or a
/// Unix process group. Output pipes are drained concurrently. The whole tree is always torn down
/// (also after a normal exit) and verified gone; if that cannot be verified the call fails with
/// `PROCESS_CLEANUP_FAILED`. Where tree binding is impossible the run is refused (`CLI_UNSUPPORTED`).
pub fn run_managed_process(spec: &ProcessSpec<'_>, cancel: &AtomicBool) -> Result<ProcessOutput, AppError> {
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = (spec, cancel);
        return Err(AppError::new(
            ErrorCode::CliUnsupported,
            "process-tree isolation is unavailable on this OS",
        ));
    }
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        let mut cmd = Command::new(spec.program);
        cmd.args(spec.args)
            .current_dir(spec.cwd)
            .env_clear()
            .envs(spec.env.iter().map(|(k, v)| (k.as_str(), v.as_str())))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        let mut tree = windows::ProcessTree::spawn(&mut cmd)?;
        #[cfg(target_os = "macos")]
        let mut tree = unix_tree::ProcessTree::spawn(&mut cmd)?;

        let overflow = Arc::new(AtomicBool::new(false));
        let stdin_bytes = spec.stdin.to_vec();
        let stdin = tree.child.stdin.take();
        let writer = thread::spawn(move || {
            if let Some(mut s) = stdin {
                let _ = s.write_all(&stdin_bytes);
            }
        });
        let out = spawn_reader(tree.child.stdout.take(), spec.max_output_bytes, overflow.clone());
        let err = spawn_reader(tree.child.stderr.take(), spec.max_output_bytes, overflow.clone());

        let deadline = Instant::now() + spec.timeout;
        let outcome = loop {
            match tree.child.try_wait() {
                Ok(Some(status)) => break Outcome::Exited(status),
                Ok(None) => {}
                Err(e) => break Outcome::WaitError(e.to_string()),
            }
            if cancel.load(Ordering::SeqCst) {
                break Outcome::Cancelled;
            }
            if overflow.load(Ordering::SeqCst) {
                break Outcome::Overflow;
            }
            if Instant::now() >= deadline {
                break Outcome::TimedOut;
            }
            thread::sleep(Duration::from_millis(15));
        };

        let cleanup = tree.terminate_tree();
        let _ = writer.join();
        let stdout = out.join().unwrap_or_default();
        let stderr = err.join().unwrap_or_default();
        cleanup?;

        match outcome {
            Outcome::Exited(status) => {
                if overflow.load(Ordering::SeqCst) {
                    return Err(AppError::new(
                        ErrorCode::ProviderTruncated,
                        format!("CLI output exceeded {} bytes", spec.max_output_bytes),
                    ));
                }
                Ok(ProcessOutput {
                    stdout,
                    stderr,
                    exit_code: status.code(),
                    success: status.success(),
                })
            }
            Outcome::Cancelled => Err(AppError::new(
                ErrorCode::ProviderCancelled,
                "CLI run cancelled; process tree terminated",
            )),
            Outcome::TimedOut => Err(AppError::new(
                ErrorCode::ProviderTimeout,
                format!("CLI timed out after {} ms; process tree terminated", spec.timeout.as_millis()),
            )),
            Outcome::Overflow => Err(AppError::new(
                ErrorCode::ProviderTruncated,
                format!(
                    "CLI output exceeded {} bytes; process tree terminated",
                    spec.max_output_bytes
                ),
            )),
            Outcome::WaitError(e) => Err(AppError::new(
                ErrorCode::ProcessCleanupFailed,
                format!("waiting for CLI failed: {e}"),
            )),
        }
    }
}

#[cfg(target_os = "macos")]
mod unix_tree {
    use crate::errors::{AppError, ErrorCode};
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command};
    use std::time::{Duration, Instant};

    pub struct ProcessTree {
        pub child: Child,
        pgid: libc::pid_t,
        torn_down: bool,
    }

    fn group_alive(pgid: libc::pid_t) -> bool {
        let rc = unsafe { libc::killpg(pgid, 0) };
        if rc == 0 {
            return true;
        }
        std::io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
    }

    impl ProcessTree {
        pub fn spawn(cmd: &mut Command) -> Result<Self, AppError> {
            cmd.process_group(0);
            let child = cmd.spawn().map_err(|e| {
                AppError::new(ErrorCode::CliNotFound, format!("failed to start CLI: {e}"))
            })?;
            let pgid = child.id() as libc::pid_t;
            Ok(Self { child, pgid, torn_down: false })
        }

        /// SIGTERM -> grace -> SIGKILL -> reap leader -> verify `killpg(pgid, 0) == ESRCH`.
        pub fn terminate_tree(&mut self) -> Result<(), AppError> {
            self.torn_down = true;
            unsafe {
                libc::killpg(self.pgid, libc::SIGTERM);
            }
            let grace = Instant::now() + Duration::from_millis(500);
            while Instant::now() < grace {
                let leader_done = matches!(self.child.try_wait(), Ok(Some(_)));
                if leader_done && !group_alive(self.pgid) {
                    return Ok(());
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            unsafe {
                libc::killpg(self.pgid, libc::SIGKILL);
            }
            let _ = self.child.kill();
            let _ = self.child.wait();
            let verify = Instant::now() + Duration::from_secs(2);
            while Instant::now() < verify {
                if !group_alive(self.pgid) {
                    return Ok(());
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(AppError::new(
                ErrorCode::ProcessCleanupFailed,
                format!("process group {} still alive after SIGKILL", self.pgid),
            ))
        }
    }

    impl Drop for ProcessTree {
        fn drop(&mut self) {
            if !self.torn_down {
                unsafe {
                    libc::killpg(self.pgid, libc::SIGKILL);
                }
                let _ = self.child.wait();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_bottom_up_bgra_dibv5_with_srgb_bitfields_header() {
        // 2x2: row0 = red, green ; row1 = blue, white(alpha 128)
        let rgba = [
            255, 0, 0, 255, 0, 255, 0, 255, //
            0, 0, 255, 255, 255, 255, 255, 128,
        ];
        let dib = build_dibv5(2, 2, &rgba);
        assert_eq!(dib.len(), 124 + 16);
        let u32_at = |o: usize| u32::from_le_bytes(dib[o..o + 4].try_into().unwrap());
        let i32_at = |o: usize| i32::from_le_bytes(dib[o..o + 4].try_into().unwrap());
        assert_eq!(u32_at(0), 124);
        assert_eq!(i32_at(4), 2);
        assert_eq!(i32_at(8), 2, "positive height = bottom-up rows");
        assert_eq!(u16::from_le_bytes([dib[14], dib[15]]), 32);
        assert_eq!(u32_at(16), 3, "BI_BITFIELDS");
        assert_eq!(u32_at(20), 16);
        assert_eq!((u32_at(40), u32_at(44), u32_at(48), u32_at(52)), (0xFF0000, 0xFF00, 0xFF, 0xFF00_0000));
        assert_eq!(u32_at(56), 0x7352_4742, "LCS_sRGB");
        assert_eq!(u32_at(108), 4, "LCS_GM_IMAGES");
        // First stored row is the bottom row (blue, white) in BGRA.
        assert_eq!(&dib[124..132], &[255, 0, 0, 255, 255, 255, 255, 128]);
        assert_eq!(&dib[132..140], &[0, 0, 255, 255, 0, 255, 0, 255]);
    }

    #[test]
    fn maps_macos_permission_preflight_to_error_codes() {
        assert_eq!(screen_permission_error(true, false), None);
        assert_eq!(screen_permission_error(true, true), None);
        assert_eq!(screen_permission_error(false, false), Some(ErrorCode::ScreenPermissionDenied));
        assert_eq!(
            screen_permission_error(false, true),
            Some(ErrorCode::ScreenPermissionRestartRequired)
        );
    }

    fn base_env() -> Vec<(String, String)> {
        ["PATH", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP", "HOME"]
            .iter()
            .filter_map(|k| std::env::var(k).ok().map(|v| (k.to_string(), v)))
            .collect()
    }

    #[cfg(target_os = "windows")]
    fn system32(exe: &str) -> std::path::PathBuf {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        Path::new(&root).join("System32").join(exe)
    }

    #[cfg(target_os = "windows")]
    fn echo_program() -> (std::path::PathBuf, Vec<String>) {
        (system32("sort.exe"), vec![])
    }
    #[cfg(not(target_os = "windows"))]
    fn echo_program() -> (std::path::PathBuf, Vec<String>) {
        (std::path::PathBuf::from("/bin/cat"), vec![])
    }

    #[cfg(target_os = "windows")]
    fn sleeper_with_grandchild() -> (std::path::PathBuf, Vec<String>) {
        (
            system32("cmd.exe"),
            vec!["/d".into(), "/c".into(), "ping".into(), "-n".into(), "30".into(), "127.0.0.1".into()],
        )
    }
    #[cfg(not(target_os = "windows"))]
    fn sleeper_with_grandchild() -> (std::path::PathBuf, Vec<String>) {
        (
            std::path::PathBuf::from("/bin/sh"),
            vec!["-c".into(), "sleep 30 & sleep 30; wait".into()],
        )
    }

    #[test]
    fn managed_process_round_trips_large_stdin_through_concurrent_pipes() {
        let (program, args) = echo_program();
        // 200 KB of identical sorted lines: sort/cat output must equal the input.
        let line = "draw2prompt-managed-process-line\n";
        let input = line.repeat(200_000 / line.len());
        let env = base_env();
        let cwd = std::env::temp_dir();
        let out = run_managed_process(
            &ProcessSpec {
                program: &program,
                args: &args,
                cwd: &cwd,
                env: &env,
                stdin: input.as_bytes(),
                timeout: Duration::from_secs(20),
                max_output_bytes: 1 << 20,
            },
            &AtomicBool::new(false),
        )
        .expect("echo process should succeed");
        assert!(out.success, "exit {:?} stderr {}", out.exit_code, String::from_utf8_lossy(&out.stderr));
        let normalized = String::from_utf8_lossy(&out.stdout).replace("\r\n", "\n");
        assert_eq!(normalized.len(), input.len());
        assert_eq!(normalized, input);
    }

    #[test]
    fn managed_process_kills_grandchildren_on_timeout_and_verifies_tree_gone() {
        let (program, args) = sleeper_with_grandchild();
        let env = base_env();
        let cwd = std::env::temp_dir();
        let start = Instant::now();
        let err = run_managed_process(
            &ProcessSpec {
                program: &program,
                args: &args,
                cwd: &cwd,
                env: &env,
                stdin: b"",
                timeout: Duration::from_millis(400),
                max_output_bytes: 1 << 16,
            },
            &AtomicBool::new(false),
        )
        .unwrap_err();
        // PROCESS_CLEANUP_FAILED would mean a grandchild survived the tree kill.
        assert_eq!(err.code, ErrorCode::ProviderTimeout, "{}", err.detail);
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn managed_process_honours_cancel_flag() {
        let (program, args) = sleeper_with_grandchild();
        let env = base_env();
        let cwd = std::env::temp_dir();
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        let canceller = thread::spawn(move || {
            thread::sleep(Duration::from_millis(250));
            flag.store(true, Ordering::SeqCst);
        });
        let err = run_managed_process(
            &ProcessSpec {
                program: &program,
                args: &args,
                cwd: &cwd,
                env: &env,
                stdin: b"",
                timeout: Duration::from_secs(30),
                max_output_bytes: 1 << 16,
            },
            &cancel,
        )
        .unwrap_err();
        canceller.join().unwrap();
        assert_eq!(err.code, ErrorCode::ProviderCancelled, "{}", err.detail);
    }

    #[test]
    fn managed_process_truncates_runaway_output() {
        let (program, args) = echo_program();
        let input = format!("{}\n", "x".repeat(63)).repeat(8_192); // 512 KB of short lines
        let env = base_env();
        let cwd = std::env::temp_dir();
        let err = run_managed_process(
            &ProcessSpec {
                program: &program,
                args: &args,
                cwd: &cwd,
                env: &env,
                stdin: input.as_bytes(),
                timeout: Duration::from_secs(20),
                max_output_bytes: 4_096,
            },
            &AtomicBool::new(false),
        )
        .unwrap_err();
        assert_eq!(err.code, ErrorCode::ProviderTruncated, "{}", err.detail);
    }

    #[test]
    fn missing_program_is_cli_not_found() {
        let env = base_env();
        let cwd = std::env::temp_dir();
        let missing = cwd.join("draw2prompt-definitely-missing-binary");
        let err = run_managed_process(
            &ProcessSpec {
                program: &missing,
                args: &[],
                cwd: &cwd,
                env: &env,
                stdin: b"",
                timeout: Duration::from_secs(1),
                max_output_bytes: 1024,
            },
            &AtomicBool::new(false),
        )
        .unwrap_err();
        assert_eq!(err.code, ErrorCode::CliNotFound);
    }

    /// Real clipboard round trip. Runs on CI (`CI` set) or when explicitly opted in via
    /// `DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1` so default local runs never overwrite the user's clipboard.
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    #[test]
    fn clipboard_round_trip_with_privacy_markers_on_ci() {
        let opted_in = std::env::var("DRAW2PROMPT_RUN_CLIPBOARD_TESTS")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        if std::env::var_os("CI").is_none() && !opted_in {
            eprintln!("skipped: set CI=1 or DRAW2PROMPT_RUN_CLIPBOARD_TESTS=1 to run real clipboard test");
            return;
        }
        let before = clipboard_change_token().unwrap();
        let text = "draw2prompt clipboard check\n  keeps  spaces";
        write_clipboard_text(text).unwrap();
        let after_text = clipboard_change_token().unwrap();
        assert_ne!(before, after_text);
        let mut cb = arboard::Clipboard::new().unwrap();
        assert_eq!(cb.get_text().unwrap().replace("\r\n", "\n"), text);
        #[cfg(target_os = "windows")]
        assert!(windows::clipboard_has_history_exclusion_markers());
        #[cfg(target_os = "macos")]
        assert!(macos::clipboard_has_transient_marker());

        let img = image::RgbaImage::from_fn(3, 2, |x, y| image::Rgba([x as u8 * 80, y as u8 * 100, 30, 255]));
        let mut png = Vec::new();
        image::DynamicImage::ImageRgba8(img.clone())
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();
        write_clipboard_png(&png).unwrap();
        let (w, h, rgba) = read_clipboard_image().unwrap();
        assert_eq!((w, h), (3, 2));
        assert_eq!(rgba, img.into_raw());
        #[cfg(target_os = "windows")]
        assert!(windows::clipboard_has_history_exclusion_markers());
        #[cfg(target_os = "macos")]
        assert!(macos::clipboard_has_transient_marker());
    }
}
