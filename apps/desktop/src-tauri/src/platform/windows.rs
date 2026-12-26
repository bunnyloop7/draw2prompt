use super::{CapturedMonitor, WindowRect};
use crate::errors::{AppError, ErrorCode};
use std::mem::{size_of, zeroed};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command};
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{CloseHandle, GlobalFree, BOOL, HANDLE, HWND, LPARAM, POINT, RECT};
use windows_sys::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DwmSetWindowAttribute, DWMWA_CLOAK, DWMWA_CLOAKED,
    DWMWA_EXTENDED_FRAME_BOUNDS,
};
use windows_sys::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, GetMonitorInfoW,
    MonitorFromPoint, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    DIB_RGB_COLORS, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST, SRCCOPY,
};
use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, GetClipboardSequenceNumber,
    IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicAccountingInformation,
    JobObjectExtendedLimitInformation, QueryInformationJobObject, SetInformationJobObject,
    TerminateJobObject, JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows_sys::Win32::System::Threading::{
    OpenThread, ResumeThread, CREATE_NO_WINDOW, CREATE_SUSPENDED, THREAD_SUSPEND_RESUME,
};
use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, EnumWindows, GetCursorPos, GetWindowTextLengthW,
    GetWindowTextW, IsIconic, IsWindowVisible, SetForegroundWindow, ShowWindowAsync, HWND_MESSAGE, SW_SHOWNOACTIVATE,
};

/// OpenCode includes cwd and TEMP in its system prompt. Create a fresh directory
/// outside the user profile with a protected, inheritable owner-only DACL.
pub fn private_cli_dir(name: &str) -> std::io::Result<std::path::PathBuf> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Authorization::ConvertStringSecurityDescriptorToSecurityDescriptorW;
    use windows_sys::Win32::Security::SECURITY_ATTRIBUTES;
    use windows_sys::Win32::Storage::FileSystem::CreateDirectoryW;

    let root = std::env::var_os("ProgramData").map(std::path::PathBuf::from)
        .filter(|p| p.is_absolute() && p.file_name().is_some_and(|n| n.eq_ignore_ascii_case("ProgramData")))
        .ok_or_else(|| std::io::Error::other("no system ProgramData directory"))?;
    let path = root.join(name);
    let wide: Vec<_> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let sddl: Vec<_> = "D:P(A;OICI;FA;;;OW)\0".encode_utf16().collect();
    let mut descriptor = null_mut();
    unsafe {
        if ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), 1, &mut descriptor, null_mut()) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let sa = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor,
            bInheritHandle: 0,
        };
        let failed = CreateDirectoryW(wide.as_ptr(), &sa) == 0;
        let error = failed.then(std::io::Error::last_os_error);
        LocalFree(descriptor);
        if let Some(e) = error { return Err(e); }
    }
    Ok(path)
}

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

pub fn clipboard_sequence() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn register_format(name: &str) -> u32 {
    let w = wide(name);
    unsafe { RegisterClipboardFormatW(w.as_ptr()) }
}

const CF_UNICODETEXT: u32 = 13;
const CF_DIBV5: u32 = 17;
/// Windows 10+ clipboard history / cloud clipboard opt-out formats (DWORD 0 = exclude).
const HISTORY_MARKER: &str = "CanIncludeInClipboardHistory";
const CLOUD_MARKER: &str = "CanUploadToCloudClipboard";

/// Password-manager style "do not process" markers present on the current clipboard.
pub fn clipboard_has_privacy_marker() -> bool {
    [
        "ExcludeClipboardContentFromMonitorProcessing",
        "Clipboard Viewer Ignore",
    ]
    .iter()
    .any(|name| {
        let fmt = register_format(name);
        fmt != 0 && unsafe { IsClipboardFormatAvailable(fmt) } != 0
    })
}

/// True when the clipboard carries our history and cloud exclusion markers set to 0.
#[cfg(test)]
pub fn clipboard_has_history_exclusion_markers() -> bool {
    use windows_sys::Win32::System::DataExchange::GetClipboardData;
    let _owner = match ClipboardOwner::open() {
        Ok(o) => o,
        Err(_) => return false,
    };
    [HISTORY_MARKER, CLOUD_MARKER].iter().all(|name| unsafe {
        let fmt = register_format(name);
        if fmt == 0 || IsClipboardFormatAvailable(fmt) == 0 {
            return false;
        }
        let h = GetClipboardData(fmt);
        if h.is_null() {
            return false;
        }
        let p = GlobalLock(h) as *const u32;
        if p.is_null() {
            return false;
        }
        let v = *p;
        GlobalUnlock(h);
        v == 0
    })
}

pub enum ClipboardPayload<'a> {
    Text(&'a str),
    Image { dibv5: &'a [u8], png: &'a [u8] },
}

/// Movable HGLOBAL owned until handed to `SetClipboardData`.
struct GlobalBuf(HANDLE);

impl GlobalBuf {
    fn from_bytes(bytes: &[u8]) -> Result<Self, AppError> {
        unsafe {
            let h = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            if h.is_null() {
                return Err(AppError::new(ErrorCode::ClipboardBusy, "GlobalAlloc failed"));
            }
            let p = GlobalLock(h) as *mut u8;
            if p.is_null() {
                GlobalFree(h);
                return Err(AppError::new(ErrorCode::ClipboardBusy, "GlobalLock failed"));
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len());
            GlobalUnlock(h);
            Ok(Self(h))
        }
    }

    fn into_clipboard(self, format: u32) -> Result<(), AppError> {
        let h = self.0;
        std::mem::forget(self);
        if unsafe { SetClipboardData(format, h) }.is_null() {
            unsafe { GlobalFree(h) };
            return Err(AppError::new(
                ErrorCode::ClipboardBusy,
                format!("SetClipboardData({format}) failed"),
            ));
        }
        Ok(())
    }
}

impl Drop for GlobalBuf {
    fn drop(&mut self) {
        unsafe { GlobalFree(self.0) };
    }
}

/// Opens the clipboard with a message-only owner window (so `EmptyClipboard` assigns a real
/// owner), retrying while another process holds it.
struct ClipboardOwner(HWND);

impl ClipboardOwner {
    fn open() -> Result<Self, AppError> {
        let class = wide("STATIC");
        let hwnd = unsafe {
            CreateWindowExW(0, class.as_ptr(), null(), 0, 0, 0, 0, 0, HWND_MESSAGE, null_mut(), null_mut(), null())
        };
        if hwnd.is_null() {
            return Err(AppError::new(ErrorCode::ClipboardBusy, "clipboard owner window creation failed"));
        }
        for _ in 0..20 {
            if unsafe { OpenClipboard(hwnd) } != 0 {
                return Ok(Self(hwnd));
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        unsafe { DestroyWindow(hwnd) };
        Err(AppError::new(ErrorCode::ClipboardBusy, "clipboard is held by another application"))
    }
}

impl Drop for ClipboardOwner {
    fn drop(&mut self) {
        unsafe {
            CloseClipboard();
            DestroyWindow(self.0);
        }
    }
}

/// All global memory is prepared before the clipboard is emptied, so a failure never leaves the
/// clipboard half-written by us.
pub fn write_clipboard(payload: ClipboardPayload<'_>) -> Result<(), AppError> {
    let png_fmt = register_format("PNG");
    let history_fmt = register_format(HISTORY_MARKER);
    let cloud_fmt = register_format(CLOUD_MARKER);
    if history_fmt == 0 || cloud_fmt == 0 {
        return Err(AppError::new(ErrorCode::ClipboardBusy, "clipboard format registration failed"));
    }
    let mut items: Vec<(u32, GlobalBuf)> = Vec::new();
    match payload {
        ClipboardPayload::Text(text) => {
            let utf16: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
            let bytes: Vec<u8> = utf16.iter().flat_map(|c| c.to_le_bytes()).collect();
            items.push((CF_UNICODETEXT, GlobalBuf::from_bytes(&bytes)?));
        }
        ClipboardPayload::Image { dibv5, png } => {
            items.push((CF_DIBV5, GlobalBuf::from_bytes(dibv5)?));
            if png_fmt != 0 {
                items.push((png_fmt, GlobalBuf::from_bytes(png)?));
            }
        }
    }
    items.push((history_fmt, GlobalBuf::from_bytes(&0u32.to_le_bytes())?));
    items.push((cloud_fmt, GlobalBuf::from_bytes(&0u32.to_le_bytes())?));

    let _owner = ClipboardOwner::open()?;
    if unsafe { EmptyClipboard() } == 0 {
        return Err(AppError::new(ErrorCode::ClipboardBusy, "EmptyClipboard failed"));
    }
    for (format, buf) in items {
        buf.into_clipboard(format)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Overlay cloaking
// ---------------------------------------------------------------------------

pub fn set_cloaked(hwnd: HWND, cloaked: bool) -> Result<(), AppError> {
    let value: BOOL = if cloaked { 1 } else { 0 };
    let hr = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_CLOAK as u32,
            &value as *const BOOL as *const _,
            size_of::<BOOL>() as u32,
        )
    };
    if hr != 0 {
        return Err(AppError::new(
            ErrorCode::OverlayNotReady,
            format!("DwmSetWindowAttribute(DWMWA_CLOAK) failed: 0x{hr:08x}"),
        ));
    }
    Ok(())
}

/// Cloaked + shown without activation: invisible, excluded from Alt-Tab, never focused, but the
/// webview keeps rendering because the window counts as visible.
pub fn park_window(hwnd: HWND) -> Result<(), AppError> {
    set_cloaked(hwnd, true)?;
    if unsafe { IsWindowVisible(hwnd) } == 0 {
        unsafe { ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE) };
    }
    Ok(())
}

pub fn reveal_window(hwnd: HWND) -> Result<(), AppError> {
    if unsafe { IsWindowVisible(hwnd) } == 0 {
        unsafe { ShowWindowAsync(hwnd, SW_SHOWNOACTIVATE) };
    }
    set_cloaked(hwnd, false)?;
    // tao's `set_focus` skips windows that were shown through Win32 directly.
    unsafe { SetForegroundWindow(hwnd) };
    Ok(())
}

// ---------------------------------------------------------------------------
// Job Object process tree
// ---------------------------------------------------------------------------

pub struct ProcessTree {
    pub child: Child,
    job: HANDLE,
}

unsafe impl Send for ProcessTree {}

fn resume_process_threads(pid: u32) -> u32 {
    let mut resumed = 0;
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snap.is_null() || snap as isize == -1 {
            return 0;
        }
        let mut entry: THREADENTRY32 = zeroed();
        entry.dwSize = size_of::<THREADENTRY32>() as u32;
        if Thread32First(snap, &mut entry) != 0 {
            loop {
                if entry.th32OwnerProcessID == pid {
                    let th = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID);
                    if !th.is_null() {
                        if ResumeThread(th) != u32::MAX {
                            resumed += 1;
                        }
                        CloseHandle(th);
                    }
                }
                if Thread32Next(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
    }
    resumed
}

impl ProcessTree {
    /// Spawns suspended, binds the process to a fresh `KILL_ON_JOB_CLOSE` job and only then
    /// resumes it, so no descendant can start outside the job. Binding failure refuses the run.
    pub fn spawn(cmd: &mut Command) -> Result<Self, AppError> {
        cmd.creation_flags(CREATE_SUSPENDED | CREATE_NO_WINDOW);
        let mut child = cmd
            .spawn()
            .map_err(|e| AppError::new(ErrorCode::CliNotFound, format!("failed to start CLI: {e}")))?;
        let refuse = |child: &mut Child, detail: &str| {
            let _ = child.kill();
            let _ = child.wait();
            AppError::new(ErrorCode::CliUnsupported, detail.to_string())
        };
        unsafe {
            let job = CreateJobObjectW(null(), null());
            if job.is_null() {
                return Err(refuse(&mut child, "Job Object unavailable; refusing to run the CLI"));
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
            info.BasicLimitInformation.LimitFlags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
            let set = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if set == 0 {
                CloseHandle(job);
                return Err(refuse(&mut child, "cannot configure Job Object; refusing to run the CLI"));
            }
            if AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) == 0 {
                CloseHandle(job);
                return Err(refuse(&mut child, "cannot bind CLI to a Job Object; refusing to run"));
            }
            if resume_process_threads(child.id()) == 0 {
                TerminateJobObject(job, 1);
                let _ = child.wait();
                CloseHandle(job);
                return Err(AppError::new(
                    ErrorCode::ProcessCleanupFailed,
                    "could not resume the suspended CLI process",
                ));
            }
            Ok(Self { child, job })
        }
    }

    fn active_processes(&self) -> Option<u32> {
        unsafe {
            let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = zeroed();
            let ok = QueryInformationJobObject(
                self.job,
                JobObjectBasicAccountingInformation,
                &mut info as *mut _ as *mut _,
                size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                null_mut(),
            );
            (ok != 0).then_some(info.ActiveProcesses)
        }
    }

    /// Terminates every process in the job and verifies `ActiveProcesses == 0`.
    pub fn terminate_tree(&mut self) -> Result<(), AppError> {
        unsafe {
            TerminateJobObject(self.job, 1);
        }
        let _ = self.child.wait();
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            match self.active_processes() {
                Some(0) => return Ok(()),
                Some(n) if Instant::now() >= deadline => {
                    return Err(AppError::new(
                        ErrorCode::ProcessCleanupFailed,
                        format!("{n} process(es) still alive in the CLI job after termination"),
                    ))
                }
                None => {
                    return Err(AppError::new(
                        ErrorCode::ProcessCleanupFailed,
                        "cannot query the CLI job object",
                    ))
                }
                _ => std::thread::sleep(Duration::from_millis(20)),
            }
        }
    }
}

impl Drop for ProcessTree {
    fn drop(&mut self) {
        unsafe {
            TerminateJobObject(self.job, 1);
            CloseHandle(self.job);
        }
    }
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
        assert!(cap.rgba.chunks_exact(4).all(|p| p[3] == 255));
        println!(
            "Windows GDI capture verified: {}x{} scale={} windows={} elapsed={}ms",
            cap.width_px,
            cap.height_px,
            cap.scale_factor,
            cap.windows.len(),
            elapsed_ms
        );
    }
}
