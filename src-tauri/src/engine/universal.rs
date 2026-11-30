//! Respaldo universal: FFmpeg reconoce y decodifica lo que los motores propios no conocen.
//!
//!  - `identify`: qué es un archivo según su contenido (no su extensión).
//!  - `decode_image`: primer cuadro de cualquier imagen que FFmpeg sepa abrir
//!    (PSD, JPEG XL, JPEG 2000, EXR, HDR, QOI, DDS, PCX, PPM, DPX...).

use super::audio::{classify, run};
use super::raster::{Decoded, Meta, Pix, Raster};
use super::ConvertError;
use crate::models::MediaKind;
use serde_json::Value;
use std::ffi::OsString;
use std::path::Path;

/// Formatos que no son un archivo multimedia propio: listas que apuntan a otros archivos,
/// texto dibujado como video y volcados que se reconocen solo por la extensión.
const NOT_MEDIA: &[&str] = &[
    "tty", "bin", "xbin", "adf", "idf", "hls", "applehttp", "concat", "dash", "imf", "sdp", "rtsp", "ffmetadata",
    "lavfi", "data",
];
/// Con 25 o menos FFmpeg está adivinando.
const MIN_SCORE: u64 = 26;
const MAX_BYTES: u64 = 4 << 30;

/// Qué es un archivo por dentro.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Found {
    Media { kind: MediaKind, is_video: bool },
    /// Video sin pista de audio: no hay nada que extraer.
    SilentVideo,
}

fn ffprobe(path: &Path) -> Result<Value, ConvertError> {
    let mut args: Vec<OsString> = [
        "-v", "error", "-protocol_whitelist", "file,pipe", "-print_format", "json", "-show_format", "-show_streams", "-i",
    ]
    .iter()
    .map(OsString::from)
    .collect();
    args.push(path.into());
    let out = run("ffprobe", &args)?;
    if !out.status.success() {
        return Err(classify(&String::from_utf8_lossy(&out.stderr), true));
    }
    serde_json::from_slice(&out.stdout).map_err(|_| ConvertError::Corrupt)
}

fn interpret(p: &Value) -> Option<Found> {
    let name = p["format"]["format_name"].as_str().unwrap_or("");
    if p["format"]["probe_score"].as_u64().unwrap_or(0) < MIN_SCORE || name.split(',').any(|n| NOT_MEDIA.contains(&n)) {
        return None;
    }
    let streams = p["streams"].as_array()?;
    let is = |s: &Value, t: &str| s["codec_type"].as_str() == Some(t);
    let video = streams.iter().any(|s| is(s, "video") && s["disposition"]["attached_pic"].as_u64() != Some(1));
    if streams.iter().any(|s| is(s, "audio")) {
        return Some(Found::Media { kind: MediaKind::Audio, is_video: video });
    }
    if !video {
        return None;
    }
    let still = name.split(',').any(|n| {
        n.ends_with("_pipe") || matches!(n, "image2" | "gif" | "apng" | "ico" | "jpegxl_anim" | "fits")
    });
    Some(if still { Found::Media { kind: MediaKind::Image, is_video: false } } else { Found::SilentVideo })
}

pub fn identify(path: &Path) -> Option<Found> {
    interpret(&ffprobe(path).ok()?)
}

/// (alfa, más de 8 bits, luz lineal) según el formato de píxel de FFmpeg.
fn pix_traits(fmt: &str) -> (bool, bool, bool) {
    let alpha = ["rgba", "bgra", "argb", "abgr", "yuva", "gbrap", "ya8", "ya16", "yaf", "pal8"]
        .iter()
        .any(|a| fmt.contains(a));
    let packed = ["rgb555", "bgr555", "rgb565", "bgr565", "rgb444", "bgr444"].iter().any(|p| fmt.starts_with(p));
    let deep = (fmt.ends_with("le") || fmt.ends_with("be")) && !packed;
    (alpha, deep, fmt.contains("f32") || fmt.contains("f16"))
}

/// Luz lineal → sRGB: sin esto, una EXR o HDR sale casi negra.
fn srgb16(v: u16) -> u16 {
    let x = v as f32 / 65535.0;
    let y = if x <= 0.003_130_8 { x * 12.92 } else { 1.055 * x.powf(1.0 / 2.4) - 0.055 };
    (y * 65535.0 + 0.5) as u16
}

pub fn decode_image(path: &Path) -> Result<Decoded, ConvertError> {
    let info = ffprobe(path)?;
    let v = info["streams"]
        .as_array()
        .and_then(|s| s.iter().find(|s| s["codec_type"].as_str() == Some("video")))
        .ok_or(ConvertError::Unsupported)?;
    let (w, h) = (v["width"].as_u64().unwrap_or(0), v["height"].as_u64().unwrap_or(0));
    if w == 0 || h == 0 {
        return Err(ConvertError::Corrupt);
    }
    let (alpha, deep, linear) = pix_traits(v["pix_fmt"].as_str().unwrap_or(""));
    let out_fmt = match (alpha, deep) {
        (false, false) => "rgb24",
        (true, false) => "rgba",
        (false, true) => "rgb48le",
        (true, true) => "rgba64le",
    };
    let len = w * h * if alpha { 4 } else { 3 } * if deep { 2 } else { 1 };
    if len > MAX_BYTES {
        return Err(ConvertError::Failed("la imagen es demasiado grande".into()));
    }
    let mut args: Vec<OsString> =
        ["-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe", "-noautorotate", "-i"].iter().map(OsString::from).collect();
    args.push(path.into());
    args.extend(
        ["-map", "0:v:0", "-frames:v", "1", "-pix_fmt", out_fmt, "-c:v", "rawvideo", "-f", "rawvideo", "pipe:1"]
            .iter()
            .map(OsString::from),
    );
    let out = run("ffmpeg", &args)?;
    if !out.status.success() {
        return Err(classify(&String::from_utf8_lossy(&out.stderr), true));
    }
    if out.stdout.len() as u64 != len {
        return Err(ConvertError::Corrupt);
    }
    let pix = if deep {
        let ch = if alpha { 4 } else { 3 };
        let mut v: Vec<u16> = out.stdout.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect();
        if linear {
            for px in v.chunks_exact_mut(ch) {
                px[..3].iter_mut().for_each(|c| *c = srgb16(*c));
            }
        }
        if alpha { Pix::Rgba16(v) } else { Pix::Rgb16(v) }
    } else if alpha {
        Pix::Rgba8(out.stdout)
    } else {
        Pix::Rgb8(out.stdout)
    };
    let notes = if linear {
        vec!["Imagen HDR: se llevó al rango normal y se recortaron las luces más altas.".into()]
    } else {
        Vec::new()
    };
    Ok(Decoded { r: Raster { w: w as u32, h: h as u32, pix }, meta: Meta::default(), notes })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn p(name: &str, score: u64, kinds: &[&str]) -> Value {
        let s: Vec<Value> = kinds.iter().map(|k| json!({"codec_type": k})).collect();
        json!({"format": {"format_name": name, "probe_score": score}, "streams": s})
    }

    #[test]
    fn interpreta_lo_que_dice_ffprobe() {
        let img = Some(Found::Media { kind: MediaKind::Image, is_video: false });
        assert_eq!(interpret(&p("psd_pipe", 99, &["video"])), img);
        assert_eq!(interpret(&p("wav", 99, &["audio"])), Some(Found::Media { kind: MediaKind::Audio, is_video: false }));
        assert_eq!(interpret(&p("mov,mp4", 100, &["video", "audio"])), Some(Found::Media { kind: MediaKind::Audio, is_video: true }));
        assert_eq!(interpret(&p("mov,mp4", 100, &["video"])), Some(Found::SilentVideo));
        assert_eq!(interpret(&p("tty", 50, &["video"])), None, "un .txt no es un video");
        assert_eq!(interpret(&p("hls,applehttp", 100, &["audio"])), None, "una lista no es un archivo de audio");
        assert_eq!(interpret(&p("mp3", 25, &["audio"])), None, "adivinado");
        assert_eq!(interpret(&p("srt", 100, &["subtitle"])), None);
    }

    #[test]
    fn rasgos_de_pixel() {
        assert_eq!(pix_traits("rgb24"), (false, false, false));
        assert_eq!(pix_traits("rgba"), (true, false, false));
        assert_eq!(pix_traits("rgb48le"), (false, true, false));
        assert_eq!(pix_traits("rgba64be"), (true, true, false));
        assert_eq!(pix_traits("rgb565le"), (false, false, false));
        assert_eq!(pix_traits("gbrpf32le"), (false, true, true));
        assert_eq!(pix_traits("yuv444p10le"), (false, true, false));
        assert_eq!(srgb16(0), 0);
        assert_eq!(srgb16(65535), 65535);
    }

    /// Formatos que los motores propios no abren: de FFmpeg a PNG, pasando por la app.
    #[test]
    fn convierte_formatos_sin_motor_propio() {
        use crate::engine::{begin_batch, convert_one, Outcome};
        use crate::models::{ConflictPolicy, JobSpec, QualityPreset};
        let d = std::env::temp_dir().join(format!("conversor-universal-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("out")).unwrap();
        let mut made = Vec::new();
        for (ext, fmt) in [("jxl", "rgb24"), ("jp2", "rgb24"), ("qoi", "rgba"), ("ppm", "rgb24"), ("pcx", "rgb24"), ("exr", "gbrpf32le"), ("dpx", "rgb48le"), ("sgi", "rgb24"), ("raro", "rgb24")] {
            // Sin extensión conocida: un QOI con nombre inventado.
            let file = d.join(format!("img_{ext}.{ext}"));
            let gen = if ext == "raro" { d.join("tmp.qoi") } else { file.clone() };
            let mut a: Vec<OsString> = ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x808080:s=32x16", "-frames:v", "1", "-pix_fmt", fmt].iter().map(OsString::from).collect();
            a.push(gen.clone().into());
            let ok = run("ffmpeg", &a).unwrap();
            assert!(ok.status.success(), "{ext}: {}", String::from_utf8_lossy(&ok.stderr));
            if gen != file {
                std::fs::rename(&gen, &file).unwrap();
            }
            made.push(file);
        }
        begin_batch();
        let scan = crate::commands::scan::scan(made.clone());
        assert!(scan.rejected.is_empty(), "{:?}", scan.rejected);
        assert_eq!(scan.items.len(), made.len());
        for item in scan.items {
            let name = item.name.clone();
            let stem = item.path.file_stem().unwrap().to_string_lossy().into_owned();
            let job = JobSpec { item, target_format: "png".into(), preset: QualityPreset::Lossless };
            match convert_one(&job, &d.join("out"), ConflictPolicy::Rename) {
                Ok(Outcome::Converted { .. }) => {}
                Ok(_) => panic!("{name}: omitido"),
                Err(e) => panic!("{name}: {e}"),
            }
            let img = image::open(d.join("out").join(format!("{stem}.png"))).unwrap().into_rgb8();
            assert_eq!(img.dimensions(), (32, 16), "{name}");
            let c = img.get_pixel(5, 5)[0] as i32;
            println!("{name}: {c}");
            assert!(c > 100 && c < 230, "{name}: gris = {c}");
        }
        std::fs::remove_dir_all(&d).unwrap();
    }

    fn a_png(file: &Path, dir: &Path) -> (image::RgbImage, Vec<String>) {
        use crate::engine::{begin_batch, convert_one, Outcome};
        use crate::models::{ConflictPolicy, JobSpec, QualityPreset};
        begin_batch();
        let item = crate::commands::scan::scan(vec![file.into()]).items.remove(0);
        let job = JobSpec { item, target_format: "png".into(), preset: QualityPreset::Lossless };
        let Outcome::Converted { warnings, .. } = convert_one(&job, dir, ConflictPolicy::Overwrite).unwrap() else { panic!() };
        let out = dir.join(format!("{}.png", file.file_stem().unwrap().to_string_lossy()));
        (image::open(out).unwrap().into_rgb8(), warnings)
    }

    #[test]
    fn psd_webp_animado_y_raw_de_camara_desconocida() {
        let d = std::env::temp_dir().join(format!("conversor-universal2-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();

        // PSD mínimo: 8 bits, RGB, sin comprimir.
        let mut psd = b"8BPS\0\x01\0\0\0\0\0\0\0\x03\0\0\0\x08\0\0\0\x10\0\x08\0\x03".to_vec();
        psd.extend_from_slice(&[0; 14]); // tres secciones vacías + compresión 0
        for v in [200u8, 100, 50] {
            psd.extend(std::iter::repeat(v).take(16 * 8));
        }
        std::fs::write(d.join("capa.psd"), &psd).unwrap();
        let (img, _) = a_png(&d.join("capa.psd"), &d);
        assert_eq!((img.dimensions(), img.get_pixel(3, 3).0), ((16, 8), [200, 100, 50]));

        // WebP animado: primer cuadro.
        let cfg = webp::WebPConfig::new().unwrap();
        let (a, b) = ([255u8, 0, 0, 255].repeat(64), [0u8, 0, 255, 255].repeat(64));
        let mut enc = webp::AnimEncoder::new(8, 8, &cfg);
        enc.add_frame(webp::AnimFrame::from_rgba(&a, 8, 8, 0));
        enc.add_frame(webp::AnimFrame::from_rgba(&b, 8, 8, 100));
        std::fs::write(d.join("anim.webp"), &*enc.encode()).unwrap();
        let (img, w) = a_png(&d.join("anim.webp"), &d);
        let px = img.get_pixel(4, 4).0;
        assert!(px[0] > 200 && px[2] < 60, "{px:?}");
        assert!(w.iter().any(|m| m.contains("primer cuadro")), "{w:?}");

        // RAW que el revelador no conoce: usa el JPEG más grande que trae adentro.
        let jpg = |n: u32| {
            let mut v = std::io::Cursor::new(Vec::new());
            image::RgbImage::from_pixel(n, n, image::Rgb([40, 160, 40])).write_to(&mut v, image::ImageOutputFormat::Jpeg(95)).unwrap();
            v.into_inner()
        };
        let mut cr3 = b"\0\0\0\x18ftypcrx \0\0\0\x01crx isom".to_vec();
        for part in [jpg(16), vec![7; 500], jpg(64), vec![9; 500]] {
            cr3.extend(part);
        }
        std::fs::write(d.join("foto.cr3"), &cr3).unwrap();
        let (img, w) = a_png(&d.join("foto.cr3"), &d);
        assert_eq!(img.dimensions(), (64, 64));
        assert!(w.iter().any(|m| m.contains("JPEG que trae adentro")), "{w:?}");
        std::fs::remove_dir_all(&d).unwrap();
    }
}
