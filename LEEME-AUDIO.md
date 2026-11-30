# Motor de audio

## Primer arranque (desarrollo)
    npm install
    npm run setup       # FFmpeg autónomo + libheif (ver abajo y LEEME-IMAGENES.md)
    npm run tauri dev

## Probar el motor sin la app
    cd src-tauri && cargo test --lib engine::audio     # necesita ffmpeg en el PATH

## Qué hace cada caso
| Situación                                   | Acción        | Resultado                         |
|---------------------------------------------|---------------|-----------------------------------|
| Mismo formato y códec (ej. WEBM→WEBM)       | FileCopy      | Copia byte a byte                 |
| Distinto contenedor, mismo códec (MP4→M4A)  | StreamCopy    | Remux, audio idéntico             |
| Lossless → lossless (WAV↔FLAC)              | Encode        | PCM idéntico, mismos bits y Hz    |
| Cualquier otro                              | Encode        | Mejor calidad según el preset     |

"Compacta" sobre un archivo con pérdida solo recodifica si el resultado pesa menos.

## Límites del formato (se avisan con `warnings`)
- Opus (WEBM): solo 8/12/16/24/48 kHz. 44,1 kHz sube a 48 kHz; 96 kHz baja a 48 kHz.
- MP3: máx. 48 kHz y 2 canales.
- FLAC: máx. 24 bits (32 bits/float se ajustan a 24).
- Carátula: solo MP3, M4A y FLAC. Etiquetas: AAC suelto (ADTS) no admite.
- M4A: conserva carátula y etiquetas estándar, pero no las personalizadas.

## Para publicar: FFmpeg autónomo
Nunca copies el ffmpeg del sistema: los builds "shared" (como `C:fmpegin`, de 550 KB) dependen de
`avcodec-*.dll` y demás, que **no** se empaquetan y en otra PC el audio falla.
`scripts/fetch-ffmpeg.mjs` (`npm run sidecar`) deja binarios que no dependen de nada:

- **Windows**: descarga el build estático GPL de FFmpeg-Builds (n8.1) y comprueba que no importe DLLs de FFmpeg.
- **macOS**: `scripts/release-macos.sh` compila con `scripts/build-ffmpeg-macos.sh <arm64|x86_64>` y une ambos
  con `lipo` en `*-universal-apple-darwin`. Recompila si falta la marca `ffmpeg-<triple>.inputs-v3` (los ffmpeg
  anteriores solo abrían 7 formatos). Rechaza binarios que dependan de Homebrew.
  Acepta como entrada todos los demuxers/decoders nativos de FFmpeg; codifica solo lo que ofrece la app.

**Licencia:** ambos builds incluyen `libmp3lame`, por lo que FFmpeg es **GPL**. Si distribuyes la app,
cumple las obligaciones de la GPL (incluido ofrecer el código fuente correspondiente de FFmpeg).
libheif (LGPL-3) va enlazada estática: la LGPL pide permitir re-enlazar la app con otra versión de libheif.

## Generar los instaladores
Un solo comando en cada sistema (instala lo que falte la primera vez):

    npm run release

- Windows → `src-tauri/target/release/bundle/nsis/` (y `msi/`)
- macOS → `src-tauri/target/universal-apple-darwin/release/bundle/dmg/` (un .dmg para Intel y Apple Silicon)

Requisitos de la máquina que compila: Node, Rust (rustup), Git y, en Windows, Visual Studio Build Tools (C++);
en macOS, Xcode Command Line Tools y `pkg-config` (`brew install pkgconf`).
