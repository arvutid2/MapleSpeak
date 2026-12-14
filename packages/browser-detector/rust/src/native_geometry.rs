// Generated from native runtime.rs; see provenance.json. MIT.
use mapleocr_layout::{Calibration,AnchorTemplates,FixSource,MATCH_THRESHOLD};
use mapleocr_imgproc::{BgraView,Gray,Rect,ncc_search_stats};
#[derive(Clone,Copy,Debug,Default,PartialEq,Eq)]
enum MinimapLayout {
    Expanded,
    Compact,
    TextOnly,
    Hidden,
    #[default]
    Unknown,
}
impl MinimapLayout {
    fn as_str(self) -> &'static str {
        match self {
            Self::Expanded => "expanded",
            Self::Compact => "compact",
            Self::TextOnly => "text_only",
            Self::Hidden => "hidden",
            Self::Unknown => "unknown",
        }
    }

    fn visible(self) -> bool {
        matches!(self, Self::Expanded | Self::Compact | Self::TextOnly)
    }
}
fn anchor_matched(calib: &Calibration, name: &str) -> bool {
    calib
        .anchors
        .get(name)
        .is_some_and(|fix| fix.source == FixSource::Matched && fix.score.unwrap_or_default() >= MATCH_THRESHOLD)
}

fn detect_minimap_layout(calib: &Calibration, frame: BgraView<'_>) -> MinimapLayout {
    if anchor_matched(calib, "minimap_caption") {
        MinimapLayout::Expanded
    } else if (anchor_matched(calib, "minimap_world") || anchor_matched(calib, "minimap_world_gray"))
        && detect_compact_panel(calib, frame).is_some()
    {
        MinimapLayout::Compact
    } else if detect_text_only_header(frame).is_some() {
        MinimapLayout::TextOnly
    } else if anchor_matched(calib, "minimap_world") || anchor_matched(calib, "minimap_world_gray") {
        if let Some(panel) = detect_compact_panel(calib, frame) {
            if expanded_body_present(frame, panel) { MinimapLayout::Expanded } else { MinimapLayout::Compact }
        } else {
            MinimapLayout::Hidden
        }
    } else if calib.anchors.contains_key("minimap_caption") || calib.anchors.contains_key("minimap_world") {
        MinimapLayout::Hidden
    } else {
        MinimapLayout::Unknown
    }
}

fn layout_from_calibration(calib: &Calibration) -> MinimapLayout {
    if anchor_matched(calib, "minimap_caption") {
        MinimapLayout::Expanded
    } else if calib.minimap_panel.is_some_and(|panel| is_text_only_panel(panel, calib.scale)) {
        MinimapLayout::TextOnly
    } else if (anchor_matched(calib, "minimap_world") || anchor_matched(calib, "minimap_world_gray"))
        && calib.minimap_panel.is_some()
    {
        MinimapLayout::Compact
    } else if calib.anchors.contains_key("minimap_caption") || calib.anchors.contains_key("minimap_world") {
        MinimapLayout::Hidden
    } else {
        MinimapLayout::Unknown
    }
}

fn is_text_only_panel(panel: Rect, scale: f32) -> bool {
    panel.x == 0
        && panel.y == 0
        && panel.w >= (150.0 * scale).round() as u32
        && panel.h <= (34.0 * scale).round().max(20.0) as u32
}

fn panel_fill(px: [u8; 4]) -> bool {
    let max = px[0].max(px[1]).max(px[2]);
    let min = px[0].min(px[1]).min(px[2]);
    max - min <= 26 && max >= 130
}

fn detect_text_only_header(frame: BgraView<'_>) -> Option<Rect> {
    if frame.width < 160 || frame.height < 20 { return None; }
    let max_scan_w = frame.width.min(1200);
    let mut right = None;
    for y in 1..frame.height.min(12) {
        let mut run = 0u32;
        for x in 0..max_scan_w {
            if panel_fill(frame.pixel(x, y)) {
                run += 1;
            } else if run >= 120 {
                break;
            } else {
                run = 0;
            }
        }
        if run >= 120 {
            right = Some(run.min(max_scan_w));
            break;
        }
    }
    let right = right?;
    let mut height = 0u32;
    let mut misses = 0u32;
    let max_h = frame.height.min(80);
    for y in 0..max_h {
        let hits = (0..right).filter(|&x| panel_fill(frame.pixel(x, y))).count() as u32;
        // The title text itself creates holes in the light strip.  A row
        // majority is therefore more reliable than requiring 60% coverage;
        // keep a short miss budget so the first world-background row closes
        // the panel without mistaking isolated scenery for a header.
        if hits * 2 >= right {
            height = y + 1;
            misses = 0;
        } else if height > 0 {
            misses += 1;
            if misses >= 3 { break; }
        }
    }
    if !(16..=64).contains(&height) || right < 120 { return None; }

    // The title is dark ink on the light strip; controls are colored pixels at
    // the right. Requiring both keeps a black hidden minimap from matching.
    let panel = Rect::new(0, 0, right, height);
    let control_left = text_only_control_left(panel, frame)?;
    if control_left < right / 2 { return None; }
    let title_right = control_left.saturating_sub(3).max(1);
    let dark = (2..title_right)
        .flat_map(|x| (1..height.saturating_sub(2)).map(move |y| (x, y)))
        .filter(|&(x, y)| {
            let px = frame.pixel(x, y);
            let max = px[0].max(px[1]).max(px[2]);
            max < 110
        })
        .count();
    (dark >= 8).then(|| Rect::new(0, 0, right, height))
}

fn text_only_control_left(panel: Rect, frame: BgraView<'_>) -> Option<u32> {
    let start = panel.w.saturating_sub((panel.w as f32 * 0.35) as u32);
    // The minimize/expand controls have horizontal dark borders. A title
    // glyph never forms a long run on one row, so this detects gray themes as
    // well as the coloured WORLD button without using title text as geometry.
    let y0 = (panel.h / 3).max(1);
    let y1 = (panel.h * 5 / 6).max(y0 + 1).min(panel.h);
    let min_run = (panel.h / 3).max(8);
    for y in y0..y1 {
        let mut run = 0u32;
        for x in start..panel.w {
            let px = frame.pixel((panel.x + x as i32) as u32, (panel.y + y as i32) as u32);
            let max = px[0].max(px[1]).max(px[2]);
            if max < 120 {
                run += 1;
                // A real control border is wider than a single anti-aliased
                // glyph run (the long Guild Headquarters title has a six-
                // pixel dark run before the actual buttons).
                if run >= min_run { return Some(x + 1 - run); }
            } else {
                run = 0;
            }
        }
    }

    // Fallback for themes with antialiased button borders: use the coloured
    // WORLD block, requiring a contiguous run of columns.
    let threshold = (panel.h / 3).max(4);
    let mut run = 0u32;
    for x in start..panel.w {
        let coloured = (0..panel.h).filter(|&y| {
            let px = frame.pixel((panel.x + x as i32) as u32, (panel.y + y as i32) as u32);
            let max = px[0].max(px[1]).max(px[2]);
            let min = px[0].min(px[1]).min(px[2]);
            max.saturating_sub(min) >= 30
        }).count() as u32;
        if coloured >= threshold {
            run += 1;
            if run >= 3 { return Some(x + 1 - run); }
        } else {
            run = 0;
        }
    }
    None
}

fn text_only_roi(panel: Rect, frame: BgraView<'_>) -> Option<Rect> {
    let control_left = text_only_control_left(panel, frame).unwrap_or(panel.w.saturating_sub(42));
    let x = panel.x + 3;
    let y = panel.y + 1;
    let right = panel.x + control_left.saturating_sub(3) as i32;
    (right > x + 20 && panel.bottom() > y).then(|| {
        Rect::new(x, y, (right - x).min(panel.right() - x).max(1) as u32, panel.h.saturating_sub(4).max(1))
    })
}

fn configure_minimap_layout(calib: &mut Calibration, frame: BgraView<'_>) -> MinimapLayout {
    let layout = detect_minimap_layout(calib, frame);
    apply_compact_map_roi(calib, layout, frame);
    if layout == MinimapLayout::TextOnly
        && let Some(panel) = detect_text_only_header(frame)
        && let Some(roi) = text_only_roi(panel, frame)
    {
        calib.minimap_panel = Some(panel);
        calib.rois.insert("map_name".into(), roi);
        calib.capture.insert("map_name".into(), roi);
    }
    layout
}

fn gray_border(px: [u8; 4]) -> bool {
    let max = px[0].max(px[1]).max(px[2]);
    let min = px[0].min(px[1]).min(px[2]);
    max - min <= 8 && (110..=175).contains(&max)
}

fn gray_fill(px: [u8; 4]) -> bool {
    let max = px[0].max(px[1]).max(px[2]);
    let min = px[0].min(px[1]).min(px[2]);
    max - min <= 8 && max >= 180
}

fn expanded_body_present(frame: BgraView<'_>, panel: Rect) -> bool {
    let start = panel.bottom().min(frame.height as i32).max(0) as u32;
    let end = (start + 240).min(frame.height);
    if end <= start + 16 { return false; }
    let left = panel.x.max(0) as u32;
    let right = panel.right().saturating_sub(1).clamp(0, frame.width as i32) as u32;
    let height = end - start;
    let left_hits = (start..end).filter(|&y| gray_border(frame.pixel(left, y))).count() as u32;
    let right_hits = (start..end).filter(|&y| gray_border(frame.pixel(right, y))).count() as u32;
    left_hits >= height / 3 && right_hits >= height / 3
}

fn detect_compact_panel(calib: &Calibration, frame: BgraView<'_>) -> Option<Rect> {
    let world_name = if anchor_matched(calib, "minimap_world") { "minimap_world" } else { "minimap_world_gray" };
    let world = calib.anchors.get(world_name).map(|fix| fix.rect)?;
    let y0 = world.y.max(0) as u32;
    let y1 = world.bottom().min(frame.height as i32) as u32;
    let sample_h = y1.saturating_sub(y0).max(1);
    let border_threshold = ((sample_h as f32) * 0.72).ceil() as u32;
    let column_score = |x: u32| -> u32 {
        (y0..y1).filter(|&y| gray_border(frame.pixel(x, y))).count() as u32
    };
    let is_border = |x: u32| column_score(x) >= border_threshold;
    let left_seed = (0..world.x.max(0) as u32)
        .rev()
        .find(|&x| is_border(x) && x + 1 < frame.width && gray_fill(frame.pixel(x + 1, y0 + sample_h / 2)))?;
    let mut left = left_seed;
    while left > 0 && is_border(left - 1) { left -= 1; }
    let right_seed = (world.right().max(0) as u32..frame.width)
        .find(|&x| is_border(x) && x > 0 && gray_fill(frame.pixel(x - 1, y0 + sample_h / 2)))?;
    let mut right = right_seed;
    while right + 1 < frame.width && is_border(right + 1) { right += 1; }
    if right <= left + 20 { return None; }

    let x0 = left;
    let x1 = right + 1;
    let row_score = |y: u32| -> u32 {
        (x0..x1).step_by(4).filter(|&x| gray_border(frame.pixel(x, y))).count() as u32
    };
    let row_threshold = ((x1 - x0) as f32 / 4.0 * 0.72).ceil() as u32;
    let top_seed = (0..=y0).rev().find(|&y| row_score(y) >= row_threshold)?;
    let mut top = top_seed;
    while top > 0 && row_score(top - 1) >= row_threshold { top -= 1; }
    let bottom_seed = (y1..frame.height).find(|&y| row_score(y) >= row_threshold)?;
    let mut bottom = bottom_seed;
    while bottom + 1 < frame.height && row_score(bottom + 1) >= row_threshold { bottom += 1; }
    (bottom > top + 20).then(|| Rect::new(left as i32, top as i32, x1 - x0, bottom - top + 1))
}

fn compact_geometry_valid(calib: &Calibration) -> bool {
    let Some(panel) = calib.minimap_panel else { return false };
    let Some(roi) = calib.rois.get("map_name") else { return false };
    roi.x >= panel.x && roi.y >= panel.y && roi.right() <= panel.right() && roi.bottom() <= panel.bottom()
        && roi.x >= 0 && roi.y >= 0 && roi.right() <= calib.client_size.0 as i32 && roi.bottom() <= calib.client_size.1 as i32
}

fn verify_cached_minimap_anchor(calib: &Calibration, layout: MinimapLayout, frame: BgraView<'_>, templates: &AnchorTemplates) -> bool {
    let names: &[&str] = match layout {
        MinimapLayout::Expanded => &["minimap_caption"],
        MinimapLayout::Compact => &["minimap_world", "minimap_world_gray"],
        MinimapLayout::TextOnly => {
            return calib.minimap_panel.is_some_and(|panel| {
                detect_text_only_header(frame).is_some_and(|candidate| candidate == panel)
            });
        }
        MinimapLayout::Hidden | MinimapLayout::Unknown => return false,
    };
    let anchor_name = names.iter().find(|name| anchor_matched(calib, name)).copied();
    let Some(anchor_name) = anchor_name else { return false };
    let Some(anchor) = calib.anchors.get(anchor_name).map(|fix| fix.rect) else { return false };
    let Some(original) = templates.images.get(anchor_name) else { return false };
    let k = calib.scale / templates.scale;
    let template = if (k - 1.0).abs() < 1e-3 {
        original.clone()
    } else {
        original.resize((original.width as f32 * k).round() as u32, (original.height as f32 * k).round() as u32)
    };
    let area = Rect::new(anchor.x - 32, anchor.y - 32, anchor.w + 64, anchor.h + 64).clamp_to(frame.width, frame.height);
    let crop = frame.crop(area);
    let gray = Gray::from_bgra(crop);
    let Some(hit) = ncc_search_stats(&gray, &template, Rect::new(0, 0, gray.width, gray.height)).0 else { return false };
    hit.score >= MATCH_THRESHOLD && (hit.x - (anchor.x - area.x)).abs() <= 8 && (hit.y - (anchor.y - area.y)).abs() <= 8
}

fn minimap_anchor_rect(calib: &Calibration, layout: MinimapLayout) -> Option<Rect> {
    let name = match layout {
        MinimapLayout::Expanded => "minimap_caption",
        MinimapLayout::Compact => {
            if anchor_matched(calib, "minimap_world") { "minimap_world" } else { "minimap_world_gray" }
        }
        MinimapLayout::TextOnly => return calib.minimap_panel,
        MinimapLayout::Hidden | MinimapLayout::Unknown => return None,
    };
    calib.anchors.get(name).map(|fix| fix.rect)
}

fn apply_compact_map_roi(calib: &mut Calibration, layout: MinimapLayout, frame: BgraView<'_>) {
    if layout != MinimapLayout::Compact || !calib.rois.contains_key("map_name") {
        return;
    }
    let world_name = if anchor_matched(calib, "minimap_world") { "minimap_world" } else { "minimap_world_gray" };
    let Some(world) = calib.anchors.get(world_name).map(|fix| fix.rect) else { return };
    let Some(panel) = detect_compact_panel(calib, frame) else { return };
    let pad_x = (8.0 * calib.scale).round() as i32;
    let pad_y = (2.0 * calib.scale).round() as i32;
    let right_gap = (4.0 * calib.scale).round() as i32;
    let x = (panel.x + pad_x).clamp(panel.x, panel.right().saturating_sub(1));
    let y = (panel.y + pad_y).clamp(panel.y, panel.bottom().saturating_sub(1));
    let right = (world.x - right_gap).min(panel.right()).max(x + 1);
    let roi = Rect::new(
        x,
        y,
        (right - x) as u32,
        (panel.bottom() - pad_y - y).max(1) as u32,
    );
    calib.minimap_panel = Some(panel);
    calib.rois.insert("map_name".into(), roi);
    calib.capture.insert("map_name".into(), roi);
}