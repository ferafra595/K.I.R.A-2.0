// Dopo `tauri build` su macOS: rifà il dmg con dmgbuild, con lo sfondo
// (app/dmg/fondo.tiff), la freccia e le icone al loro posto. Tauri sistema la
// finestra con il Finder via AppleScript, che chiede un permesso e con CI=true
// salta del tutto; dmgbuild scrive il .DS_Store da solo.
// Su Linux e Windows non fa niente. Senza uv lascia il dmg di Tauri e lo dice.
//
// Firma: Tauri firma l'app ad hoc (tauri.conf.json), che basta a chi la costruisce da sé. Se nel
// portachiavi c'è un certificato "Developer ID Application" (o JARVIS_FIRMA ne dice uno),
// questo script la rifirma con quello, runtime rafforzato e i permessi di jarvis.entitlements,
// dalle librerie dentro fino all'app, firma il dmg e lo manda ad Apple per la notarizzazione con
// il profilo del portachiavi JARVIS_NOTARIZZA (predefinito "jarvis-notarizza", creato una volta
// con `xcrun notarytool store-credentials`); poi ci attacca il biglietto. Senza profilo il dmg
// resta firmato ma non notarizzato, e lo dice. JARVIS_FIRMA=- salta la firma vera.

import { existsSync, readFileSync, renameSync, mkdirSync, readdirSync, statSync, openSync, readSync, closeSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") process.exit(0);

const app = fileURLToPath(new URL("..", import.meta.url));
const conf = JSON.parse(readFileSync(join(app, "src-tauri", "tauri.conf.json"), "utf8"));
const nome: string = conf.productName;
const versione: string = conf.version;
const arch = process.arch === "arm64" ? "aarch64" : "x64";

const bundle = join(app, "src-tauri", "target", "release", "bundle");
const pacchetto = join(bundle, "macos", `${nome}.app`);
if (!existsSync(pacchetto)) {
  console.error(`dmg: manca ${pacchetto}, prima tauri build`);
  process.exit(1);
}

if (!Bun.which("uvx")) {
  console.warn("dmg: uvx non c'è (https://docs.astral.sh/uv/), resta il dmg di Tauri senza sfondo");
  process.exit(0);
}

/** Il certificato Developer ID da usare, se c'è: JARVIS_FIRMA, o il primo nel portachiavi. */
function certificato(): string | null {
  const scelto = process.env.JARVIS_FIRMA;
  if (scelto === "-") return null;
  if (scelto) return scelto;
  const r = Bun.spawnSync(["security", "find-identity", "-v", "-p", "codesigning"]);
  const riga = r.stdout.toString().split("\n").find((l) => l.includes("\"Developer ID Application:"));
  return riga?.match(/\b([0-9A-F]{40})\b/)?.[1] ?? null;
}

/** I file Mach-O (eseguibili, .dylib, .node) sotto una cartella, i più profondi per primi. */
function machO(dir: string): string[] {
  const fuori: string[] = [];
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome), st = statSync(p);
    if (st.isDirectory()) fuori.push(...machO(p));
    else if (st.size > 4) {
      const fd = openSync(p, "r"), b = Buffer.alloc(4);
      readSync(fd, b, 0, 4, 0); closeSync(fd);
      const m = b.readUInt32BE(0);
      if ([0xcffaedfe, 0xfeedfacf, 0xcafebabe, 0xbebafeca].includes(m)) fuori.push(p);
    }
  }
  return fuori;
}

function esegui(cmd: string[], cosa: string) {
  const r = Bun.spawnSync(cmd, { stdout: "inherit", stderr: "inherit" });
  if (r.exitCode !== 0) { console.error(`dmg: ${cosa} non è riuscito`); process.exit(1); }
}

const firma = certificato();
const permessi = join(app, "src-tauri", "jarvis.entitlements");
if (firma) {
  // dal fondo verso l'alto: le librerie e gli eseguibili dentro, poi l'app che li sigilla
  const contenuto = join(pacchetto, "Contents");
  const principale = join(contenuto, "MacOS", conf.mainBinaryName ?? "jarvis");
  const dentro = [...machO(join(contenuto, "Resources")), ...machO(join(contenuto, "MacOS")).filter((p) => p !== principale)];
  for (const p of dentro) {
    esegui(["codesign", "--force", "--timestamp", "--options", "runtime", "--entitlements", permessi, "--sign", firma, p], `firmare ${p}`);
  }
  esegui(["codesign", "--force", "--timestamp", "--options", "runtime", "--entitlements", permessi, "--sign", firma, pacchetto], "firmare l'app");
  esegui(["codesign", "--verify", "--deep", "--strict", pacchetto], "controllare la firma");
  console.log(`dmg: app firmata con Developer ID (${dentro.length + 1} file)`);
}

const cartella = join(bundle, "dmg");
mkdirSync(cartella, { recursive: true });
const finale = join(cartella, `${nome}_${versione}_${arch}.dmg`);
const temporaneo = `${finale}.nuovo.dmg`;

const proc = Bun.spawnSync(
  [
    "uvx", "dmgbuild==2.0.0",
    "-s", join(app, "dmg", "impostazioni.py"),
    "-D", `app=${pacchetto}`,
    "-D", `fondo=${join(app, "dmg", "fondo.tiff")}`,
    "-D", `icona=${join(app, "src-tauri", "icons", "icon.icns")}`,
    nome, temporaneo,
  ],
  { stdout: "inherit", stderr: "inherit" },
);
if (proc.exitCode !== 0) {
  console.error("dmg: dmgbuild non è riuscito");
  process.exit(1);
}
renameSync(temporaneo, finale);

if (firma) {
  esegui(["codesign", "--force", "--timestamp", "--sign", firma, finale], "firmare il dmg");
  const profilo = process.env.JARVIS_NOTARIZZA || "jarvis-notarizza";
  console.log(`dmg: lo mando ad Apple per la notarizzazione (profilo ${profilo}), qualche minuto...`);
  const n = Bun.spawnSync(["xcrun", "notarytool", "submit", finale, "--keychain-profile", profilo, "--wait"], { stdout: "pipe", stderr: "pipe" });
  const detto = `${n.stdout}${n.stderr}`;
  process.stdout.write(detto);
  if (n.exitCode === 0 && /status: Accepted/.test(detto)) {
    esegui(["xcrun", "stapler", "staple", finale], "attaccare il biglietto");
    console.log("dmg: notarizzato, si apre su ogni Mac senza avvisi");
  } else if (/No Keychain password item found|keychain profile/i.test(detto)) {
    console.warn(`dmg: manca il profilo "${profilo}" nel portachiavi (xcrun notarytool store-credentials): dmg firmato ma non notarizzato`);
  } else {
    console.error("dmg: Apple non l'ha accettato; il motivo con `xcrun notarytool log <id> --keychain-profile " + profilo + "`");
    process.exit(1);
  }
}
console.log(`dmg: ${finale}`);
