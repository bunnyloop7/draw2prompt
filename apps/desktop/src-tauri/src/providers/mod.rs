pub mod cli;
pub mod external;
pub mod gate;
pub mod mode1;
pub mod models;

pub use cli::FastDiagnoseReport;
pub use gate::{
    compute_verification_fingerprint, evaluate_gate, host_key, validate_model_id, BackendGateStatus,
    FingerprintInput,
};

use crate::errors::{AppError, ErrorCode};
use image::ImageEncoder;

pub fn encode_png(raw: &[u8], width: u32, height: u32, color: image::ExtendedColorType) -> Result<Vec<u8>, AppError> {
    let mut out = Vec::new();
    image::codecs::png::PngEncoder::new(&mut out)
        .write_image(raw, width, height, color)
        .map_err(|e| AppError::new(ErrorCode::ImageInvalidOrTooLarge, format!("PNG re-encode failed: {e}")))?;
    Ok(out)
}

/// Re-encodes an annotated PNG as plain RGBA8 with no metadata chunks (used for local copies).
pub fn reencode_clean_sdr_png(input_png: &[u8]) -> Result<Vec<u8>, AppError> {
    let img = image::load_from_memory_with_format(input_png, image::ImageFormat::Png)
        .map_err(|e| AppError::new(ErrorCode::ImageInvalidOrTooLarge, format!("invalid PNG: {e}")))?
        .to_rgba8();
    crate::image_input::check_dimensions(img.width(), img.height())?;
    encode_png(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
}
