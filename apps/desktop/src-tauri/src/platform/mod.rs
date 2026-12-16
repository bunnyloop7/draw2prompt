use crate::errors::AppError;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "macos")]
mod macos;

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct WindowRect {
    pub title: String,
    /// Relative to captured monitor's top-left physical pixel origin
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

pub struct CapturedMonitor {
    pub width_px: u32,
    pub height_px: u32,
    pub origin_x: i32,
    pub origin_y: i32,
    pub scale_factor: f64,
    pub rgba: Vec<u8>,
    pub windows: Vec<WindowRect>,
}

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
            crate::errors::ErrorCode::ScreenPermissionDenied,
            "unsupported OS for native screen capture",
        ))
    }
}

pub fn get_clipboard_sequence() -> Option<u32> {
    #[cfg(target_os = "windows")]
    {
        Some(windows::get_clipboard_sequence())
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

pub fn clipboard_has_privacy_marker() -> bool {
    #[cfg(target_os = "windows")]
    {
        windows::clipboard_has_privacy_marker()
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

pub fn write_clipboard_text(text: &str) -> Result<(), AppError> {
    let mut clipboard = arboard::Clipboard::new().map_err(|e| {
        AppError::new(
            crate::errors::ErrorCode::ClipboardBusy,
            format!("clipboard open failed: {e}"),
        )
    })?;
    clipboard.set_text(text.to_string()).map_err(|e| {
        AppError::new(
            crate::errors::ErrorCode::ClipboardBusy,
            format!("clipboard set_text failed: {e}"),
        )
    })
}

pub fn write_clipboard_png(png_bytes: &[u8]) -> Result<(), AppError> {
    let decoded = image::load_from_memory_with_format(png_bytes, image::ImageFormat::Png)
        .map_err(|e| {
            AppError::new(
                crate::errors::ErrorCode::ImageInvalidOrTooLarge,
                format!("png decode before clipboard failed: {e}"),
            )
        })?
        .to_rgba8();

    let (w, h) = decoded.dimensions();
    let img_data = arboard::ImageData {
        width: w as usize,
        height: h as usize,
        bytes: std::borrow::Cow::Owned(decoded.into_raw()),
    };

    let mut clipboard = arboard::Clipboard::new().map_err(|e| {
        AppError::new(
            crate::errors::ErrorCode::ClipboardBusy,
            format!("clipboard open failed: {e}"),
        )
    })?;
    clipboard.set_image(img_data).map_err(|e| {
        AppError::new(
            crate::errors::ErrorCode::ClipboardBusy,
            format!("clipboard set_image failed: {e}"),
        )
    })
}

/// Reads clipboard image with sequence-bracket verification and privacy-marker filtering.
pub fn read_clipboard_image() -> Result<(u32, u32, Vec<u8>), AppError> {
    if clipboard_has_privacy_marker() {
        return Err(AppError::new(
            crate::errors::ErrorCode::ImageInvalidOrTooLarge,
            "clipboard content marked private/excluded by password manager",
        ));
    }

    let seq_before = get_clipboard_sequence();
    let mut clipboard = arboard::Clipboard::new().map_err(|e| {
        AppError::new(
            crate::errors::ErrorCode::ClipboardBusy,
            format!("clipboard open failed: {e}"),
        )
    })?;
    let img = clipboard.get_image().map_err(|e| {
        AppError::new(
            crate::errors::ErrorCode::ImageInvalidOrTooLarge,
            format!("no image on clipboard: {e}"),
        )
    })?;
    let seq_after = get_clipboard_sequence();
    if seq_before.is_some() && seq_before != seq_after {
        return Err(AppError::new(
            crate::errors::ErrorCode::ClipboardBusy,
            "clipboard changed mid-read; snapshot discarded",
        ));
    }

    Ok((img.width as u32, img.height as u32, img.bytes.into_owned()))
}

pub fn run_managed_process(
    exe: &std::path::Path,
    args: &[String],
    cwd: &std::path::Path,
    stdin_payload: &str,
    timeout_ms: u32,
) -> Result<String, AppError> {
    #[cfg(target_os = "windows")]
    {
        windows::run_managed_process(exe, args, cwd, stdin_payload, timeout_ms)
    }
    #[cfg(target_os = "macos")]
    {
        macos::run_managed_process(exe, args, cwd, stdin_payload, timeout_ms)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = (exe, args, cwd, stdin_payload, timeout_ms);
        Err(AppError::new(
            crate::errors::ErrorCode::CliUnsupported,
            "unsupported OS for managed CLI execution",
        ))
    }
}
