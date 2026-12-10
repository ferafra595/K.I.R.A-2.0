// Rigenera app/dmg/fondo.tiff da fondo.html: Chrome senza finestre a 1x e 2x,
// poi tiffutil le unisce (il Finder sceglie quella giusta per lo schermo).
// Solo macOS, solo quando si cambia il disegno: la build usa il tiff già pronto.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const qui = fileURLToPath(new URL(".", import.meta.url));
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const tmp = mkdtempSync(join(tmpdir(), "jarvis-fondo-"));

for (const scala of [1, 2]) {
  const p = Bun.spawnSync([
    chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars",
    `--user-data-dir=${join(tmp, "profilo")}`, `--force-device-scale-factor=${scala}`,
    "--window-size=660,400", `--screenshot=${join(tmp, `f${scala}.png`)}`,
    `file://${join(qui, "fondo.html")}`,
  ]);
  if (p.exitCode !== 0) throw new Error(`Chrome non è riuscito (${scala}x)`);
}
const t = Bun.spawnSync(["tiffutil", "-cathidpicheck", join(tmp, "f1.png"), join(tmp, "f2.png"), "-out", join(qui, "fondo.tiff")]);
if (t.exitCode !== 0) throw new Error("tiffutil non è riuscito");
console.log(join(qui, "fondo.tiff"));
