# Motor de imágenes (`src-tauri/src/engine/raster.rs`)

## Qué hace con cada archivo
Detecta el formato por **contenido** (un PNG renombrado a `.jpg` sigue siendo PNG) y decide:

| Situación                                    | Resultado                                              |
|----------------------------------------------|--------------------------------------------------------|
| Mismo formato (PNG→PNG, TIFF→TIFF)           | Copia byte a byte                                      |
| JPEG→JPEG, WEBP→WEBP                         | Copia byte a byte. Con "Compacta" recomprime y se queda con el resultado solo si pesa menos |
| Cualquier otro                               | Decodifica → gira según EXIF → codifica → añade ICC/EXIF |

## Metadatos
| Destino | Perfil ICC | EXIF |
|---------|-----------|------|
| JPEG, PNG, WEBP | idéntico (bloque crudo) | idéntico (bloque crudo) |
| TIFF | idéntico | solo textos básicos: marca, modelo, software, fecha, autor, copyright, descripción (el aviso lo indica si se pierde exposición/GPS) |

La **orientación EXIF se aplica a los píxeles** (giros exactos, sin pérdida) y el EXIF queda en 1, para que
la imagen se vea igual en visores que ignoran EXIF. Un perfil ICC que no es RGB (p. ej. grises) no se incluye y se avisa.

## Profundidad y transparencia
- PNG y TIFF conservan **16 bits**. JPEG y WEBP guardan 8 y se avisa.
- JPEG no admite transparencia: se rellena de blanco y se avisa (solo si había píxeles realmente transparentes).
- WEBP "Máxima" es **sin pérdida** y conserva el RGB incluso bajo píxeles transparentes.

## Calidad (preset → ajuste)
| | Máxima | Balanceada | Compacta |
|--|--|--|--|
| JPEG (MozJPEG) | q98, color 4:4:4 | q85 | q72 |
| WEBP | sin pérdida | q85 | q70 |
| PNG / TIFF | sin pérdida (siempre) | idem | idem, compresión máxima en PNG |

## Entradas especiales
- **SVG**: se rasteriza con lado mayor entre 2048 y 8192 px (constantes `SVG_MIN_SIDE`/`SVG_MAX_SIDE`) y se avisa del tamaño.
- **RAW** (CR2, NEF, ARW, DNG, RAF, ORF, RW2): revelado básico con `imagepipe`. **No se transfieren los metadatos EXIF** (se avisa).
  Si la cámara no se reconoce (p. ej. CR3), se usa la foto JPEG más grande que trae el RAW y se avisa.
- **WebP animado**: se toma el primer cuadro y se avisa.
- **Todo lo demás** (PSD, JPEG XL, JPEG 2000, EXR, HDR, QOI, DDS, PCX, PPM, DPX...): lo decodifica FFmpeg
  (`engine/universal.rs`), sin perfil ICC ni EXIF. Los archivos con extensión desconocida se reconocen por contenido.
  En macOS hay que recompilar FFmpeg (`rawvideo` en `build-ffmpeg-macos.sh`); sin zlib ni libjxl quedan afuera EXR comprimido y JPEG XL.
- **HEIC / AVIF**: solo entrada. 8 y 10 bits, con perfil ICC y EXIF. Para guardar, usa WEBP.

## HEIC y AVIF: siempre incluidos
HEIC se decodifica con **libheif + libde265 enlazadas estáticas** dentro del ejecutable: el usuario final no
instala nada. Sin x265: decodificar no necesita el codificador HEVC (GPL y con patentes).

- **Windows**: `scripts/setup-heic.mjs` instala libheif con vcpkg (incluye dav1d, así que también abre **AVIF**).
- **macOS**: `scripts/build-libheif-static.sh` (lo llama `release-macos.sh`) compila una libheif universal solo con
  libde265. **AVIF todavía no funciona en Mac**: haría falta agregar dav1d a ese script.

La feature `heic` está activa por defecto, así que `tauri build` **falla** si falta libheif en vez de publicar
una app que no abre HEIC. En Windows, para prepararla (una vez por máquina; usa vcpkg en `~/vcpkg` o `$VCPKG_ROOT`):

    node scripts/setup-heic.mjs     # o: npm run setup (también trae FFmpeg)

Esto escribe `src-tauri/.cargo/config.toml` con las rutas, así que después basta `npm run tauri dev`.
Para desarrollar sin libheif: `npm run dev:noheic`.

Otras entradas por `image-rs`: GIF (primer cuadro), BMP, ICO, TGA.

## Pruebas
    cd src-tauri
    cargo test --lib engine::raster                         # con HEIC
    cargo test --lib engine::raster --no-default-features   # sin libheif

Las pruebas de integración generan imágenes e inspeccionan los resultados con **Python + Pillow + numpy**
(independiente de este código); si no están instalados, se omiten. El de HEIC usa `heif-enc` si existe.

## Pendiente / decisiones abiertas
- **AVIF** no está. `ravif` no puede incluir perfiles ICC: una foto Display P3 cambiaría de color en silencio, lo que
  rompe la promesa central de la app. Hace falta convertir a sRGB con un CMM antes de ofrecerlo.
- RAW sin probar con archivos reales (no tenía muestras). De un TIFF multipágina se toma la primera página.
- `Cargo.toml`: quité `panic = "abort"` del perfil release. Una biblioteca de decodificación puede entrar en pánico con un
  archivo roto; con `abort` eso cerraría la app entera en vez de aislar el archivo (`catch_unwind` en `raster::convert`).
