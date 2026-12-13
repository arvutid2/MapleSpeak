// Browser-only structural bounds. These contain complete UI cells, never the
// measured width of a particular player's name. Native sources stay unchanged.

fn dark_hud([b,g,r,_]: [u8;4]) -> bool {
    let hi=b.max(g).max(r); let lo=b.min(g).min(r);
    hi < 130 && hi-lo < 70
}

fn browser_hud_cells(c: &mut Calibration, frame: BgraView<'_>) -> Option<Rect> {
    if !anchor_matched(c,"status_lv") { return None; }
    let a=c.anchors["status_lv"].rect; let s=c.scale;
    let unit=|v:f32| (v*s).round().max(1.) as i32;
    let x=a.x.clamp(0,frame.width as i32-1) as u32;
    let y=(a.y+a.h as i32/2).clamp(0,frame.height as i32-1) as u32;
    if !dark_hud(frame.pixel(x,y)) { return None; }
    let mut top=y; let mut bottom=y+1;
    while top>0 && y-top < unit(40.) as u32 && dark_hud(frame.pixel(x,top-1)) {top-=1;}
    while bottom<frame.height && bottom-y < unit(40.) as u32 && dark_hud(frame.pixel(x,bottom)) {bottom+=1;}
    if bottom-top < unit(24.) as u32 || bottom-top > unit(48.) as u32 {return None;}
    // Orange level digit boxes separate LV from the two-line identity cell.
    let level_right=(a.x.max(0) as u32..(a.right()+unit(45.)).min(frame.width as i32) as u32)
        .filter(|&x|(top..bottom).filter(|&y|{
            let [b,g,r,_]=frame.pixel(x,y); r>160 && (70..=210).contains(&g) && b<110 && r.saturating_sub(g)>30
        }).count() >= (bottom-top) as usize/8).max()?+1;
    let after_level=level_right+unit(3.) as u32;
    // The level's black bevel is a separate subcell. Identity uses the blue-
    // gray fill shared by the job and name rows; stop before its text, rather
    // than including the white level-box corner as an extra name glyph.
    let left=(after_level..(after_level+unit(32.) as u32).min(frame.width)).find(|&x|{
        (top..bottom).filter(|&y|{
            let [b,g,r,_]=frame.pixel(x,y); dark_hud([b,g,r,255]) && b.saturating_sub(r)>=8
        }).count()*4 >= (bottom-top) as usize*3
    })?;
    // The full-height light divider before HP is independent of text length.
    let right=(left..(left+unit(260.) as u32).min(frame.width)).find(|&x|{
        (top..bottom).filter(|&y|!dark_hud(frame.pixel(x,y))).count()*4 >= (bottom-top) as usize*3
    })?;
    if right-left < unit(70.) as u32 {return None;}
    let split=top+(bottom-top)/2;
    let pad=unit(1.) as u32;
    let cell=Rect::new(left as i32,top as i32,right-left,bottom-top);
    let job=Rect::new(left as i32,(top+pad) as i32,right-left,split-top-pad);
    let name=Rect::new(left as i32,split as i32,right-left,bottom-split-pad);
    for (kind,rect) in [("job",job),("character_name",name)] {
        c.rois.insert(kind.into(),rect); c.capture.insert(kind.into(),rect);
    }
    Some(cell)
}

fn browser_expanded_title(c:&mut Calibration,frame:BgraView<'_>) -> Option<Rect> {
    if !anchor_matched(c,"minimap_caption"){return None;}
    let a=c.anchors["minimap_caption"].rect; let s=c.scale;
    // The icon gutter and title bar are structural native UI units. Only the
    // search seed uses them; width comes from the actual uniform header fill.
    let x=a.x+(42.*s).round() as i32;
    let y=a.y+(20.*s).round() as i32;
    let seed=Rect::new(x,y,frame.width.saturating_sub(x.max(0) as u32),(32.*s).round() as u32).clamp_to(frame.width,frame.height);
    if seed.w==0 || seed.h==0{return None;}
    let width=mapleocr_recog::preprocess::panel_right_edge(frame.crop(seed));
    if width<(30.*s).round() as u32 || width==seed.w{return None;}
    // Leave the border outside the keyed image. No scenery can join OCR when
    // the panel is narrow; long map titles retain the entire measured width.
    let roi=Rect::new(x,y,width,seed.h);
    c.rois.insert("map_name".into(),roi);c.capture.insert("map_name".into(),roi);
    Some(roi)
}
