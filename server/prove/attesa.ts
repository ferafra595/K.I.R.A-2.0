// Quanto si aspetta il testo: frasi dette (say, voce Alice) passate alle orecchie a tempo reale,
// come dal microfono, con e senza la trascrizione in anticipo. Misura dalla fine della voce
// all'arrivo del testo, e controlla che una frase con una pausa in mezzo arrivi intera.
// Solo macOS. Uso: bun server/prove/attesa.ts <cartella modelli> [turbo] [pausa 1.2]
import { $ } from "bun";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { impostaCartellaModelli, type Ascolto } from "../modelli.ts";
import { Orecchie, type Sentito } from "../orecchie/index.ts";
import { leggiWav, ricampiona } from "../voce/audio.ts";

const [M, modello = "turbo", pausaArg = "1.2"] = process.argv.slice(2);
if (!M) { console.error("uso: bun server/prove/attesa.ts <cartella modelli> [turbo] [pausa]"); process.exit(2); }
impostaCartellaModelli(M);
const RATE = 16000, PASSO = 512;

async function dici(t: string) {
  const f = join(tmpdir(), "jarvis-attesa.wav");
  await $`say -v Alice -o ${f} --data-format=LEI16@16000 ${t}`.quiet();
  const c = leggiWav(await Bun.file(f).arrayBuffer());
  return ricampiona(c.samples, c.rate, RATE);
}
const silenzio = (s: number) => new Float32Array(Math.round(s * RATE));
function unisci(...p: Float32Array[]) {
  const out = new Float32Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0; for (const x of p) { out.set(x, i); i += x.length; }
  // un filo di rumore, come un microfono vero
  for (let k = 0; k < out.length; k++) out[k] = out[k]! + (Math.random() - 0.5) * 0.002;
  return out;
}

const CASI: { nome: string; audio: Float32Array; attesa: RegExp }[] = [
  { nome: "comando corto", audio: unisci(silenzio(0.5), await dici("Jarvis, schermo intero."), silenzio(2.5)), attesa: /schermo intero/i },
  { nome: "comando lungo", audio: unisci(silenzio(0.5), await dici("Jarvis, apri Spotify e metti la mia playlist del mattino."), silenzio(2.5)), attesa: /spotify.*mattino/i },
  { nome: "pausa in mezzo", audio: unisci(silenzio(0.5), await dici("Jarvis, cercami un ristorante"), silenzio(0.6), await dici("vicino alla stazione."), silenzio(2.5)), attesa: /ristorante.*stazione/i },
];

async function prova(anticipo: boolean) {
  const o = new Orecchie(modello as Ascolto, "it", Number(pausaArg));
  o.serveNome = () => false;
  await o.avvia();
  if (!anticipo) (o as unknown as { veloce: unknown }).veloce = null;
  const righe: string[] = [];
  for (const c of CASI) {
    const sentiti: { x: Sentito; quando: number }[] = [];
    o.on("sentito", (x) => sentiti.push({ x, quando: performance.now() }));
    // la fine della voce: l'ultimo campione sopra il rumore
    let fineVoce = 0;
    for (let k = c.audio.length - 1; k >= 0; k--) if (Math.abs(c.audio[k]!) > 0.01) { fineVoce = k; break; }
    let quandoFine = 0;
    const t0 = performance.now();
    for (let i = 0; i < c.audio.length; i += PASSO) {
      // a tempo reale
      const dove = t0 + (i / RATE) * 1000;
      const aspetta = dove - performance.now();
      if (aspetta > 0) await Bun.sleep(aspetta);
      o.ascolta(c.audio.subarray(i, i + PASSO));
      if (!quandoFine && i + PASSO >= fineVoce) quandoFine = performance.now();
    }
    for (let k = 0; k < 60 && !sentiti.length; k++) await Bun.sleep(100);
    await Bun.sleep(300);
    o.removeAllListeners("sentito");
    const testo = sentiti.map((s) => s.x.testo).join(" | ");
    const ultimo = sentiti.at(-1);
    const ok = sentiti.length === 1 && c.attesa.test(testo);
    righe.push(`${c.nome.padEnd(16)} ${ultimo ? `${((ultimo.quando - quandoFine) / 1000).toFixed(2)} s` : "niente"}${ultimo?.x.anticipo ? " (anticipo)" : ""}  ${ok ? "ok" : "SBAGLIATO"}  «${testo}»`);
  }
  o.ferma();
  console.log(`${anticipo ? "con anticipo" : "senza anticipo"}, pausa ${pausaArg} s, whisper ${modello}:\n  ${righe.join("\n  ")}`);
}

if (!process.env.SOLO_ANTICIPO) await prova(false);
await prova(true);
process.exit(0);
