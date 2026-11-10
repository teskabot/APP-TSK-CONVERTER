// Deja ffmpeg/ffprobe AUTÓNOMOS (sin DLLs ni Homebrew) en src-tauri/binaries/,
// con el nombre que exige Tauri: <nombre>-<target-triple>[.exe].
//
//   Windows: descarga el build estático GPL de FFmpeg-Builds (BtbN).
//   macOS:   compila con scripts/build-ffmpeg-macos.sh para arm64 y x86_64
//            y une ambos en un binario universal (un solo .dmg para cualquier Mac).
//
//   node scripts/fetch-ffmpeg.mjs [--force]
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BIN = join(ROOT, "src-tauri", "binaries");
const FORCE = process.argv.includes("--force");
const WIN_ZIP =
  "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-n8.1-latest-win64-gpl-8.1.zip";

mkdirSync(BIN, { recursive: true });

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) throw new Error(`Falló: ${cmd} ${args.join(" ")}`);
}

/** Un ffmpeg "shared" (como el de C:\ffmpeg) necesita DLLs que el usuario no tiene. */
function isSelfContainedExe(file) {
  if (!existsSync(file)) return false;
  const text = readFileSync(file).toString("latin1");
  return !/(avcodec|avformat|avutil|swresample)-\d+\.dll/i.test(text);
}

function windows() {
  const triple = "x86_64-pc-windows-msvc";
  const dest = (n) => join(BIN, `${n}-${triple}.exe`);
  if (!FORCE && ["ffmpeg", "ffprobe"].every((n) => isSelfContainedExe(dest(n)))) {
    console.log("ffmpeg/ffprobe autónomos ya están en src-tauri/binaries (usa --force para renovarlos).");
    return;
  }
  const work = mkdtempSync(join(tmpdir(), "conversor-ffmpeg-"));
  const zip = join(work, "ffmpeg.zip");
  console.log(`Descargando FFmpeg estático para Windows (~190 MB)…\n  ${WIN_ZIP}`);
  run("curl", ["--fail", "--location", "--retry", "3", "--output", zip, WIN_ZIP]);
  // El tar de Windows (bsdtar) abre .zip; el de Git confundiría "C:" con un host remoto.
  const tar = join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  run(tar, ["-xf", zip, "-C", work]);
  const dir = execFileSync("cmd", ["/c", "dir", "/b", "/ad", work]).toString().trim().split(/\r?\n/)[0];
  for (const n of ["ffmpeg", "ffprobe"]) {
    const src = join(work, dir, "bin", `${n}.exe`);
    if (!isSelfContainedExe(src)) throw new Error(`${src} no es un build estático`);
    copyFileSync(src, dest(n));
    console.log(`✓ ${dest(n)} (${Math.round(statSync(dest(n)).size / 1e6)} MB)`);
  }
  rmSync(work, { recursive: true, force: true });
}

function macos() {
  const script = join(ROOT, "scripts", "build-ffmpeg-macos.sh");
  for (const arch of ["arm64", "x86_64"]) run("bash", [script, arch]);
  for (const n of ["ffmpeg", "ffprobe"]) {
    const out = join(BIN, `${n}-universal-apple-darwin`);
    run("lipo", [
      "-create",
      join(BIN, `${n}-aarch64-apple-darwin`),
      join(BIN, `${n}-x86_64-apple-darwin`),
      "-output",
      out,
    ]);
    console.log(`✓ ${out} (universal)`);
  }
}

if (process.platform === "win32") windows();
else if (process.platform === "darwin") macos();
else throw new Error("Solo Windows y macOS están soportados para generar instaladores.");
