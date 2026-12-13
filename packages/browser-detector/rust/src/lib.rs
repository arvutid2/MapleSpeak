//! Browser adapter over the checkpointed mpl-ocr modules. No Windows capture/OCR.
#![allow(dead_code)]
include!("native_geometry.rs");
include!("browser_geometry.rs");
use std::{collections::BTreeMap,sync::Mutex};
use mapleocr_imgproc::{BgraImage,best_phase,to_native_phase,hash_pixels};
use mapleocr_layout::{Layout,calibrate_selected,AnchorFix,AnchorSearch};
use mapleocr_recog::{Atlas,glyph::{Bitmap,Glyph},preprocess::{self,Key,Crop}};
use serde::Deserialize;
use serde_json::{json,Value};

// Browser window capture includes the OS caption; WGC's native backend already
// strips it. Reuse the native title-strip geometry at candidate source origins
// instead of treating a guessed title-bar height as client coordinates.
fn browser_title_strip(frame: BgraView<'_>) -> Option<Rect> {
 if let Some(panel)=detect_text_only_header(frame){return Some(panel);}
 for y in 1..frame.height.min(96){
  for x in 0..=2u32.min(frame.width.saturating_sub(160)){
   let view=frame.crop(Rect::new(x as i32,y as i32,frame.width-x,frame.height-y));
   if let Some(mut panel)=detect_text_only_header(view){panel.x+=x as i32;panel.y+=y as i32;return Some(panel);}
  }
 }
 None
}
fn browser_strip_tracked(c:&Calibration,frame:BgraView<'_>)->bool{
 let Some(panel)=c.minimap_panel else{return false};
 let origin=Rect::new(panel.x,panel.y,frame.width.saturating_sub(panel.x.max(0)as u32),frame.height.saturating_sub(panel.y.max(0)as u32));
 detect_text_only_header(frame.crop(origin)).is_some_and(|mut found|{found.x+=panel.x;found.y+=panel.y;found==panel})
}
fn verify_browser_strip_anchors(c:&mut Calibration,frame:BgraView<'_>,templates:&AnchorTemplates,panel:Rect){
 let gray=Gray::from_bgra(frame.crop(panel));
 for name in ["minimap_world","minimap_world_gray"]{
  let Some(template)=templates.scaled(name,c.scale)else{continue};
  // The NCC search area describes candidate TOP-LEFT positions. Cropping the
  // actual panel first guarantees the complete template stays inside it; the
  // coarse search/refinement must not wander into scenery below the header.
  let(hit,candidates)=mapleocr_imgproc::ncc_search_exact_stats(&gray,&template,Rect::new(0,0,gray.width,gray.height));
  c.anchor_search.insert(name.into(),AnchorSearch{candidates,score:hit.map(|m|m.score),rejection:if hit.is_some_and(|m|m.score>=MATCH_THRESHOLD){None}else{Some("WORLD template not verified inside the detected title strip".into())}});
  if let Some(hit)=hit.filter(|m|m.score>=MATCH_THRESHOLD){c.anchors.insert(name.into(),AnchorFix{rect:Rect::new(panel.x+hit.x,panel.y+hit.y,template.width,template.height),source:FixSource::Matched,score:Some(hit.score)});}
 }
}

#[derive(Deserialize)]struct ImageSpec{width:u32,height:u32,data:Vec<f32>}
#[derive(Deserialize)]struct ProfileSpec{scale:f32,images:BTreeMap<String,ImageSpec>}
#[derive(Deserialize)]struct GlyphSpec{ch:char,ch2:Option<char>,drop:i32,w:u32,h:u32,bits:Vec<bool>}
#[derive(Deserialize)]struct FontSpec{name:String,space:u32,accept:f32,glyphs:Vec<GlyphSpec>}
#[derive(Deserialize)]struct Assets{layout:String,profiles:Vec<ProfileSpec>,fonts:Vec<FontSpec>}
struct Detector{layout:Layout,profiles:Vec<AnchorTemplates>,fonts:Vec<Atlas>,calib:Option<Calibration>,mode:MinimapLayout,profile:usize,cache:BTreeMap<String,(u64,Value)>,frames:u64}
impl Detector{
 fn new(bytes:&[u8])->Result<Self,String>{
  let a:Assets=serde_json::from_slice(bytes).map_err(|e|e.to_string())?;
  let mut layout=Layout::from_yaml(&a.layout).map_err(|e|e.to_string())?;
  layout.rois.retain(|name,_|["map_name","character_name","job"].contains(&name.as_str()));
  layout.anchors.retain(|name,_|["minimap_caption","minimap_world","minimap_world_gray","status_lv"].contains(&name.as_str()));
  let profiles=a.profiles.into_iter().map(|p|AnchorTemplates{scale:p.scale,images:p.images.into_iter().map(|(name,g)|(name,Gray{width:g.width,height:g.height,data:g.data})).collect()}).collect();
  let fonts=a.fonts.into_iter().map(|f|{let mut atlas=Atlas::new(&f.name,f.space);atlas.accept=f.accept;atlas.glyphs=f.glyphs.into_iter().map(|g|Glyph::new(g.ch,g.ch2,Bitmap{w:g.w,h:g.h,bits:g.bits},g.drop)).collect();atlas}).collect();
  Ok(Self{layout,profiles,fonts,calib:None,mode:MinimapLayout::Unknown,profile:0,cache:BTreeMap::new(),frames:0})
 }
 fn run(&mut self,img:BgraView<'_>,force:bool)->Value{
  self.frames+=1;
  let mut tracked=false;
  if !force {if let Some(c)=&self.calib{if c.client_size==(img.width,img.height){tracked=if self.mode==MinimapLayout::TextOnly{browser_strip_tracked(c,img)}else{verify_cached_minimap_anchor(c,self.mode,img,&self.profiles[self.profile])};}}}
  if !tracked{
   let guess=img.height as f32/768.0;
   self.profile=self.profiles.iter().enumerate().min_by(|(_,a),(_,b)|(a.scale-guess).abs().total_cmp(&(b.scale-guess).abs())).map(|(i,_)|i).unwrap_or(0);
   let mut layout=self.layout.clone();
   // A selected capture may include window chrome. UI scale follows verified
   // template raster profiles, rather than blindly shrinking a 1440p template.
   layout.canvas_height=img.height as f32/self.profiles[self.profile].scale;
   // Reuse the native small-area verification before recovery. The layout's
   // default is only a candidate, accepted at the original 0.750 NCC threshold.
   let mut nearby=layout.clone();
   for(name,a)in nearby.anchors.iter_mut(){if name.starts_with("minimap_"){a.search=Some([a.rect[0]-32.,a.rect[1]-32.,a.rect[2]+64.,a.rect[3]+64.]);}}
   let mut c=calibrate_selected(&nearby,img,Some(&self.profiles[self.profile]),Some(&["minimap_caption","status_lv"]));
   let strip=if !anchor_matched(&c,"minimap_caption"){browser_title_strip(img)}else{None};
   if !anchor_matched(&c,"minimap_caption"){
    if let Some(panel)=strip{
     // Existing native panel geometry bounds recovery; changing title width
     // must not force a full-client WORLD scan at every compact map change.
     let mut header=layout.clone();let s=self.profiles[self.profile].scale;
     for(name,a)in header.anchors.iter_mut(){if name.starts_with("minimap_world"){a.search=Some([panel.x as f32/s,panel.y as f32/s,panel.w as f32/s,panel.h as f32/s]);}}
     if panel.x==0&&panel.y==0{
      // Preserve the already tested full-client path and its layout choice.
      c=calibrate_selected(&header,img,Some(&self.profiles[self.profile]),Some(&["minimap_world","minimap_world_gray","status_lv"]));
     }else{
      c=calibrate_selected(&header,img,Some(&self.profiles[self.profile]),Some(&["status_lv"]));
      verify_browser_strip_anchors(&mut c,img,&self.profiles[self.profile],panel);
     }
    }else{c=calibrate_selected(&layout,img,Some(&self.profiles[self.profile]),None);}
   }
   self.mode=configure_minimap_layout(&mut c,img);
   // Off-origin strips require the original WORLD anchor threshold as well as
   // native panel geometry. A matching word elsewhere in scenery cannot pass.
   if !self.mode.visible(){if let Some(panel)=strip{if anchor_matched(&c,"minimap_world")||anchor_matched(&c,"minimap_world_gray"){if let Some(roi)=text_only_roi(panel,img){self.mode=MinimapLayout::TextOnly;c.minimap_panel=Some(panel);c.rois.insert("map_name".into(),roi);c.capture.insert("map_name".into(),roi);}}}}
   if self.mode==MinimapLayout::Compact{if let Some(panel)=c.minimap_panel{if let Some(rect)=text_only_roi(panel,img){c.rois.insert("map_name".into(),rect);c.capture.insert("map_name".into(),rect);}}}
   self.calib=Some(c);
  }
  let c=self.calib.as_mut().unwrap();let layout=self.mode;
  let hud_cell=browser_hud_cells(c,img);
  let title_bounded=layout!=MinimapLayout::Expanded || browser_expanded_title(c,img).is_some();
  let visible=layout.visible()&&title_bounded;let hud=hud_cell.is_some();
  let mut readings=BTreeMap::new();
  for kind in ["map_name","character_name","job"]{
   let valid=if kind=="map_name"{visible}else{hud};
   if !valid{readings.insert(kind,json!({"text":"","confidence":0.,"hash":"","settleFrames":2,"cached":false}));continue;}
   let rect=c.rois[kind];let raw=img.crop(rect);
   let compact=kind=="map_name"&&layout!=MinimapLayout::Expanded;
   let key=if compact{Key::Dark}else{Key::White};
   let crop=Crop::None;
   let bounds=preprocess::crop_rect(raw,crop);let pixels=raw.crop(bounds);
   let hash=hash_pixels(&pixels.to_owned().data);
   if let Some((old,value))=self.cache.get(kind){if *old==hash{let mut value=value.clone();value["cached"]=json!(true);readings.insert(kind,value);continue;}}
   let ink=Gray::from_bgra_with(pixels,|px|Key::ink(px,key)as f32);
   let origin=(rect.x+bounds.x,rect.y+bounds.y);let phase=best_phase(&ink,origin,c.scale);
   let native=to_native_phase(&ink,origin,c.scale,phase);
   let bitmap=Bitmap::binarize(&native);
   let font=if kind=="map_name"&&!compact{1}else{0};
   let result=self.fonts[font].read_bitmap(bitmap);
   // Normalize OCR text height across source resolutions. The former fixed
   // 3x enlargement made 1440p letters almost six native pixels wide and
   // turned K into H in the independently captured Kerning City header.
   let upscale=if kind=="map_name"&&!compact {3.0/c.scale}else{3.0};
   let prepared=preprocess::prepare(pixels,key,Crop::None,8,upscale);
   let mut rgba=prepared.data;for p in rgba.chunks_exact_mut(4){p.swap(0,2);}
   let mut value=json!({"text":result.lines.join("\n"),"confidence":result.confidence.unwrap_or(0.),"hash":hash.to_string(),"settleFrames":self.layout.rois[kind].settle_frames,"cached":false,"roi":rect,"crop":bounds,"prepared":{"width":prepared.width,"height":prepared.height,"rgba":rgba}});
   if kind=="map_name"&&!compact&&c.scale>1.1 {
    let alt=preprocess::prepare(pixels,key,Crop::None,8,3.0);
    let mut rgba=alt.data;for p in rgba.chunks_exact_mut(4){p.swap(0,2);}
    value["alternate"]=json!({"width":alt.width,"height":alt.height,"rgba":rgba});
   }
   if kind=="character_name" {
    // Ink touching the captured cell boundary is truncated evidence, even if
    // the OCR can form a syntactically valid shorter player name from it.
    let touches=(0..ink.width).any(|x|ink.at(x,0)>128. || ink.at(x,ink.height-1)>128.)
        || (0..ink.height).any(|y|ink.at(0,y)>128. || ink.at(ink.width-1,y)>128.);
    value["complete"]=json!(!touches);
   }
   if kind=="character_name" || kind=="map_name" {
    // Same native-grid reconstruction already used by the glyph matcher,
    // exposed to the fallback rather than recognizing oversized HUD letters.
    let map_grid=if kind=="map_name" {Some(ink.resize((ink.width as f32/c.scale).round().max(1.) as u32,(ink.height as f32/c.scale).round().max(1.) as u32))}else{None};
    let grid=map_grid.as_ref().unwrap_or(&native);
    let mut normalized=BgraImage::new(grid.width,grid.height);
    for (i,&v) in grid.data.iter().enumerate(){
     normalized.data[i*4..i*4+3].fill(255-v.round().clamp(0.,255.) as u8);normalized.data[i*4+3]=255;
    }
    let alt=preprocess::prepare(normalized.view(),Key::Raw,Crop::None,8,1.0);
    // Raw adds padding; the browser adapter segments the line and normalizes
    // its font height for the independent single-line OCR fallback.
    value["nativeGrid"]=json!({"width":alt.width,"height":alt.height,"rgba":alt.data});
   }
   let mut cached=value.clone();for key in ["prepared","alternate","nativeGrid"]{cached.as_object_mut().unwrap().remove(key);}
   self.cache.insert(kind.to_owned(),(hash,cached));readings.insert(kind,value);
  }
  json!({"layout":layout.as_str(),"localized":visible,"hudVerified":hud,"hudCell":hud_cell,"scale":c.scale,"tracked":tracked,"anchor":minimap_anchor_rect(c,layout),"calibration":c,"readings":readings,"frameId":self.frames})
 }
}
static DETECTOR:Mutex<Option<Detector>>=Mutex::new(None);
static OUTPUT:Mutex<Vec<u8>>=Mutex::new(Vec::new());
#[unsafe(no_mangle)]pub extern "C" fn alloc(len:usize)->*mut u8{let mut bytes=vec![0u8;len].into_boxed_slice();let p=bytes.as_mut_ptr();std::mem::forget(bytes);p}
#[unsafe(no_mangle)]pub unsafe extern "C" fn dealloc(p:*mut u8,len:usize){unsafe{drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(p,len)));}}
fn output(value:Value){*OUTPUT.lock().unwrap()=serde_json::to_vec(&value).unwrap();}
#[unsafe(no_mangle)]pub unsafe extern "C" fn init(p:*const u8,len:usize)->u32{let data=unsafe{std::slice::from_raw_parts(p,len)};match Detector::new(data){Ok(d)=>{*DETECTOR.lock().unwrap()=Some(d);1},Err(e)=>{output(json!({"error":e}));0}}}
#[unsafe(no_mangle)]pub unsafe extern "C" fn detect(p:*const u8,width:u32,height:u32,force:u32){
 let data=unsafe{std::slice::from_raw_parts(p,width as usize*height as usize*4)};
 let mut bgra=BgraImage::new(width,height);bgra.data.copy_from_slice(data);for px in bgra.data.chunks_exact_mut(4){px.swap(0,2);}
 if let Some(d)=DETECTOR.lock().unwrap().as_mut(){output(d.run(bgra.view(),force!=0));}else{output(json!({"error":"not initialized"}));}
}
#[unsafe(no_mangle)]pub extern "C" fn result_ptr()->*const u8{OUTPUT.lock().unwrap().as_ptr()}
#[unsafe(no_mangle)]pub extern "C" fn result_len()->usize{OUTPUT.lock().unwrap().len()}
#[unsafe(no_mangle)]pub unsafe extern "C" fn parse_map(p:*const u8,len:usize){
 let bytes=unsafe{std::slice::from_raw_parts(p,len)};
 let text=std::str::from_utf8(bytes).unwrap_or_default();let lines=text.lines().map(str::to_owned).collect::<Vec<_>>();
 output(mapleocr_semantic::parse_map_name(&lines,None).map(|p|json!(p.value)).unwrap_or(Value::Null));
}
