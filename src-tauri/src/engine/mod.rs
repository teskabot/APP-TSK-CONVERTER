//! Motor de conversión.
//!   audio.rs -> FFmpeg/ffprobe como sidecar (passthrough bit-exact, bits, tags, carátula)
//!   universal.rs -> lo que los demás no conocen: FFmpeg reconoce y decodifica por contenido
//!   raster.rs -> imágenes: image-rs, mozjpeg, libwebp, libheif (solo entrada), resvg, imagepipe

pub mod audio;
pub mod raster;
pub mod universal;

use crate::models::{ConflictPolicy, JobSpec, MediaKind};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

#[derive(Debug, thiserror::Error)]
pub enum ConvertError {
    #[error("archivo no encontrado")]
    Missing,
    #[error("archivo dañado o ilegible")]
    Corrupt,
    #[error("archivo protegido")]
    Protected,
    #[error("formato no soportado")]
    Unsupported,
    #[error("el archivo no tiene pista de audio")]
    NoAudio,
    #[error("falta FFmpeg o un códec en esta instalación")]
    EngineMissing,
    #[error("fallo de conversión: {0}")]
    Failed(String),
    #[error("error de disco: {0}")]
    Io(#[from] std::io::Error),
}

impl ConvertError {
    /// Mensajes cortos, en lenguaje claro, para "Archivos con problemas".
    pub fn to_user_message(&self) -> String {
        match self {
            ConvertError::Missing => "No se encontró el archivo".into(),
            ConvertError::Corrupt => "Archivo dañado".into(),
            ConvertError::Protected => "Archivo protegido".into(),
            ConvertError::Unsupported => "Formato no compatible".into(),
            ConvertError::NoAudio => "No tiene pista de audio".into(),
            ConvertError::EngineMissing => "Falta un componente de la app. Reinstalala".into(),
            ConvertError::Failed(detail) => format!("Falló la conversión: {detail}"),
            ConvertError::Io(_) => "No se pudo escribir en la carpeta de destino".into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Copia directa o remux: el flujo original no se tocó (bit-exact).
    Passthrough,
    Reencoded,
}

pub enum Outcome {
    Converted { bytes_saved: i64, mode: Mode, warnings: Vec<String> },
    Skipped,
}

pub fn thread_count(profile: &str) -> usize {
    let cores = num_cpus::get().max(1);
    let n = match profile {
        "efficient" => cores / 2,
        "turbo" => cores,
        "balanced" => (cores as f32 * 0.8) as usize,
        _ => cores.saturating_sub(1), // por defecto: N - 1
    };
    n.max(1)
}

/// Extensión de archivo para un formato de destino ("jpeg" → "jpg").
pub fn out_ext(target: &str) -> &str {
    match target {
        "jpeg" => "jpg",
        other => other,
    }
}

// ---------- Reserva de destinos (evita que dos hilos escriban el mismo archivo) ----------

fn reserved() -> &'static Mutex<HashSet<String>> {
    static R: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    R.get_or_init(|| Mutex::new(HashSet::new()))
}

/// Llamar al inicio de cada lote.
pub fn begin_batch() {
    reserved().lock().unwrap().clear();
}

fn key(p: &Path) -> String {
    p.to_string_lossy().to_lowercase() // macOS/Windows no distinguen mayúsculas
}

/// Decide el archivo de salida. Dos orígenes con el mismo nombre dentro del
/// mismo lote (p. ej. `a/x.mp3` y `b/x.wav` → `x.flac`) nunca se pisan,
/// ni siquiera con "Sobrescribir": el segundo se renombra.
pub(crate) fn resolve_target(job: &JobSpec, dir: &Path, policy: ConflictPolicy) -> Option<PathBuf> {
    let stem = job.item.path.file_stem()?.to_string_lossy().into_owned();
    let ext = out_ext(&job.target_format);
    let mut taken = reserved().lock().unwrap();

    let base = dir.join(format!("{stem}.{ext}"));
    let clash_in_batch = taken.contains(&key(&base));

    if !clash_in_batch {
        match policy {
            ConflictPolicy::Skip if base.exists() => return None,
            ConflictPolicy::Overwrite => {
                taken.insert(key(&base));
                return Some(base);
            }
            _ => {}
        }
    }

    let mut target = base;
    if clash_in_batch || policy == ConflictPolicy::Rename {
        let mut n = 0;
        while target.exists() || taken.contains(&key(&target)) {
            n += 1;
            target = dir.join(format!("{stem}_{n}.{ext}"));
        }
    }
    taken.insert(key(&target));
    Some(target)
}

/// Crea la carpeta de destino y comprueba que se pueda escribir, antes de empezar el lote.
/// El error dice qué pasó y cómo se arregla.
pub fn prepare_output_dir(dir: &Path) -> Result<(), String> {
    use std::io::ErrorKind as K;
    let shown = dir.display();
    if dir.exists() && !dir.is_dir() {
        return Err(format!("{shown} es un archivo, no una carpeta. Elegí otra carpeta de destino."));
    }
    let probe = dir.join(format!(".conversor-{}.tmp", uuid::Uuid::new_v4()));
    let result = std::fs::create_dir_all(dir).and_then(|_| std::fs::write(&probe, b"x"));
    let _ = std::fs::remove_file(&probe);
    result.map_err(|e| match e.kind() {
        K::PermissionDenied => format!("No hay permiso para escribir en {shown}. Elegí otra carpeta de destino."),
        K::NotFound => format!("No se encontró {shown}. Conectá el disco o elegí otra carpeta de destino."),
        K::StorageFull => format!("No queda espacio en {shown}. Liberá espacio o elegí otra carpeta de destino."),
        K::AlreadyExists | K::NotADirectory => {
            format!("Hay un archivo donde tendría que ir la carpeta {shown}. Elegí otra carpeta de destino.")
        }
        _ => format!("No se pudo usar la carpeta {shown} ({e}). Elegí otra carpeta de destino."),
    })
}

pub fn convert_one(
    job: &JobSpec,
    output_dir: &Path,
    policy: ConflictPolicy,
) -> Result<Outcome, ConvertError> {
    if !job.item.path.exists() {
        return Err(ConvertError::Missing);
    }
    let Some(target) = resolve_target(job, output_dir, policy) else {
        return Ok(Outcome::Skipped);
    };
    match job.item.kind {
        MediaKind::Audio => audio::convert(job, &target),
        MediaKind::Image => raster::convert(job, &target),
    }
}

#[cfg(test)]
mod carpeta_de_destino {
    use super::*;

    #[test]
    fn se_crea_o_explica_por_que_no() {
        let d = std::env::temp_dir().join(format!("conversor-destino-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let nueva = d.join("a").join("b");
        prepare_output_dir(&nueva).unwrap();
        assert!(nueva.is_dir());
        assert_eq!(std::fs::read_dir(&nueva).unwrap().count(), 0, "no debe dejar archivos de prueba");
        let archivo = d.join("archivo");
        std::fs::write(&archivo, "x").unwrap();
        assert!(prepare_output_dir(&archivo).unwrap_err().contains("es un archivo"));
        assert!(prepare_output_dir(&archivo.join("x")).unwrap_err().contains("Elegí otra carpeta"));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn disco_desconectado() {
        let Some(libre) = ('D'..='Z').rev().map(|c| format!("{c}:\\")).find(|p| !Path::new(p).exists()) else { return };
        let e = prepare_output_dir(&Path::new(&libre).join("salida")).unwrap_err();
        assert!(e.contains("Conectá el disco"), "{e}");
    }
}

#[cfg(test)]
mod lote_real {
    use super::*;
    use crate::models::QualityPreset;

    /// Prueba manual con archivos reales, igual que la app: escanear y convertir todo.
    ///   CONVERSOR_PRUEBAS=<carpeta> cargo test --lib lote_real -- --ignored --nocapture
    /// Las salidas van a <carpeta>/../salida. FFmpeg se toma del PATH (o junto al ejecutable).
    #[test]
    #[ignore]
    fn convertir_carpeta() {
        let Some(dir) = std::env::var_os("CONVERSOR_PRUEBAS").map(PathBuf::from) else { return };
        let out = dir.parent().unwrap().join("salida");
        let _ = std::fs::remove_dir_all(&out);
        std::fs::create_dir_all(&out).unwrap();
        begin_batch();
        let mut fallos = 0;
        for item in crate::commands::scan::scan(vec![dir]).items {
            let targets: &[&str] = match item.kind {
                MediaKind::Image => &["jpeg", "png", "webp"],
                MediaKind::Audio => &["mp3", "flac", "m4a"],
            };
            for t in targets {
                let job = JobSpec { item: item.clone(), target_format: t.to_string(), preset: QualityPreset::Balanced };
                match convert_one(&job, &out, ConflictPolicy::Rename) {
                    Ok(Outcome::Converted { warnings, .. }) => println!("OK    {:<28} → {t:<5} {warnings:?}", item.name),
                    Ok(Outcome::Skipped) => println!("OMIT  {:<28} → {t}", item.name),
                    Err(e) => {
                        fallos += 1;
                        println!("FALLO {:<28} → {t:<5} {}", item.name, e.to_user_message());
                    }
                }
            }
        }
        assert_eq!(fallos, 0, "hubo conversiones fallidas");
    }
}
