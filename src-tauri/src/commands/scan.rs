use crate::engine::{raster, universal};
use crate::models::{MediaItem, MediaKind, Rejected, ScanResult};
use rayon::prelude::*;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

// Extensiones conocidas: se aceptan sin abrir el archivo. El resto se reconoce por contenido.
const IMAGE_EXT: &[&str] = &[
    "png", "webp", "jpg", "jpeg", "jpe", "jfif", "heic", "heif", "hif", "avif", "tif", "tiff", "gif", "bmp", "dib",
    "ico", "tga", "svg", "svgz", "psd", "psb", "jxl", "jp2", "j2k", "jpf", "jpx", "exr", "hdr", "qoi", "dds", "pcx",
    "ppm", "pgm", "pbm", "pnm", "pam", "sgi", "dpx", "xbm", "xpm",
];
const AUDIO_EXT: &[&str] = &[
    "webm", "mp3", "wav", "flac", "aac", "m4a", "ogg", "oga", "opus", "aif", "aiff", "aifc", "caf", "wma", "alac",
    "ape", "wv", "mka", "ac3", "eac3", "dts", "amr", "mp2", "mpc", "spx", "tta", "au", "snd", "m4b", "3ga",
];
const VIDEO_EXT: &[&str] = &[
    "mp4", "mov", "mkv", "avi", "m4v", "wmv", "asf", "flv", "f4v", "3gp", "3g2", "ts", "mts", "m2ts", "mpg", "mpeg",
    "vob", "ogv", "divx", "mxf",
];
/// Nunca son multimedia: no vale la pena abrirlos con FFmpeg (una carpeta puede tener miles).
const OTHER_EXT: &[&str] = &[
    "txt", "md", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "csv", "json", "xml", "yml", "yaml", "toml",
    "html", "htm", "css", "js", "mjs", "jsx", "tsx", "py", "rs", "c", "h", "cpp", "java", "sh", "ps1", "bat", "exe", "dll",
    "msi", "zip", "rar", "7z", "gz", "tar", "lnk", "url", "ini", "log", "db", "sqlite", "ttf", "otf", "woff", "woff2",
    "map", "lock", "asd", "als", "vst3", "m3u", "m3u8", "pls", "cue", "srt", "vtt",
];

const NOT_MEDIA: &str = "No es imagen, audio ni video";

enum Verdict {
    Media(MediaKind, bool),
    No(&'static str),
}

fn classify(path: &Path, ext: &str) -> Verdict {
    if IMAGE_EXT.contains(&ext) || raster::RAW_EXT.contains(&ext) {
        return Verdict::Media(MediaKind::Image, false);
    }
    if AUDIO_EXT.contains(&ext) {
        return Verdict::Media(MediaKind::Audio, false);
    }
    if VIDEO_EXT.contains(&ext) {
        return Verdict::Media(MediaKind::Audio, true);
    }
    if OTHER_EXT.contains(&ext) {
        return Verdict::No(NOT_MEDIA);
    }
    match std::fs::File::open(path) {
        Err(_) => return Verdict::No("No se pudo leer: revisá los permisos"),
        Ok(f) if f.metadata().map(|m| m.len() == 0).unwrap_or(false) => return Verdict::No("El archivo está vacío"),
        Ok(_) => {}
    }
    if raster::has_strong_signature(path) {
        return Verdict::Media(MediaKind::Image, false);
    }
    match universal::identify(path) {
        Some(universal::Found::Media { kind, is_video }) => Verdict::Media(kind, is_video),
        Some(universal::Found::SilentVideo) => Verdict::No("Es un video sin sonido: no hay audio para extraer"),
        None => Verdict::No(NOT_MEDIA),
    }
}

/// Archivos del sistema: ni se convierten ni se informan.
fn is_system(name: &str) -> bool {
    name.starts_with('.') || matches!(name.to_lowercase().as_str(), "thumbs.db" | "desktop.ini")
}

pub(crate) fn scan(paths: Vec<PathBuf>) -> ScanResult {
    let files: Vec<(PathBuf, u64)> = paths
        .iter()
        .flat_map(|root| WalkDir::new(root).follow_links(false).into_iter().flatten())
        .filter(|e| e.file_type().is_file() && (e.depth() == 0 || !is_system(&e.file_name().to_string_lossy())))
        .map(|e| {
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            (e.into_path(), size)
        })
        .collect();

    let verdicts: Vec<(String, Verdict)> = files
        .par_iter()
        .map(|(path, _)| {
            let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
            let v = classify(path, &ext);
            (ext, v)
        })
        .collect();

    let mut out = ScanResult { items: Vec::new(), rejected: Vec::new() };
    for ((path, size_bytes), (ext, verdict)) in files.into_iter().zip(verdicts) {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        match verdict {
            Verdict::Media(kind, is_video) => out.items.push(MediaItem {
                id: uuid::Uuid::new_v4().to_string(),
                path,
                name,
                ext,
                kind,
                is_video,
                size_bytes,
            }),
            Verdict::No(reason) => out.rejected.push(Rejected { name, reason: reason.into() }),
        }
    }
    out
}

/// Recibe archivos y/o carpetas (drag & drop o diálogo), recorre las carpetas y
/// separa lo que se puede convertir de lo que no, con el motivo.
#[tauri::command]
pub async fn scan_paths(paths: Vec<PathBuf>) -> Result<ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || scan(paths)).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WAV mínimo: 8 kHz, mono, 16 bits, medio segundo de silencio.
    fn wav() -> Vec<u8> {
        let mut w = Vec::new();
        w.extend_from_slice(b"RIFF");
        w.extend_from_slice(&(36u32 + 8000).to_le_bytes());
        w.extend_from_slice(b"WAVEfmt ");
        w.extend_from_slice(&16u32.to_le_bytes());
        w.extend_from_slice(&[1, 0, 1, 0]);
        w.extend_from_slice(&8000u32.to_le_bytes());
        w.extend_from_slice(&16000u32.to_le_bytes());
        w.extend_from_slice(&[2, 0, 16, 0]);
        w.extend_from_slice(b"data");
        w.extend_from_slice(&8000u32.to_le_bytes());
        w.resize(w.len() + 8000, 0);
        w
    }

    #[test]
    fn reconoce_por_contenido_y_explica_lo_que_no_es_multimedia() {
        let d = std::env::temp_dir().join(format!("conversor-scan-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        image::RgbImage::from_pixel(4, 4, image::Rgb([10, 20, 30])).save(d.join("a.png")).unwrap();
        std::fs::rename(d.join("a.png"), d.join("foto sin extension")).unwrap();
        std::fs::write(d.join("toma.xyz"), wav()).unwrap();
        std::fs::write(d.join("notas.txt"), "hola").unwrap();
        std::fs::write(d.join("raro.qwe"), "esto es texto y nada más que texto").unwrap();
        std::fs::write(d.join("vacio.qwe"), "").unwrap();
        std::fs::write(d.join("desktop.ini"), "x").unwrap();

        let r = scan(vec![d.clone()]);
        let kind = |n: &str| r.items.iter().find(|i| i.name == n).map(|i| i.kind);
        let no = |n: &str| r.rejected.iter().find(|i| i.name == n).map(|i| i.reason.as_str());
        assert_eq!(kind("foto sin extension"), Some(MediaKind::Image));
        assert_eq!(kind("toma.xyz"), Some(MediaKind::Audio));
        assert_eq!(no("notas.txt"), Some(NOT_MEDIA));
        assert_eq!(no("raro.qwe"), Some(NOT_MEDIA));
        assert_eq!(no("vacio.qwe"), Some("El archivo está vacío"));
        assert_eq!(r.items.len() + r.rejected.len(), 5, "los archivos del sistema no se informan");
        std::fs::remove_dir_all(&d).unwrap();
    }
}
