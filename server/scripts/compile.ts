// Compila il server in un unico eseguibile per il sidecar di Tauri.
// Nome richiesto da Tauri: binaries/jarvis-server-<target triple>.
import { $ } from "bun";
import { fileURLToPath } from "node:url";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { PACCHETTO_SHERPA } from "../nativo/sherpa.ts";

const triple = (await $`rustc --print host-tuple`.text()).trim();
const bunTarget: Record<string, string> = {
  "aarch64-apple-darwin": "bun-darwin-arm64",
  "x86_64-apple-darwin": "bun-darwin-x64",
  "x86_64-unknown-linux-gnu": "bun-linux-x64",
  "aarch64-unknown-linux-gnu": "bun-linux-arm64",
  "x86_64-pc-windows-msvc": "bun-windows-x64",
};
const target = bunTarget[triple];
if (!target) throw new Error(`target non supportato: ${triple}`);

// fileURLToPath: su Windows .pathname dà "/C:/..." e tutti i percorsi sbagliano
const radice = fileURLToPath(new URL("../..", import.meta.url));
const ext = triple.includes("windows") ? ".exe" : "";
const out = `${radice}app/src-tauri/binaries/jarvis-server-${triple}${ext}`;

// il worker del microfono va passato come entrypoint per finire dentro l'eseguibile;
// playwright-core resta fuori: è il componente "Controllo del browser", scaricato dall'utente (browser/playwright.ts)
await $`bun build ${radice}server/index.ts ${radice}server/orecchie/microfono-worker.ts --compile --minify --external playwright-core --target=${target} --define process.env.NODE_ENV='"production"' --outfile ${out}`;
console.log(`sidecar: ${out}`);

// Risorse accanto all'eseguibile (bundle.resources di Tauri), lette dal server con
// JARVIS_NATIVO / JARVIS_RISORSE / JARVIS_MODELLO_WORKSPACE impostate dal guscio:
// - sherpa-onnx: l'addon carica le sue librerie dinamiche da una cartella vera;
// - modello-workspace: istruzioni iniziali copiate nella cartella di lavoro;
// - campioni: le voci da ascoltare prima di scaricare il modello;
// - qwen.py: il processo della voce Qwen;
// - riferimenti: l'audio da cui Qwen rifà il maggiordomo e l'assistente.
const risorse = join(radice, "app/src-tauri/risorse");
rmSync(risorse, { recursive: true, force: true });
mkdirSync(join(risorse, "nativo"), { recursive: true });
const daServer = createRequire(join(radice, "server/package.json"));
const daSherpa = createRequire(daServer.resolve("sherpa-onnx-node/package.json"));
const sherpa = dirname(daSherpa.resolve(`${PACCHETTO_SHERPA}/package.json`));
const destinazioneSherpa = join(risorse, "nativo", PACCHETTO_SHERPA);
cpSync(sherpa, destinazioneSherpa, { recursive: true, dereference: true });
if (!existsSync(join(destinazioneSherpa, "sherpa-onnx.node"))) throw new Error(`Addon audio mancante: ${destinazioneSherpa}`);
cpSync(join(radice, "modello-workspace"), join(risorse, "modello-workspace"), { recursive: true });
cpSync(join(radice, "web/campioni"), join(risorse, "campioni"), { recursive: true });
// voce Qwen: il processo Python, avviato con il Python che Jarvis installa al clic
cpSync(join(radice, "server/voce/qwen.py"), join(risorse, "qwen.py"));
cpSync(join(radice, "server/voce/riferimenti"), join(risorse, "riferimenti"), { recursive: true });
// macOS: jarvis-audio, microfono e voce con la cancellazione dell'eco del sistema
if (triple.includes("apple-darwin")) {
  await $`swiftc -O ${join(radice, "server/nativo/mac/jarvis-audio.swift")} -o ${join(risorse, "nativo", "jarvis-audio")}`.quiet();
}
console.log(`risorse: ${risorse}`);
