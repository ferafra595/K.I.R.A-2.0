// Genera i campioni delle voci Kokoro e Supertonic da includere nel repo (web/campioni/), così l'utente
// le ascolta prima di decidere se scaricare il modello. Serve ffmpeg, solo per chi sviluppa.
// Uso: bun server/scripts/campioni.ts <cartella modelli> [lingua] [kokoro|supertonic|qwen]
// Per qwen la cartella dei modelli deve avere qwen/venv e qwen/voci, come dopo l'installazione. I campioni di
// maggiordomo e assistente sono i loro riferimenti (server/voce/riferimenti): non si rigenerano.
import { $ } from "bun";
import { fileURLToPath } from "node:url";
import { Kokoro, Supertonic, VOCI_SUPERTONIC, vociKokoroPer } from "../nativo/sherpa.ts";
import { aInt16 } from "../voce/audio.ts";
import { linguaQwen, Qwen, VOCI_QWEN } from "../voce/qwen.ts";

const FRASI: Record<string, string> = {
  it: "Buonasera, signore. Ho finito il lavoro sul sito della pizzeria: vuole che lo apra?",
  en: "Good evening, sir. I've finished the pizzeria website. Shall I open it?",
};
const M = process.argv[2], lingua = process.argv[3] ?? "it";
if (!M) { console.error("uso: bun server/scripts/campioni.ts <cartella modelli> [lingua]"); process.exit(2); }
const out = fileURLToPath(new URL("../../web/campioni/", import.meta.url));
const quale = process.argv[4] ?? "kokoro";
const testo = FRASI[lingua] ?? FRASI.it!;
async function salva(nome: string, a: { samples: Float32Array; rate: number }) {
  const pcm = aInt16(a.samples);
  const f = `${out}${nome}.mp3`;
  await $`ffmpeg -loglevel error -y -f s16le -ar ${a.rate} -ac 1 -i - -b:a 48k ${f} < ${new Response(pcm.buffer)}`;
  console.log(f);
}
async function tutto(g: AsyncGenerator<{ samples: Float32Array; rate: number }>) {
  const p: Float32Array[] = []; let rate = 24000;
  for await (const x of g) { p.push(x.samples); rate = x.rate; }
  const s = new Float32Array(p.reduce((n, x) => n + x.length, 0)); let o = 0;
  for (const x of p) { s.set(x, o); o += x.length; }
  return { samples: s, rate };
}
if (quale === "qwen") {
  const v = new Qwen(M, "voci");
  for (const voce of VOCI_QWEN) await salva(`qwen-${voce}`, await tutto(v.flusso(testo, { voce, lingua: linguaQwen(lingua) })));
  v.chiudi();
  process.exit(0);
}
const [motore, voci] = quale === "supertonic"
  ? [await Supertonic.crea(M, lingua), VOCI_SUPERTONIC]
  : [await Kokoro.crea(M, lingua), vociKokoroPer(lingua)];
for (const v of voci) await salva(`${quale}-${v}`, await motore.genera(testo, v, 1.0));
