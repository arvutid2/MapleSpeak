//! Developer-only export of existing calibrated templates/font rasterization.
//! The browser and end user never execute this tool or need Windows/Rust.
use std::{path::PathBuf,collections::BTreeMap};
use mapleocr_layout::AnchorTemplates;
use mapleocr_recog::Atlas;
use serde_json::json;
fn main()->Result<(),Box<dyn std::error::Error>>{
    let dir=PathBuf::from(std::env::var("LOCALAPPDATA")?).join("mapleocr");
    let out=PathBuf::from(std::env::args().nth(1).ok_or("output path required")?);
    let mut profiles=Vec::new();
    for profile in ["scale-1.000-windowed","scale-1.875"]{
        if let Some(mut t)=AnchorTemplates::load(&dir.join("anchors").join(profile))?{
            // Same supplemental same-scale WORLD templates as native
            // load_templates_for_capture; never replace the primary profile.
            if let Some(fallback)=AnchorTemplates::load(&dir.join("anchors"))?{if (fallback.scale-t.scale).abs()<=0.05{for(name,image)in fallback.images{t.images.entry(name).or_insert(image);}}}
            let mut images=BTreeMap::new();
            for(name,g)in t.images{if ["minimap_caption","minimap_world","minimap_world_gray","status_lv"].contains(&name.as_str()){
                images.insert(name,json!({"width":g.width,"height":g.height,"data":g.data}));
            }}
            profiles.push(json!({"scale":t.scale,"images":images}));
        }
    }
    let mut fonts=Vec::new();
    for style in ["","bold"]{
        let atlas=Atlas::from_gdi("Arial",12,style)?;
        let glyphs:Vec<_>=atlas.glyphs.iter().map(|g|json!({"ch":g.ch,"ch2":g.ch2,"drop":g.drop,"w":g.bitmap.w,"h":g.bitmap.h,"bits":g.bitmap.bits})).collect();
        fonts.push(json!({"name":atlas.name,"space":atlas.space,"accept":atlas.accept,"glyphs":glyphs}));
    }
    std::fs::write(out,serde_json::to_vec(&json!({"layout":std::fs::read_to_string(dir.join("layout.yaml"))?,"profiles":profiles,"fonts":fonts}))?)?;
    Ok(())
}
