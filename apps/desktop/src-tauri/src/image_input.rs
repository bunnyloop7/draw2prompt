//! Untrusted still-image intake (file drop / paste / open): format allowlist, size caps checked
//! before any pixel allocation, EXIF orientation, and first-frame selection for animations.

use crate::errors::{AppError, ErrorCode};
use image::codecs::bmp::BmpDecoder;
use image::codecs::jpeg::JpegDecoder;
use image::codecs::png::PngDecoder;
use image::codecs::webp::WebPDecoder;
use image::{AnimationDecoder, DynamicImage, ImageDecoder, ImageFormat, Limits};
use std::io::Cursor;

/// Raw input byte cap (50 MiB).
pub const MAX_INPUT_BYTES: usize = 50 * 1024 * 1024;
/// 8K UHD pixel budget (7680 x 4320).
pub const MAX_PIXELS: u64 = 7680 * 4320;
const MAX_DECODE_ALLOC: u64 = 512 * 1024 * 1024;

#[derive(Debug)]
pub struct DecodedImage {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

fn invalid(detail: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::ImageInvalidOrTooLarge, detail)
}

pub fn check_dimensions(width: u32, height: u32) -> Result<(), AppError> {
    if width == 0 || height == 0 {
        return Err(invalid("image has zero width or height"));
    }
    if (width as u64) * (height as u64) > MAX_PIXELS {
        return Err(invalid(format!(
            "image {width}x{height} exceeds the 8K pixel limit ({MAX_PIXELS} pixels)"
        )));
    }
    Ok(())
}

fn decoder_limits() -> Limits {
    let mut limits = Limits::default();
    limits.max_alloc = Some(MAX_DECODE_ALLOC);
    limits.max_image_width = Some(32_768);
    limits.max_image_height = Some(32_768);
    limits
}

/// Header-only checks, then EXIF orientation, then decode of the first frame only.
fn decode_still<D: ImageDecoder>(mut decoder: D) -> Result<DynamicImage, AppError> {
    decoder
        .set_limits(decoder_limits())
        .map_err(|e| invalid(format!("decoder limits rejected image: {e}")))?;
    let (w, h) = decoder.dimensions();
    check_dimensions(w, h)?;
    let orientation = decoder
        .orientation()
        .unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder)
        .map_err(|e| invalid(format!("unsupported or corrupted image: {e}")))?;
    img.apply_orientation(orientation);
    Ok(img)
}

fn first_frame<'a, A: AnimationDecoder<'a>>(anim: A) -> Result<DynamicImage, AppError> {
    let frame = anim
        .into_frames()
        .next()
        .ok_or_else(|| invalid("animated image has no frames"))?
        .map_err(|e| invalid(format!("animated image first frame failed: {e}")))?;
    Ok(DynamicImage::ImageRgba8(frame.into_buffer()))
}

/// Decodes PNG / JPEG / WebP / BMP into straight RGBA8. Animated PNG/WebP use the first frame.
pub fn decode_still_image(bytes: &[u8]) -> Result<DecodedImage, AppError> {
    if bytes.is_empty() {
        return Err(invalid("image is empty"));
    }
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(invalid(format!(
            "image is {} bytes; the input limit is 50 MiB",
            bytes.len()
        )));
    }
    let format = image::guess_format(bytes)
        .map_err(|_| invalid("unrecognized image format (allowed: PNG, JPEG, WebP, BMP)"))?;
    let decode_err = |e: image::ImageError| invalid(format!("unsupported or corrupted image: {e}"));

    let img = match format {
        ImageFormat::Png => {
            let mut dec = PngDecoder::with_limits(Cursor::new(bytes), decoder_limits())
                .map_err(decode_err)?;
            let (w, h) = dec.dimensions();
            check_dimensions(w, h)?;
            if dec.is_apng().map_err(decode_err)? {
                let orientation = dec
                    .orientation()
                    .unwrap_or(image::metadata::Orientation::NoTransforms);
                let mut img = first_frame(dec.apng().map_err(decode_err)?)?;
                img.apply_orientation(orientation);
                img
            } else {
                decode_still(dec)?
            }
        }
        ImageFormat::Jpeg => decode_still(JpegDecoder::new(Cursor::new(bytes)).map_err(decode_err)?)?,
        ImageFormat::WebP => {
            let mut dec = WebPDecoder::new(Cursor::new(bytes)).map_err(decode_err)?;
            let (w, h) = dec.dimensions();
            check_dimensions(w, h)?;
            if dec.has_animation() {
                let orientation = dec
                    .orientation()
                    .unwrap_or(image::metadata::Orientation::NoTransforms);
                let mut img = first_frame(dec)?;
                img.apply_orientation(orientation);
                img
            } else {
                decode_still(dec)?
            }
        }
        ImageFormat::Bmp => decode_still(BmpDecoder::new(Cursor::new(bytes)).map_err(decode_err)?)?,
        other => {
            return Err(invalid(format!(
                "image format {other:?} is not allowed (allowed: PNG, JPEG, WebP, BMP)"
            )))
        }
    };

    let rgba = img.to_rgba8();
    let (width, height) = rgba.dimensions();
    check_dimensions(width, height)?;
    Ok(DecodedImage {
        width,
        height,
        rgba: rgba.into_raw(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageEncoder, Rgba, RgbaImage};

    fn crc32(data: &[u8]) -> u32 {
        let mut crc = 0xFFFF_FFFFu32;
        for &b in data {
            crc ^= b as u32;
            for _ in 0..8 {
                crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
            }
        }
        !crc
    }

    fn encode_png(img: &RgbaImage) -> Vec<u8> {
        let mut out = Vec::new();
        image::codecs::png::PngEncoder::new(&mut out)
            .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
            .unwrap();
        out
    }

    fn split_colors(w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, _| {
            if x < w / 2 {
                Rgba([255, 0, 0, 255])
            } else {
                Rgba([0, 0, 255, 255])
            }
        })
    }

    fn is_reddish(p: &[u8]) -> bool {
        p[0] > 180 && p[1] < 80 && p[2] < 80
    }
    fn is_bluish(p: &[u8]) -> bool {
        p[2] > 180 && p[0] < 80 && p[1] < 80
    }

    #[test]
    fn applies_exif_orientation_6_to_jpeg() {
        let img = split_colors(32, 16);
        let rgb = DynamicImage::ImageRgba8(img).to_rgb8();
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 95)
            .write_image(rgb.as_raw(), 32, 16, image::ExtendedColorType::Rgb8)
            .unwrap();
        // APP1 Exif segment: little-endian TIFF, one IFD entry Orientation(0x0112)=6.
        let mut tiff = b"II*\0".to_vec();
        tiff.extend_from_slice(&8u32.to_le_bytes());
        tiff.extend_from_slice(&1u16.to_le_bytes());
        tiff.extend_from_slice(&0x0112u16.to_le_bytes());
        tiff.extend_from_slice(&3u16.to_le_bytes());
        tiff.extend_from_slice(&1u32.to_le_bytes());
        tiff.extend_from_slice(&6u16.to_le_bytes());
        tiff.extend_from_slice(&0u16.to_le_bytes());
        tiff.extend_from_slice(&0u32.to_le_bytes());
        let mut payload = b"Exif\0\0".to_vec();
        payload.extend_from_slice(&tiff);
        let mut with_exif = jpeg[..2].to_vec();
        with_exif.extend_from_slice(&[0xFF, 0xE1]);
        with_exif.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
        with_exif.extend_from_slice(&payload);
        with_exif.extend_from_slice(&jpeg[2..]);

        let decoded = decode_still_image(&with_exif).unwrap();
        // Rotate 90 CW: 32x16 becomes 16x32, the red left half becomes the top half.
        assert_eq!((decoded.width, decoded.height), (16, 32));
        let px = |x: u32, y: u32| {
            let o = ((y * decoded.width + x) * 4) as usize;
            decoded.rgba[o..o + 4].to_vec()
        };
        assert!(is_reddish(&px(8, 4)), "top should be red: {:?}", px(8, 4));
        assert!(is_bluish(&px(8, 28)), "bottom should be blue: {:?}", px(8, 28));
    }

    #[test]
    fn decodes_first_frame_of_apng() {
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, 4, 4);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.set_animated(2, 0).unwrap();
            let mut writer = enc.write_header().unwrap();
            let red: Vec<u8> = [255u8, 0, 0, 255].repeat(16);
            let green: Vec<u8> = [0u8, 255, 0, 255].repeat(16);
            writer.write_image_data(&red).unwrap();
            writer.write_image_data(&green).unwrap();
            writer.finish().unwrap();
        }
        let decoded = decode_still_image(&out).unwrap();
        assert_eq!((decoded.width, decoded.height), (4, 4));
        assert_eq!(&decoded.rgba[0..4], &[255, 0, 0, 255]);
    }

    fn riff_chunk(fourcc: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut c = fourcc.to_vec();
        c.extend_from_slice(&(data.len() as u32).to_le_bytes());
        c.extend_from_slice(data);
        if data.len() % 2 == 1 {
            c.push(0);
        }
        c
    }

    fn u24(v: u32) -> [u8; 3] {
        [(v & 0xFF) as u8, ((v >> 8) & 0xFF) as u8, ((v >> 16) & 0xFF) as u8]
    }

    /// Extracts the VP8L chunk (header included) from a lossless single-frame WebP.
    fn vp8l_chunk(color: [u8; 4]) -> Vec<u8> {
        let img = RgbaImage::from_pixel(4, 4, Rgba(color));
        let mut webp = Vec::new();
        image::codecs::webp::WebPEncoder::new_lossless(&mut webp)
            .write_image(img.as_raw(), 4, 4, image::ExtendedColorType::Rgba8)
            .unwrap();
        let mut pos = 12;
        while pos + 8 <= webp.len() {
            let size = u32::from_le_bytes(webp[pos + 4..pos + 8].try_into().unwrap()) as usize;
            let end = pos + 8 + size + (size % 2);
            if &webp[pos..pos + 4] == b"VP8L" {
                return webp[pos..end.min(webp.len())].to_vec();
            }
            pos = end;
        }
        panic!("encoder produced no VP8L chunk");
    }

    #[test]
    fn decodes_first_frame_of_animated_webp() {
        let mut vp8x = vec![0x02 | 0x10, 0, 0, 0]; // animation + alpha flags
        vp8x.extend_from_slice(&u24(3));
        vp8x.extend_from_slice(&u24(3));
        let mut body = b"WEBP".to_vec();
        body.extend(riff_chunk(b"VP8X", &vp8x));
        body.extend(riff_chunk(b"ANIM", &[0, 0, 0, 0, 0, 0]));
        for color in [[255u8, 0, 0, 255], [0u8, 255, 0, 255]] {
            let mut anmf = Vec::new();
            anmf.extend_from_slice(&u24(0));
            anmf.extend_from_slice(&u24(0));
            anmf.extend_from_slice(&u24(3));
            anmf.extend_from_slice(&u24(3));
            anmf.extend_from_slice(&u24(100));
            anmf.push(0);
            anmf.extend(vp8l_chunk(color));
            body.extend(riff_chunk(b"ANMF", &anmf));
        }
        let mut file = b"RIFF".to_vec();
        file.extend_from_slice(&(body.len() as u32).to_le_bytes());
        file.extend(body);

        let decoded = decode_still_image(&file).unwrap();
        assert_eq!((decoded.width, decoded.height), (4, 4));
        assert_eq!(&decoded.rgba[0..4], &[255, 0, 0, 255]);
    }

    #[test]
    fn rejects_oversized_dimensions_from_header_before_decoding() {
        let mut png = encode_png(&RgbaImage::from_pixel(1, 1, Rgba([1, 2, 3, 255])));
        // IHDR data starts at byte 16 (8 signature + 4 length + 4 type).
        png[16..20].copy_from_slice(&20_000u32.to_be_bytes());
        png[20..24].copy_from_slice(&20_000u32.to_be_bytes());
        let crc = crc32(&png[12..29]);
        png[29..33].copy_from_slice(&crc.to_be_bytes());
        let err = decode_still_image(&png).unwrap_err();
        assert_eq!(err.code, ErrorCode::ImageInvalidOrTooLarge);
        assert!(err.detail.contains("8K"), "{}", err.detail);
    }

    #[test]
    fn rejects_inputs_over_50_mib_empty_corrupt_and_disallowed_formats() {
        let big = vec![0u8; MAX_INPUT_BYTES + 1];
        assert!(decode_still_image(&big).unwrap_err().detail.contains("50 MiB"));
        assert!(decode_still_image(&[]).is_err());
        let mut truncated = encode_png(&split_colors(8, 8));
        truncated.truncate(40);
        assert_eq!(
            decode_still_image(&truncated).unwrap_err().code,
            ErrorCode::ImageInvalidOrTooLarge
        );
        let gif = b"GIF89a\x01\x00\x01\x00\x00\x00\x00;".to_vec();
        assert!(decode_still_image(&gif).is_err());
    }

    #[test]
    fn decodes_plain_png_and_bmp() {
        let img = split_colors(6, 3);
        let decoded = decode_still_image(&encode_png(&img)).unwrap();
        assert_eq!(decoded.rgba, img.as_raw().clone());
        let mut bmp = Vec::new();
        image::codecs::bmp::BmpEncoder::new(&mut bmp)
            .write_image(img.as_raw(), 6, 3, image::ExtendedColorType::Rgba8)
            .unwrap();
        let decoded = decode_still_image(&bmp).unwrap();
        assert_eq!((decoded.width, decoded.height), (6, 3));
        assert_eq!(&decoded.rgba[0..4], &[255, 0, 0, 255]);
    }
}
