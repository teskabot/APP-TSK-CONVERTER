// Un solo comando para generar el instalador completo (HEIC + audio incluidos):
//
//   npm run release
//
//   Windows → src-tauri/target/release/bundle/{nsis,msi}/
//   macOS   → src-tauri/target/universal-apple-darwin/release/bundle/dmg/  (Intel + Apple Silicon)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WIN = process.platform === "win32";

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: ROOT, shell: WIN && cmd === "npx" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (process.platform === "darwin") {
  // macOS tiene su propio flujo: libheif y ffmpeg universales y verificación final.
  run("rustup", ["target", "add", "aarch64-apple-darwin", "x86_64-apple-darwin"]);
  run("bash", ["scripts/release-macos.sh"]);
} else {
  run("node", ["scripts/fetch-ffmpeg.mjs"]);
  run("node", ["scripts/setup-heic.mjs"]);
  run("npx", ["tauri", "build"]);
  verifyWindowsExe(join(ROOT, "src-tauri", "target", "release", "conversor.exe"));
}

/** La app no debe necesitar DLLs que una PC recién instalada no tiene. */
function verifyWindowsExe(exe) {
  const text = readFileSync(exe).toString("latin1");
  const bad = [...new Set(text.match(/\b(msvcp\d+|vcruntime\d+|heif|libde265|dav1d|av\w+-\d+)\.dll\b/gi) ?? [])];
  if (bad.length) {
    console.error(`\n✗ conversor.exe depende de DLLs que el usuario no tiene: ${bad.join(", ")}`);
    process.exit(1);
  }
  if (text.includes("no incluye soporte HEIC")) {
    console.error("\n✗ conversor.exe se compiló SIN soporte HEIC");
    process.exit(1);
  }
  console.log("\n✓ conversor.exe es autónomo e incluye HEIC");
}
