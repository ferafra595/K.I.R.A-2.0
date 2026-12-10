// Whisper e Parakeet a confronto su frasi lunghe dettate (voce Alice di say, solo macOS):
// errori per parola, pulito e con rumore, testo inventato sul solo rumore, e tempi per durata.
// Uso: bun server/prove/dettato.ts <cartella modelli con whisper-turbo e Parakeet v3> [cartelle di Cohere Transcribe...]
// (SALTA=parakeet per lasciare fuori Parakeet; PULITO=0: Cohere parola per parola)
import { $ } from "bun";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cohere, Parakeet, Whisper } from "../nativo/sherpa.ts";
import { normalizza } from "../orecchie/nome.ts";
import { leggiWav, ricampiona } from "../voce/audio.ts";

const M = process.argv[2];
if (!M) { console.error("uso: bun server/prove/dettato.ts <cartella modelli>"); process.exit(2); }

const FRASI = [
  "Scrivi a Marco che la riunione di domani slitta a giovedì pomeriggio.",
  "Cercami un ristorante giapponese vicino alla stazione centrale per stasera.",
  "Prepara il report delle vendite di novembre e confrontalo con quello di ottobre.",
  "Aggiungi il latte, le uova e due pacchi di pasta alla lista della spesa.",
  "Controlla le campagne pubblicitarie di questa settimana e dimmi quale rende di più.",
  "Apri il sito della pizzeria e cambia il prezzo della margherita a otto euro.",
  "Ricordami venerdì mattina di chiamare il commercialista per la dichiarazione.",
  "Riassumi le ultime tre email del cliente e preparami una bozza di risposta gentile.",
  "Che differenza c'è tra un contratto a tempo determinato e uno a progetto?",
  "Leggimi le notizie più importanti di oggi su economia e tecnologia.",
];

// rumore ripetibile: stesso seme per i due modelli
let seme = 7;
const caso = () => { seme = (seme * 1103515245 + 12345) & 0x7fffffff; return seme / 0x7fffffff; };
function rumore(s: Float32Array, snr: number) {
  const pre = 4800, out = new Float32Array(s.length + pre + 8000); out.set(s, pre);
  if (!snr) return out;
  const rms = Math.sqrt(s.reduce((t, x) => t + x * x, 0) / s.length), sig = rms / 10 ** (snr / 20);
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + Math.sqrt(-2 * Math.log(caso() || 1e-9)) * Math.cos(2 * Math.PI * caso()) * sig;
  return out;
}
const f = join(tmpdir(), "jarvis-dettato.wav");
const audio: Float32Array[] = [];
for (const fr of FRASI) {
  await $`say -v Alice -o ${f} --data-format=LEI16@16000 ${fr}`.quiet();
  const c = leggiWav(await Bun.file(f).arrayBuffer());
  audio.push(ricampiona(c.samples, c.rate, 16000));
}
// i numeri scritti in cifre o in lettere valgono uguale: si confrontano le parole senza punteggiatura
function errori(a: string, b: string) {
  const x = normalizza(a).split(" "), y = normalizza(b).split(" ").filter(Boolean);
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)] as number[]);
  for (let j = 1; j <= y.length; j++) d[0]![j] = j;
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
  return { e: d[x.length]![y.length]!, n: x.length };
}

type Trascrittore = { trascrivi(s: Float32Array, r: number): Promise<string> };
const modelli: [string, () => Promise<Trascrittore>][] = [["whisper turbo", () => Whisper.crea(M, "turbo", "it")]];
if (!process.env.SALTA?.includes("parakeet")) modelli.push(["parakeet v3", () => Parakeet.crea(M)]);
for (const dir of process.argv.slice(3)) modelli.push([`cohere ${dir.split("/").filter(Boolean).pop()!.slice(0, 20)}`, () => Cohere.crea(dir, "it", process.env.PULITO !== "0")]);
for (const [nome, crea] of modelli) {
  const t = await crea();
  await t.trascrivi(audio[0]!, 16000); // riscaldamento
  for (const snr of [0, 20, 10]) {
    seme = 7 + snr;
    let e = 0, n = 0, ms = 0;
    const sbagli: string[] = [];
    for (let i = 0; i < FRASI.length; i++) {
      const t0 = performance.now();
      const testo = await t.trascrivi(rumore(audio[i]!, snr), 16000);
      ms += performance.now() - t0;
      const r = errori(FRASI[i]!, testo); e += r.e; n += r.n;
      if (r.e) sbagli.push(`«${testo}»`);
    }
    console.log(`${nome.padEnd(24)} ${(snr ? `${snr} dB` : "pulito").padEnd(7)} errori ${((100 * e) / n).toFixed(1).padStart(4)}%  ${Math.round(ms / FRASI.length)} ms/frase`);
    if (process.env.DETTAGLI) for (const s of sbagli) console.log(`    ${s}`);
  }
  // solo rumore (2 s): la trascrizione giusta è niente
  seme = 3;
  const nulla = new Float32Array(32000).map(() => (caso() - 0.5) * 0.04);
  console.log(`${nome.padEnd(24)} solo rumore: «${await t.trascrivi(nulla, 16000)}»`);
  // tempi per durata: 1 s, 3 s, 8 s di voce
  const tempi: string[] = [];
  for (const sec of [1, 3, 8]) {
    const pezzo = new Float32Array(sec * 16000);
    let k = 0;
    for (const a of audio) for (const x of a) { if (k >= pezzo.length) break; pezzo[k++] = x; }
    const t0 = performance.now();
    await t.trascrivi(pezzo, 16000);
    tempi.push(`${sec} s: ${Math.round(performance.now() - t0)} ms`);
  }
  console.log(`${nome.padEnd(24)} tempi ${tempi.join(", ")}`);
}
process.exit(0);
