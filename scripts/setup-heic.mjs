// [Windows] Prepara libheif ESTÁTICA (HEIC con libde265, AVIF con dav1d) para que quede dentro
// del ejecutable: el usuario final no instala nada.
//
// Usa vcpkg (lo clona en ~/vcpkg si no existe o usa $VCPKG_ROOT) y escribe
// src-tauri/.cargo/config.toml para que `cargo`/`tauri build` lo encuentren solos.
//
//   node scripts/setup-heic.mjs
//
// Sin x265: decodificar HEIC no necesita el codificador HEVC (GPL y con patentes).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32") {
  console.log("En macOS libheif se compila con scripts/build-libheif-static.sh (lo llama release-macos.sh).");
  process.exit(0);
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TRIPLETS = join(ROOT, "scripts", "vcpkg-triplets");
const VCPKG = process.env.VCPKG_ROOT || join(homedir(), "vcpkg");
const WIN = process.platform === "win32";
const PKG = "libheif[core,libde265,dav1d]";

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: false, ...opts });
  if (r.status !== 0) throw new Error(`Falló: ${cmd} ${args.join(" ")}`);
}

if (!existsSync(join(VCPKG, ".vcpkg-root"))) {
  console.log(`Clonando vcpkg en ${VCPKG}…`);
  run("git", ["clone", "--depth", "1", "https://github.com/microsoft/vcpkg.git", VCPKG]);
}
const exe = join(VCPKG, WIN ? "vcpkg.exe" : "vcpkg");
if (!existsSync(exe)) {
  WIN
    ? run("cmd", ["/c", join(VCPKG, "bootstrap-vcpkg.bat"), "-disableMetrics"])
    : run("bash", [join(VCPKG, "bootstrap-vcpkg.sh"), "-disableMetrics"]);
}

const triplets = ["x64-windows-static-md"];
for (const t of triplets) {
  console.log(`\nInstalando ${PKG} para ${t} (la primera vez tarda varios minutos)…`);
  run(exe, ["install", `${PKG}:${t}`, `--overlay-triplets=${TRIPLETS}`, "--clean-after-build"]);
}

// Variables que leen los build scripts de libheif-sys (vcpkg-rs en Windows, pkg-config en macOS).
const q = (s) => JSON.stringify(s.replaceAll("\\", "/"));
const env = { VCPKG_ROOT: q(VCPKG), VCPKGRS_TRIPLET: q("x64-windows-static-md") };
const cfgDir = join(ROOT, "src-tauri", ".cargo");
mkdirSync(cfgDir, { recursive: true });
writeFileSync(
  join(cfgDir, "config.toml"),
  "# Generado por scripts/setup-heic.mjs (rutas de esta máquina; no se sube a git)\n[env]\n" +
    Object.entries(env).map(([k, v]) => `${k} = ${v}`).join("\n") +
    "\n",
);
console.log(`\n✓ libheif lista. Configuración escrita en src-tauri/.cargo/config.toml`);
