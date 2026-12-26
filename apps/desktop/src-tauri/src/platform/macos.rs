//! macOS 14+ backend: ScreenCaptureKit in-memory capture (`SCScreenshotManager`), NSPasteboard
//! change counting / privacy markers, and overlay alpha parking. No temp files, no `screencapture`.

use super::{CapturedMonitor, WindowRect};
use crate::errors::{AppError, ErrorCode};
use block2::RcBlock;
use objc2::rc::Retained;
use objc2::{AnyThread, Message};
use objc2_app_kit::{
    NSBitmapImageRep, NSPasteboard, NSPasteboardContentsOptions, NSPasteboardTypePNG,
    NSPasteboardTypeString, NSPasteboardTypeTIFF, NSPopUpMenuWindowLevel, NSWindow,
};
use objc2_core_foundation::{CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    kCGColorSpaceSRGB, CGBitmapContextCreate, CGColorSpace, CGContext, CGEvent, CGImage,
    CGImageAlphaInfo, CGImageByteOrderInfo, CGPreflightScreenCaptureAccess,
    CGRequestScreenCaptureAccess,
};
use objc2_foundation::{NSArray, NSData, NSError, NSString};
use objc2_screen_capture_kit::{
    SCCaptureDynamicRange, SCContentFilter, SCDisplay, SCScreenshotManager, SCShareableContent,
    SCStreamConfiguration, SCWindow,
};
use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

static PERMISSION_REQUESTED: AtomicBool = AtomicBool::new(false);
const SCK_TIMEOUT: Duration = Duration::from_secs(5);
/// `SCStreamErrorUserDeclined`
const SC_ERROR_USER_DECLINED: isize = -3801;

const TRANSIENT_TYPE: &str = "org.nspasteboard.TransientType";
const CONCEALED_TYPE: &str = "org.nspasteboard.ConcealedType";

struct SendBox<T>(T);
unsafe impl<T> Send for SendBox<T> {}

fn ns_error_info(error: *mut NSError) -> (isize, String) {
    match unsafe { error.as_ref() } {
        Some(e) => (e.code(), e.localizedDescription().to_string()),
        None => (0, "unknown ScreenCaptureKit error".to_string()),
    }
}

fn permission_error(already_requested: bool) -> AppError {
    let code = super::screen_permission_error(false, already_requested)
        .unwrap_or(ErrorCode::ScreenPermissionDenied);
    let detail = if code == ErrorCode::ScreenPermissionRestartRequired {
        "Screen Recording permission changes apply after relaunching draw2prompt"
    } else {
        "allow draw2prompt under System Settings > Privacy & Security > Screen Recording"
    };
    AppError::new(code, detail)
}

fn ensure_permission() -> Result<(), AppError> {
    if CGPreflightScreenCaptureAccess() {
        return Ok(());
    }
    let already = PERMISSION_REQUESTED.swap(true, Ordering::SeqCst);
    if !already && CGRequestScreenCaptureAccess() {
        return Ok(());
    }
    Err(permission_error(already))
}

fn map_sck_error(code: isize, message: String) -> AppError {
    if code == SC_ERROR_USER_DECLINED {
        permission_error(PERMISSION_REQUESTED.load(Ordering::SeqCst))
    } else {
        AppError::new(
            ErrorCode::ScreenPermissionDenied,
            format!("ScreenCaptureKit error {code}: {message}"),
        )
    }
}

fn shareable_content() -> Result<Retained<SCShareableContent>, AppError> {
    type Msg = Result<SendBox<Retained<SCShareableContent>>, (isize, String)>;
    let (tx, rx) = mpsc::sync_channel::<Msg>(1);
    let block = RcBlock::new(move |content: *mut SCShareableContent, error: *mut NSError| {
        let msg = match unsafe { Retained::retain(content) } {
            Some(c) => Ok(SendBox(c)),
            None => Err(ns_error_info(error)),
        };
        let _ = tx.try_send(msg);
    });
    unsafe {
        SCShareableContent::getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler(
            true, true, &block,
        );
    }
    match rx.recv_timeout(SCK_TIMEOUT) {
        Ok(Ok(c)) => Ok(c.0),
        Ok(Err((code, msg))) => Err(map_sck_error(code, msg)),
        Err(_) => Err(AppError::new(
            ErrorCode::ScreenPermissionDenied,
            "ScreenCaptureKit shareable content timed out",
        )),
    }
}

fn capture_image(
    filter: &SCContentFilter,
    config: &SCStreamConfiguration,
) -> Result<CFRetained<CGImage>, AppError> {
    type Msg = Result<SendBox<CFRetained<CGImage>>, (isize, String)>;
    let (tx, rx) = mpsc::sync_channel::<Msg>(1);
    let block = RcBlock::new(move |image: *mut CGImage, error: *mut NSError| {
        let msg = match NonNull::new(image) {
            Some(ptr) => Ok(SendBox(unsafe { CFRetained::retain(ptr) })),
            None => Err(ns_error_info(error)),
        };
        let _ = tx.try_send(msg);
    });
    unsafe {
        SCScreenshotManager::captureImageWithFilter_configuration_completionHandler(
            filter,
            config,
            Some(&block),
        );
    }
    match rx.recv_timeout(SCK_TIMEOUT) {
        Ok(Ok(img)) => Ok(img.0),
        Ok(Err((code, msg))) => Err(map_sck_error(code, msg)),
        Err(_) => Err(AppError::new(
            ErrorCode::ScreenPermissionDenied,
            "SCScreenshotManager capture timed out",
        )),
    }
}

fn rect_contains(r: &CGRect, p: CGPoint) -> bool {
    p.x >= r.origin.x
        && p.y >= r.origin.y
        && p.x < r.origin.x + r.size.width
        && p.y < r.origin.y + r.size.height
}

/// Renders a CGImage into straight sRGB RGBA8 (opaque) via a bitmap context.
fn cgimage_to_rgba(image: &CGImage) -> Result<(u32, u32, Vec<u8>), AppError> {
    let width = CGImage::width(Some(image));
    let height = CGImage::height(Some(image));
    crate::image_input::check_dimensions(width as u32, height as u32)?;
    let mut buf = vec![0u8; width * height * 4];
    let space = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }))
        .ok_or_else(|| AppError::internal("sRGB color space unavailable"))?;
    let info = CGImageAlphaInfo::PremultipliedLast.0 | CGImageByteOrderInfo::Order32Big.0;
    let ctx: CFRetained<CGContext> = unsafe {
        CGBitmapContextCreate(
            buf.as_mut_ptr() as *mut c_void,
            width,
            height,
            8,
            width * 4,
            Some(&space),
            info,
        )
    }
    .ok_or_else(|| AppError::internal("CGBitmapContextCreate failed"))?;
    let rect = CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(width as f64, height as f64));
    CGContext::draw_image(Some(&ctx), rect, Some(image));
    drop(ctx);
    for px in buf.chunks_exact_mut(4) {
        px[3] = 255;
    }
    Ok((width as u32, height as u32, buf))
}

pub fn capture_monitor_at_cursor() -> Result<CapturedMonitor, AppError> {
    ensure_permission()?;
    let content = shareable_content()?;
    let cursor = CGEvent::location(CGEvent::new(None).as_deref());

    let displays = unsafe { content.displays() };
    let mut chosen: Option<Retained<SCDisplay>> = None;
    for d in displays.iter() {
        let d: &SCDisplay = &d;
        if chosen.is_none() {
            chosen = Some(d.retain());
        }
        if rect_contains(&unsafe { d.frame() }, cursor) {
            chosen = Some(d.retain());
            break;
        }
    }
    let display = chosen.ok_or_else(|| {
        AppError::new(ErrorCode::ScreenPermissionDenied, "no shareable display found")
    })?;
    let display_frame = unsafe { display.frame() };

    // Exclude this app's own windows (overlay/editor) from the capture.
    let own_pid = std::process::id() as i32;
    let all_windows = unsafe { content.windows() };
    let mut own: Vec<Retained<SCWindow>> = Vec::new();
    let mut rects: Vec<WindowRect> = Vec::new();
    let mut window_meta: Vec<(CGRect, String, isize, bool)> = Vec::new();
    for w in all_windows.iter() {
        let w: &SCWindow = &w;
        let pid = unsafe { w.owningApplication() }
            .map(|app| unsafe { app.processID() })
            .unwrap_or(-1);
        if pid == own_pid {
            own.push(w.retain());
            continue;
        }
        let title = unsafe { w.title() }.map(|t| t.to_string()).unwrap_or_default();
        window_meta.push((unsafe { w.frame() }, title, unsafe { w.windowLayer() }, unsafe { w.isOnScreen() }));
    }

    let filter = unsafe {
        SCContentFilter::initWithDisplay_excludingWindows(
            SCContentFilter::alloc(),
            &display,
            &NSArray::from_retained_slice(&own),
        )
    };
    let scale = unsafe { SCShareableContent::infoForFilter(&filter).pointPixelScale() } as f64;
    let scale = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    let width_px = (display_frame.size.width * scale).round().max(1.0) as usize;
    let height_px = (display_frame.size.height * scale).round().max(1.0) as usize;

    let config = unsafe { SCStreamConfiguration::new() };
    unsafe {
        config.setWidth(width_px);
        config.setHeight(height_px);
        config.setShowsCursor(false);
        config.setCaptureDynamicRange(SCCaptureDynamicRange::SDR);
    }
    let image = capture_image(&filter, &config)?;
    let (w, h, rgba) = cgimage_to_rgba(&image)?;

    // Window hit-test rectangles in captured pixels (layer 0 = normal app windows).
    for (frame, title, layer, on_screen) in window_meta {
        if layer != 0 || !on_screen || title.trim().is_empty() {
            continue;
        }
        let left = frame.origin.x.max(display_frame.origin.x);
        let top = frame.origin.y.max(display_frame.origin.y);
        let right = (frame.origin.x + frame.size.width).min(display_frame.origin.x + display_frame.size.width);
        let bottom = (frame.origin.y + frame.size.height).min(display_frame.origin.y + display_frame.size.height);
        let (pw, ph) = ((right - left) * scale, (bottom - top) * scale);
        if pw < 24.0 || ph < 24.0 {
            continue;
        }
        rects.push(WindowRect {
            title,
            x: ((left - display_frame.origin.x) * scale).round() as i32,
            y: ((top - display_frame.origin.y) * scale).round() as i32,
            width: pw.round() as u32,
            height: ph.round() as u32,
        });
    }

    Ok(CapturedMonitor {
        width_px: w,
        height_px: h,
        origin_x: (display_frame.origin.x * scale).round() as i32,
        origin_y: (display_frame.origin.y * scale).round() as i32,
        scale_factor: scale,
        rgba,
        windows: rects,
    })
}

// ---------------------------------------------------------------------------
// NSPasteboard
// ---------------------------------------------------------------------------

pub fn clipboard_change_count() -> u64 {
    NSPasteboard::generalPasteboard().changeCount() as u64
}

fn pasteboard_has_type(name: &str) -> bool {
    NSPasteboard::generalPasteboard()
        .types()
        .map(|types| types.iter().any(|t| t.to_string() == name))
        .unwrap_or(false)
}

/// Password managers mark secrets with `org.nspasteboard.ConcealedType`; never read those.
pub fn clipboard_has_privacy_marker() -> bool {
    pasteboard_has_type(CONCEALED_TYPE)
}

#[cfg(test)]
pub fn clipboard_has_transient_marker() -> bool {
    pasteboard_has_type(TRANSIENT_TYPE)
}

/// Current host only (no Universal Clipboard) + transient marker (clipboard managers skip it).
fn begin_private_write() -> Retained<NSPasteboard> {
    let pb = NSPasteboard::generalPasteboard();
    pb.prepareForNewContentsWithOptions(NSPasteboardContentsOptions::CurrentHostOnly);
    let transient = NSString::from_str(TRANSIENT_TYPE);
    pb.setData_forType(Some(&NSData::with_bytes(&[])), &transient);
    pb
}

pub fn write_clipboard_text(text: &str) -> Result<(), AppError> {
    let pb = begin_private_write();
    let ok = pb.setString_forType(&NSString::from_str(text), unsafe { NSPasteboardTypeString });
    if ok {
        Ok(())
    } else {
        Err(AppError::new(ErrorCode::ClipboardBusy, "NSPasteboard setString failed"))
    }
}

pub fn write_clipboard_png(png_bytes: &[u8]) -> Result<(), AppError> {
    let png = NSData::with_bytes(png_bytes);
    let tiff = NSBitmapImageRep::imageRepWithData(&png).and_then(|rep| rep.TIFFRepresentation());
    let pb = begin_private_write();
    let mut ok = pb.setData_forType(Some(&png), unsafe { NSPasteboardTypePNG });
    if let Some(tiff) = tiff {
        ok &= pb.setData_forType(Some(&tiff), unsafe { NSPasteboardTypeTIFF });
    }
    if ok {
        Ok(())
    } else {
        Err(AppError::new(ErrorCode::ClipboardBusy, "NSPasteboard setData failed"))
    }
}

// ---------------------------------------------------------------------------
// Overlay parking (alpha 0 keeps WKWebView compositing; click-through via Tauri)
// ---------------------------------------------------------------------------

pub fn park_ns_window(ns_window: *mut c_void) {
    if let Some(win) = unsafe { (ns_window as *const NSWindow).as_ref() } {
        win.setLevel(NSPopUpMenuWindowLevel - 1);
        win.setAlphaValue(0.0);
        win.setIgnoresMouseEvents(true);
        win.orderFrontRegardless();
    }
}

pub fn reveal_ns_window(ns_window: *mut c_void) {
    if let Some(win) = unsafe { (ns_window as *const NSWindow).as_ref() } {
        win.setIgnoresMouseEvents(false);
        win.setAlphaValue(1.0);
        win.orderFrontRegardless();
    }
}
