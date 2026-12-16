use super::{CapturedMonitor, WindowRect};
use crate::errors::{AppError, ErrorCode};
use std::io::Write;
use std::mem::{size_of, zeroed};
use std::os::windows::io::AsRawHandle;
use std::path::Path;
use std::process::{Command, Stdio};
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, POINT, RECT};
use windows_sys::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
};
use windows_sys::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, GetMonitorInfoW,
    MonitorFromPoint, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    DIB_RGB_COLORS, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST, SRCCOPY,
};
use windows_sys::Win32::System::DataExchange::{
    GetClipboardSequenceNumber, IsClipboardFormatAvailable, RegisterClipboardFormatW,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetCursorPos, GetWindowTextLengthW, GetWindowTextW, IsIconic, IsWindowVisible,
};

struct EnumContext {
    mon_rect: RECT,
    results: Vec<WindowRect>,
}

unsafe extern "system" fn enum_windows_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam as *mut EnumContext);
    if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
        return 1;
    }

    let mut cloaked: u32 = 0;
    let hr_cloak = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED as u32,
        &mut cloaked as *mut u32 as *mut _,
        size_of::<u32>() as u32,
    );
    if hr_cloak == 0 && cloaked != 0 {
        return 1;
    }

    let title_len = GetWindowTextLengthW(hwnd);
    if title_len <= 0 {
        return 1;
    }
    let mut buf = vec![0u16; (title_len + 1) as usize];
    let copied = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
    let title = String::from_utf16_lossy(&buf[..copied.max(0) as usize]);
    if title == "draw2prompt-overlay" || title.trim().is_empty() {
        return 1;
    }

    let mut rect: RECT = zeroed();
    let hr = DwmGetWindowAttribute(
        hwnd,
        DWMWA_EXTENDED_FRAME_BOUNDS as u32,
        &mut rect as *mut RECT as *mut _,
        size_of::<RECT>() as u32,
    );
    if hr != 0 {
        return 1;
    }

    // Clip to active monitor bounds
    let left = rect.left.max(ctx.mon_rect.left);
    let top = rect.top.max(ctx.mon_rect.top);
    let right = rect.right.min(ctx.mon_rect.right);
    let bottom = rect.bottom.min(ctx.mon_rect.bottom);
    if right - left < 24 || bottom - top < 24 {
        return 1;
    }

    ctx.results.push(WindowRect {
        title,
        x: left - ctx.mon_rect.left,
        y: top - ctx.mon_rect.top,
        width: (right - left) as u32,
        height: (bottom - top) as u32,
    });
    1
}

pub fn capture_monitor_at_cursor() -> Result<CapturedMonitor, AppError> {
    unsafe {
        let mut pt: POINT = zeroed();
        if GetCursorPos(&mut pt) == 0 {
            return Err(AppError::new(
                ErrorCode::ScreenPermissionDenied,
                "GetCursorPos failed",
            ));
        }

        let hmon: HMONITOR = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut mon_info: MONITORINFO = zeroed();
        mon_info.cbSize = size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(hmon, &mut mon_info) == 0 {
            return Err(AppError::new(
                ErrorCode::ScreenPermissionDenied,
                "GetMonitorInfoW failed",
            ));
        }

        let mut dpi_x: u32 = 96;
        let mut dpi_y: u32 = 96;
        let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
        let scale_factor = (dpi_x as f64) / 96.0;

        let rc = mon_info.rcMonitor;
        let width = (rc.right - rc.left).max(1) as u32;
        let height = (rc.bottom - rc.top).max(1) as u32;

        let screen_dc = GetDC(null_mut());
        if screen_dc.is_null() {
            return Err(AppError::new(
                ErrorCode::ScreenPermissionDenied,
                "GetDC(NULL) failed",
            ));
        }
        let mem_dc = CreateCompatibleDC(screen_dc);
        if mem_dc.is_null() {
            ReleaseDC(null_mut(), screen_dc);
            return Err(AppError::new(
                ErrorCode::ScreenPermissionDenied,
                "CreateCompatibleDC failed",
            ));
        }

        let mut bmi: BITMAPINFO = zeroed();
        bmi.bmiHeader = BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32), // top-down DIB
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..zeroed()
        };

        let mut bits_ptr: *mut std::ffi::c_void = null_mut();
        let hbm = CreateDIBSection(mem_dc, &bmi, DIB_RGB_COLORS, &mut bits_ptr, null_mut(), 0);
        if hbm.is_null() || bits_ptr.is_null() {
            DeleteDC(mem_dc);
            ReleaseDC(null_mut(), screen_dc);
            return Err(AppError::new(
                ErrorCode::ScreenPermissionDenied,
                "CreateDIBSection failed",
            ));
        }

        let old_obj = SelectObject(mem_dc, hbm);
        let ok = BitBlt(
            mem_dc,
            0,
            0,
            width as i32,
            height as i32,
            screen_dc,
            rc.left,
            rc.top,
            SRCCOPY,
        );

        let pixel_count = (width as usize) * (height as usize);
        let mut rgba = vec![0u8; pixel_count * 4];
        if ok != 0 {
            let src = std::slice::from_raw_parts(bits_ptr as *const u8, pixel_count * 4);
            for i in 0..pixel_count {
                let o = i * 4;
                rgba[o] = src[o + 2]; // R
                rgba[o + 1] = src[o + 1]; // G
                rgba[o + 2] = src[o]; // B
                rgba[o + 3] = 255; // Opaque alpha
            }
        }

        SelectObject(mem_dc, old_obj);
        DeleteObject(hbm);
        DeleteDC(mem_dc);
        ReleaseDC(null_mut(), screen_dc);

        if ok == 0 {
            return Err(AppError::new(
                ErrorCode::ScreenPermissionDenied,
                "BitBlt capture failed",
            ));
        }

        let mut enum_ctx = EnumContext {
            mon_rect: rc,
            results: Vec::new(),
        };
        EnumWindows(
            Some(enum_windows_cb),
            &mut enum_ctx as *mut EnumContext as LPARAM,
        );

        Ok(CapturedMonitor {
            width_px: width,
            height_px: height,
            origin_x: rc.left,
            origin_y: rc.top,
            scale_factor,
            rgba,
            windows: enum_ctx.results,
        })
    }
}

pub fn get_clipboard_sequence() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

pub fn clipboard_has_privacy_marker() -> bool {
    const MARKERS: &[&str] = &[
        "ExcludeClipboardContentFromMonitorProcessing\0",
        "Clipboard Viewer Ignore\0",
    ];
    unsafe {
        for marker in MARKERS {
            let wide: Vec<u16> = marker.encode_utf16().collect();
            let fmt = RegisterClipboardFormatW(wide.as_ptr());
            if fmt != 0 && IsClipboardFormatAvailable(fmt) != 0 {
                return true;
            }
        }
        false
    }
}

/// Runs an external official CLI binary bound to a Windows Job Object with
/// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` so grandchild processes cannot survive timeout/cancel.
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

    let mut child = cmd.spawn().map_err(|e| {
        AppError::new(
            ErrorCode::CliNotFound,
            format!("failed spawning {}: {e}", exe.display()),
        )
    })?;

    let job_handle = unsafe {
        let job = CreateJobObjectW(null(), null());
        if !job.is_null() {
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let _ = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            let proc_handle = child.as_raw_handle();
            let _ = AssignProcessToJobObject(job, proc_handle as _);
        }
        job
    };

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
                    if !job_handle.is_null() {
                        TerminateJobObject(job_handle, 1);
                        CloseHandle(job_handle);
                    }
                }
                return Err(AppError::new(
                    ErrorCode::ProcessCleanupFailed,
                    format!("wait error: {e}"),
                ));
            }
        }
    };

    if timed_out {
        let terminated = unsafe {
            if !job_handle.is_null() {
                let ok = TerminateJobObject(job_handle, 1) != 0;
                CloseHandle(job_handle);
                ok
            } else {
                child.kill().is_ok()
            }
        };
        let _ = child.wait();
        if !terminated {
            return Err(AppError::new(
                ErrorCode::ProcessCleanupFailed,
                "timed out and failed to terminate job tree",
            ));
        }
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

    unsafe {
        if !job_handle.is_null() {
            CloseHandle(job_handle);
        }
    }

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::new(
            ErrorCode::CliUnverified,
            format!("CLI exited with {:?}: {}", output.status.code(), stderr),
        ));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn captures_active_windows_monitor_and_enumerates_dwm_windows() {
        let start = Instant::now();
        let cap = capture_monitor_at_cursor().expect("Windows GDI monitor capture should succeed");
        let elapsed_ms = start.elapsed().as_millis();
        assert!(cap.width_px >= 320);
        assert!(cap.height_px >= 240);
        assert_eq!(cap.rgba.len(), (cap.width_px as usize) * (cap.height_px as usize) * 4);
        assert!(cap.scale_factor > 0.0);
        // Verify alpha channel is forced opaque
        assert_eq!(cap.rgba[3], 255);
        println!(
            "Windows GDI capture verified: {}x{} scale={} windows={} elapsed={}ms",
            cap.width_px,
            cap.height_px,
            cap.scale_factor,
            cap.windows.len(),
            elapsed_ms
        );
    }

    #[test]
    fn job_object_terminates_timed_out_child_process() {
        let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        let ping_exe = Path::new(&sys_root).join("System32").join("PING.EXE");
        if !ping_exe.is_file() {
            return;
        }
        let cwd = std::env::temp_dir();
        let args = vec!["127.0.0.1".into(), "-n".into(), "6".into()];
        let err = run_managed_process(&ping_exe, &args, &cwd, "", 250).unwrap_err();
        assert_eq!(err.code, ErrorCode::ProviderTimeout);
    }
}
