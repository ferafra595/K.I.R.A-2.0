// Batteria dei comandi parlati, con l'audio vero: ogni frase di prove/frasi.ts viene detta da
// una voce sintetica, sporcata con del rumore, trascritta da Whisper e passata al
// riconoscimento del nome e dei comandi locali, come succede con il microfono.
//
// Uso: bun server/prove/parlato.ts <cartella modelli> [--whisper small] [--trascrittore parakeet|cohere] [--cohere <cartella>] [--voci Alice]
//        [--rumore 0,20] [--soglia 0.8]
//   --voci    voci del sistema (macOS: say; Windows: SAPI; Linux: espeak-ng) e/o di Kokoro
//             (im_nicola, if_sara) se Kokoro è nella cartella dei modelli. Su macOS Alice è la
//             voce italiana naturale; Eddy, Flo, Shelley e le altre sono robotiche e Whisper le sbaglia
//   --rumore  rumore bianco come rapporto segnale/rumore in dB; 0 = pulito (10 dB è già una stanza rumorosa)
//   --soglia  sotto questa percentuale di riusciti esce con errore
import { $ } from "bun";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifica } from "../direttore.ts";
import { Cohere, Kokoro, Parakeet, Whisper } from "../nativo/sherpa.ts";
import { ritrovaNome } from "../orecchie/index.ts";
import { normalizza, senzaRipetizioni, trovaNome } from "../orecchie/nome.ts";
import { leggiWav, ricampiona } from "../voce/audio.ts";
import { CASI, type Caso } from "./frasi.ts";
import { puntoChiesto } from "../punto.ts";

const argv = process.argv.slice(2);
const M = argv[0];
const opz = (n: string, d: string) => { const i = argv.indexOf(`--${n}`); return i > 0 ? argv[i + 1] ?? d : d; };
if (!M || M.startsWith("--")) {
  console.error("uso: bun server/prove/parlato.ts <cartella modelli> [--whisper small] [--voci Alice] [--rumore 0,20] [--soglia 0.8]");
  process.exit(2);
}
const modello = opz("whisper", "small");
const rumori = opz("rumore", "0,20").split(",").map(Number);
const soglia = Number(opz("soglia", "0.8"));
const KOKORO = ["im_nicola", "if_sara"];
const vociDefault = process.platform === "darwin" ? "Alice" : process.platform === "win32" ? "sistema" : "it";
const voci = opz("voci", existsSync(join(M, "kokoro-multi-lang-v1_0")) ? `${vociDefault},im_nicola` : vociDefault).split(",");

const tmp = mkdtempSync(join(tmpdir(), "jarvis-parlato-"));
let kokoro: Kokoro | null = null;

/** La frase detta da una voce, a 16 kHz. */
async function dici(testo: string, voce: string): Promise<Float32Array> {
  if (KOKORO.includes(voce)) {
    kokoro ??= await Kokoro.crea(M!, "it");
    const r = await kokoro.genera(testo, voce, 1);
    return ricampiona(r.samples, r.rate, 16000);
  }
  const file = join(tmp, "frase.wav");
  if (process.platform === "darwin") await $`say -v ${voce} -o ${file} --data-format=LEI16@16000 ${testo}`.quiet();
  else if (process.platform === "win32") {
    const t = testo.replace(/'/g, "''");
    await $`powershell -NoProfile -Command ${`Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${file}'); $s.Speak('${t}'); $s.Dispose()`}`.quiet();
  } else await $`espeak-ng -v ${voce} -w ${file} ${testo}`.quiet();
  const clip = leggiWav(await Bun.file(file).arrayBuffer());
  return ricampiona(clip.samples, clip.rate, 16000);
}

/** Prima 0,3 s (quanto le orecchie recuperano prima del VAD), dopo mezzo secondo, e rumore bianco al rapporto segnale/rumore dato. */
function sporca(s: Float32Array, snr: number): Float32Array {
  const prima = 4800, dopo = 8000;
  const out = new Float32Array(s.length + prima + dopo);
  out.set(s, prima);
  if (!snr) return out;
  const rms = Math.sqrt(s.reduce((t, x) => t + x * x, 0) / s.length);
  const sigma = rms / 10 ** (snr / 20);
  for (let i = 0; i < out.length; i++) {
    // Box-Muller: rumore gaussiano
    const g = Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(2 * Math.PI * Math.random());
    out[i] = Math.max(-1, Math.min(1, out[i]! + g * sigma));
  }
  return out;
}

function giudica(c: Caso, sentito: string): string | null {
  const n = trovaNome(sentito, "Jarvis");
  if (n.trovato !== c.nome) return n.trovato ? "nome sentito dove non c'era" : "nome non riconosciuto";
  const comando = n.trovato ? n.comando : sentito;
  const l = classifica(comando);
  if (l !== c.locale) return `atteso ${c.locale ?? "agente"}, è ${l ?? "agente"}`;
  if (puntoChiesto(normalizza(comando)) !== (c.punto === true)) return c.punto ? "il punto non riconosciuto" : "punto dove non c'era";
  const mancano = (c.parole ?? []).filter((p) => !normalizza(comando).includes(p));
  return mancano.length ? `mancano: ${mancano.join(", ")}` : null;
}

// --trascrittore parakeet: Parakeet v3 al posto di Whisper (la cartella dei modelli deve averlo);
// --trascrittore cohere --cohere <cartella> [--pulito 0]: Cohere Transcribe (2B o Nano) da quella cartella, 0 = parola per parola
const trascrittore = opz("trascrittore", "whisper");
const cartellaCohere = opz("cohere", "");
const whisper = trascrittore === "parakeet" ? await Parakeet.crea(M)
  : trascrittore === "cohere" ? await Cohere.crea(cartellaCohere, "it", opz("pulito", "1") !== "0")
  : await Whisper.crea(M, modello, "it");
let msTot = 0, chiamate = 0;
const misurato = { trascrivi: async (a: Float32Array, r: number) => { const t0 = performance.now(); const t = await whisper.trascrivi(a, r); msTot += performance.now() - t0; chiamate++; return t; } };
await whisper.trascrivi(new Float32Array(16000), 16000); // riscaldamento: il primo giro carica i pesi
msTot = 0; chiamate = 0;
console.log(`${trascrittore === "parakeet" ? "parakeet v3" : trascrittore === "cohere" ? `cohere ${cartellaCohere.split("/").filter(Boolean).pop()}` : `whisper ${modello}`}, voci ${voci.join(", ")}, rumore ${rumori.map((r) => (r ? `${r} dB` : "pulito")).join(", ")}\n`);
let ok = 0, tot = 0;
const errori: string[] = [];
for (const voce of voci) {
  for (const snr of rumori) {
    let okQui = 0;
    for (const c of CASI) {
      const audio = sporca(await dici(c.frase, voce), snr);
      // come le orecchie: niente ripetizioni, e il nome perso cercato nel primo secondo
      const prima = senzaRipetizioni(await misurato.trascrivi(audio, 16000));
      const sentito = await ritrovaNome(misurato, audio, prima, (t) => !trovaNome(t, "Jarvis").trovato, (t) => (trovaNome(t, "Jarvis").trovato ? "Jarvis" : null));
      const errore = giudica(c, sentito);
      tot++;
      if (!errore) { ok++; okQui++; continue; }
      errori.push(`  ${voce}, ${snr ? `${snr} dB` : "pulito"}: «${c.frase}» -> «${sentito}» (${errore})`);
    }
    console.log(`${voce.padEnd(10)} ${(snr ? `${snr} dB` : "pulito").padEnd(7)} ${okQui}/${CASI.length}`);
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`\nriusciti ${ok}/${tot} (${Math.round((ok / tot) * 100)}%), ${Math.round(msTot / chiamate)} ms per trascrizione (${chiamate})`);
if (errori.length) console.log(`\nsbagliati:\n${errori.join("\n")}`);
process.exit(ok / tot >= soglia ? 0 : 1);
