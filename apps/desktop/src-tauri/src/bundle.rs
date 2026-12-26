use crate::errors::{AppError, ErrorCode};
use crate::handoff::{PreparedImage, MAX_HANDOFF_IMAGES};
use crate::providers::encode_png;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use ts_rs::TS;

pub const MAX_BUNDLE_IMAGES: usize = MAX_HANDOFF_IMAGES;
pub const MAX_BUNDLE_BYTES: u64 = 64 * 1024 * 1024;
pub const BUNDLE_TTL: Duration = Duration::from_secs(30 * 60);
const THUMBNAIL_WIDTH: u32 = 192;
const THUMBNAIL_HEIGHT: u32 = 120;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct BundleItemSummary {
    pub item_id: String,
    pub capture_id: String,
    pub width_px: u32,
    pub height_px: u32,
    pub shape_count: u32,
    #[ts(type = "number")]
    pub png_size: u64,
    pub geometry_json: String,
    pub thumbnail_data_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../../src/types/generated/")]
pub struct BundleSnapshot {
    pub bundle_id: String,
    pub items: Vec<BundleItemSummary>,
    #[ts(type = "number")]
    pub total_bytes: u64,
    #[ts(type = "number")]
    pub expires_in_seconds: u64,
}

pub struct BundleItem {
    summary: BundleItemSummary,
    image: PreparedImage,
}

fn thumbnail_data_url(png: &[u8]) -> Option<String> {
    let full = image::load_from_memory_with_format(png, image::ImageFormat::Png).ok()?;
    let small = if full.width() > THUMBNAIL_WIDTH || full.height() > THUMBNAIL_HEIGHT {
        full.thumbnail(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)
    } else {
        full
    }
    .to_rgb8();
    let bytes = encode_png(small.as_raw(), small.width(), small.height(), image::ExtendedColorType::Rgb8).ok()?;
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

impl BundleItem {
    pub fn new(capture_id: &str, geometry_json: String, image: PreparedImage) -> Self {
        let dimension = |at: usize| image.png.get(at..at + 4).map_or(0, |b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]));
        let shape_count = image.geometry()["shapes"].as_array().map_or(0, |shapes| shapes.len() as u32);
        Self {
            summary: BundleItemSummary {
                item_id: new_id("bni"),
                capture_id: capture_id.to_string(),
                width_px: dimension(16),
                height_px: dimension(20),
                shape_count,
                png_size: image.png.len() as u64,
                geometry_json,
                thumbnail_data_url: thumbnail_data_url(&image.png),
            },
            image,
        }
    }
}

#[derive(Default)]
pub struct BundleStore {
    id: Option<String>,
    items: Vec<BundleItem>,
    last_added: Option<Instant>,
}

fn new_id(prefix: &str) -> String {
    format!("{prefix}_{}", uuid::Uuid::new_v4().simple())
}

fn unavailable(detail: &str) -> AppError {
    AppError::new(ErrorCode::BundleUnavailable, detail)
}

impl BundleStore {
    fn expire(&mut self, now: Instant) {
        if self.last_added.is_some_and(|added| now.saturating_duration_since(added) > BUNDLE_TTL) {
            self.clear();
        }
    }

    fn total_bytes(&self) -> u64 {
        self.items.iter().map(|item| item.summary.png_size).sum()
    }

    fn view(&self, now: Instant) -> Option<BundleSnapshot> {
        let (id, added) = (self.id.as_ref()?, self.last_added?);
        Some(BundleSnapshot {
            bundle_id: id.clone(),
            items: self.items.iter().map(|item| item.summary.clone()).collect(),
            total_bytes: self.total_bytes(),
            expires_in_seconds: BUNDLE_TTL.saturating_sub(now.saturating_duration_since(added)).as_secs(),
        })
    }

    fn position(&self, item_id: &str) -> Result<usize, AppError> {
        self.items
            .iter()
            .position(|item| item.summary.item_id == item_id)
            .ok_or_else(|| unavailable("unknown bundle item"))
    }

    pub fn clear(&mut self) {
        self.id = None;
        self.items.clear();
        self.last_added = None;
    }

    pub fn snapshot(&mut self, now: Instant) -> Option<BundleSnapshot> {
        self.expire(now);
        self.view(now)
    }

    pub fn add(&mut self, item: BundleItem, now: Instant) -> Result<BundleSnapshot, AppError> {
        self.expire(now);
        let existing = self.items.iter().position(|i| i.summary.capture_id == item.summary.capture_id);
        if existing.is_none() && self.items.len() >= MAX_BUNDLE_IMAGES {
            return Err(AppError::new(
                ErrorCode::BundleLimitExceeded,
                format!("the bundle already holds {MAX_BUNDLE_IMAGES} images"),
            ));
        }
        let kept = self.total_bytes() - existing.map_or(0, |at| self.items[at].summary.png_size);
        if kept + item.summary.png_size > MAX_BUNDLE_BYTES {
            return Err(AppError::new(ErrorCode::BundleLimitExceeded, "the bundle would exceed 64 MiB in total"));
        }
        match existing {
            Some(at) => self.items[at] = item,
            None => self.items.push(item),
        }
        self.id.get_or_insert_with(|| new_id("bnd"));
        self.last_added = Some(now);
        self.view(now).ok_or_else(|| AppError::internal("bundle state lost"))
    }

    pub fn move_item(&mut self, item_id: &str, to_index: usize, now: Instant) -> Result<Option<BundleSnapshot>, AppError> {
        self.expire(now);
        let from = self.position(item_id)?;
        let item = self.items.remove(from);
        self.items.insert(to_index.min(self.items.len()), item);
        Ok(self.view(now))
    }

    pub fn remove_item(&mut self, item_id: &str, now: Instant) -> Result<Option<BundleSnapshot>, AppError> {
        self.expire(now);
        let at = self.position(item_id)?;
        self.items.remove(at);
        if self.items.is_empty() {
            self.clear();
        }
        Ok(self.view(now))
    }

    pub fn copy_items(&mut self, bundle_id: &str, item_ids: &[String], now: Instant) -> Result<Vec<PreparedImage>, AppError> {
        self.expire(now);
        let same_order = self.items.len() == item_ids.len()
            && self.items.iter().zip(item_ids).all(|(item, id)| &item.summary.item_id == id);
        if self.id.as_deref() != Some(bundle_id) || !same_order || self.items.is_empty() {
            return Err(unavailable("the bundle is empty, expired or changed"));
        }
        Ok(self.items.iter().map(|item| item.image.clone()).collect())
    }

    pub fn finish_copy(&mut self, bundle_id: &str, item_ids: &[String]) {
        if self.id.as_deref() != Some(bundle_id) {
            return;
        }
        self.items.retain(|item| !item_ids.contains(&item.summary.item_id));
        if self.items.is_empty() {
            self.clear();
        } else {
            self.id = Some(new_id("bnd"));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::handoff::prepare_image;
    use image::{ImageEncoder, RgbaImage};

    fn png(w: u32, h: u32, rgba: [u8; 4]) -> Vec<u8> {
        let img = RgbaImage::from_fn(w, h, |_, _| image::Rgba(rgba));
        let mut out = Vec::new();
        image::codecs::png::PngEncoder::new(&mut out)
            .write_image(img.as_raw(), w, h, image::ExtendedColorType::Rgba8)
            .unwrap();
        out
    }

    fn geometry(shapes: usize) -> String {
        let shapes: Vec<_> = (1..=shapes)
            .map(|n| serde_json::json!({ "id": format!("s{n}"), "n": n, "kind": "rect", "semantic": "target", "bbox": [10.0, 20.0, 30.0, 40.0] }))
            .collect();
        serde_json::json!({
            "schema": "draw2prompt/geometry", "schema_version": 2, "capture_id": "cap",
            "frame": { "source": "screen", "width_px": 100, "height_px": 80, "crop_px": [20, 10, 40, 20], "export_px": [20, 10], "scale_factor": 2 },
            "shapes": shapes,
            "redactions": [{ "id": "r1", "bbox": [0.0, 0.0, 50.0, 50.0] }],
            "global_memo": ""
        })
        .to_string()
    }

    fn item(capture_id: &str, shapes: usize) -> BundleItem {
        let g = geometry(shapes);
        BundleItem::new(capture_id, g.clone(), prepare_image(&png(20, 10, [40, 90, 200, 255]), &g).unwrap())
    }

    fn sized(capture_id: &str, bytes: u64) -> BundleItem {
        let mut item = item(capture_id, 1);
        item.summary.png_size = bytes;
        item
    }

    fn ids(snapshot: &BundleSnapshot) -> Vec<String> {
        snapshot.items.iter().map(|i| i.capture_id.clone()).collect()
    }

    #[test]
    fn holds_at_most_eight_images_and_keeps_the_bundle_when_refusing() {
        let mut store = BundleStore::default();
        let t0 = Instant::now();
        for n in 1..=MAX_BUNDLE_IMAGES {
            assert_eq!(store.add(item(&format!("cap_{n}"), n), t0).unwrap().items.len(), n);
        }
        let before = store.snapshot(t0).unwrap();
        assert_eq!(before.items[2].shape_count, 3);
        assert_eq!((before.items[0].width_px, before.items[0].height_px), (20, 10));
        let err = store.add(item("cap_9", 1), t0).unwrap_err();
        assert_eq!(err.code, ErrorCode::BundleLimitExceeded);
        assert!(err.detail.contains('8'), "{}", err.detail);
        assert_eq!(store.snapshot(t0).unwrap(), before);
        let replaced = store.add(item("cap_3", 5), t0).unwrap();
        assert_eq!(replaced.items.len(), 8);
        assert_eq!(replaced.items[2].shape_count, 5);
        assert_eq!(ids(&replaced), ids(&before));
    }

    #[test]
    fn thumbnails_are_small_and_come_from_the_redacted_image() {
        let g = serde_json::json!({
            "frame": { "source": "screen", "width_px": 800, "height_px": 400, "crop_px": [0, 0, 800, 400] },
            "shapes": [], "redactions": [{ "id": "r1", "bbox": [0.0, 0.0, 50.0, 100.0] }], "global_memo": ""
        })
        .to_string();
        let mut store = BundleStore::default();
        let large = BundleItem::new("cap_1", g.clone(), prepare_image(&png(800, 400, [40, 90, 200, 255]), &g).unwrap());
        let snap = store.add(large, Instant::now()).unwrap();
        let url = snap.items[0].thumbnail_data_url.as_ref().unwrap();
        let bytes = base64::engine::general_purpose::STANDARD.decode(url.strip_prefix("data:image/png;base64,").unwrap()).unwrap();
        let small = image::load_from_memory(&bytes).unwrap().to_rgb8();
        assert_eq!((small.width(), small.height()), (192, 96));
        assert_eq!(small.get_pixel(20, 48).0, [0, 0, 0]);
        assert_eq!(small.get_pixel(170, 48).0, [40, 90, 200]);
    }

    #[test]
    fn total_size_may_reach_but_never_exceed_64_mib() {
        let mut store = BundleStore::default();
        let t0 = Instant::now();
        store.add(sized("cap_a", MAX_BUNDLE_BYTES - 100), t0).unwrap();
        let err = store.add(sized("cap_b", 101), t0).unwrap_err();
        assert_eq!(err.code, ErrorCode::BundleLimitExceeded);
        assert!(err.detail.contains("64 MiB"));
        assert_eq!(store.snapshot(t0).unwrap().items.len(), 1);
        assert_eq!(store.add(sized("cap_b", 100), t0).unwrap().total_bytes, MAX_BUNDLE_BYTES);
        assert_eq!(store.add(sized("cap_a", MAX_BUNDLE_BYTES - 99), t0).unwrap_err().code, ErrorCode::BundleLimitExceeded);
        assert_eq!(store.add(sized("cap_a", MAX_BUNDLE_BYTES - 101), t0).unwrap().total_bytes, MAX_BUNDLE_BYTES - 1);
    }

    #[test]
    fn expires_thirty_minutes_after_the_last_addition_only() {
        let mut store = BundleStore::default();
        let t0 = Instant::now();
        let first = store.add(item("cap_1", 1), t0).unwrap();
        assert_eq!(first.expires_in_seconds, 30 * 60);
        let t1 = t0 + Duration::from_secs(20 * 60);
        store.add(item("cap_2", 1), t1).unwrap();
        let item_id = store.snapshot(t1).unwrap().items[0].item_id.clone();
        store.move_item(&item_id, 1, t1 + Duration::from_secs(25 * 60)).unwrap();
        let edge = store.snapshot(t1 + BUNDLE_TTL).unwrap();
        assert_eq!((edge.items.len(), edge.expires_in_seconds, edge.bundle_id.as_str()), (2, 0, first.bundle_id.as_str()));
        assert!(store.snapshot(t1 + BUNDLE_TTL + Duration::from_millis(1)).is_none());
        let fresh = store.add(item("cap_3", 1), t1 + BUNDLE_TTL + Duration::from_secs(1)).unwrap();
        assert_eq!(ids(&fresh), ["cap_3"]);
        assert_ne!(fresh.bundle_id, first.bundle_id);
    }

    #[test]
    fn reorders_removes_and_refuses_copies_of_a_changed_bundle() {
        let mut store = BundleStore::default();
        let t0 = Instant::now();
        for n in 1..=3 {
            store.add(item(&format!("cap_{n}"), 1), t0).unwrap();
        }
        let snap = store.snapshot(t0).unwrap();
        let item_ids: Vec<String> = snap.items.iter().map(|i| i.item_id.clone()).collect();
        let moved = store.move_item(&item_ids[2], 0, t0).unwrap().unwrap();
        assert_eq!(ids(&moved), ["cap_3", "cap_1", "cap_2"]);
        let moved = store.move_item(&item_ids[2], 99, t0).unwrap().unwrap();
        assert_eq!(ids(&moved), ["cap_1", "cap_2", "cap_3"]);
        assert_eq!(store.move_item("bni_missing", 0, t0).unwrap_err().code, ErrorCode::BundleUnavailable);
        assert_eq!(store.copy_items(&snap.bundle_id, &[item_ids[1].clone(), item_ids[0].clone(), item_ids[2].clone()], t0).err().unwrap().code, ErrorCode::BundleUnavailable);
        assert!(store.copy_items("bnd_other", &item_ids, t0).is_err());
        assert_eq!(store.copy_items(&snap.bundle_id, &item_ids, t0).unwrap().len(), 3);

        let removed = store.remove_item(&item_ids[1], t0).unwrap().unwrap();
        assert_eq!(ids(&removed), ["cap_1", "cap_3"]);
        assert!(store.copy_items(&snap.bundle_id, &item_ids, t0).is_err());
        store.remove_item(&item_ids[0], t0).unwrap();
        assert!(store.remove_item(&item_ids[2], t0).unwrap().is_none());
        assert!(store.snapshot(t0).is_none());
        assert!(store.copy_items(&snap.bundle_id, &[], t0).is_err());
    }

    #[test]
    fn finishing_a_copy_keeps_later_additions_under_a_new_id() {
        let mut store = BundleStore::default();
        let t0 = Instant::now();
        let snap = store.add(item("cap_1", 1), t0).unwrap();
        let copied = vec![snap.items[0].item_id.clone()];
        store.copy_items(&snap.bundle_id, &copied, t0).unwrap();
        store.add(item("cap_2", 1), t0).unwrap();
        store.finish_copy(&snap.bundle_id, &copied);
        let rest = store.snapshot(t0).unwrap();
        assert_eq!(ids(&rest), ["cap_2"]);
        assert_ne!(rest.bundle_id, snap.bundle_id);
        store.finish_copy(&snap.bundle_id, &[rest.items[0].item_id.clone()]);
        assert_eq!(store.snapshot(t0).unwrap(), rest);
        store.finish_copy(&rest.bundle_id, &[rest.items[0].item_id.clone()]);
        assert!(store.snapshot(t0).is_none());
    }
}
