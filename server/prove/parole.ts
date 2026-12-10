// Quanto le parole accese nei sottotitoli seguono la voce: stima sulle sillabe contro allineamento
// all'audio (`allineaParole`). Ogni parola è detta da sola dalla voce del sistema e le clip sono
// unite con pause note (corte tra le parole, più lunghe a virgole e punti, silenzio prima e dopo),
// così l'inizio vero di ogni parola si conosce. Solo macOS (say).
// Uso: bun server/prove/parole.ts [voce]   (Alice di base)
import { $ } from "bun";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allineaParole, leggiWav, ricampiona, stimaParole } from "../voce/audio.ts";

const VOCE = process.argv[2] ?? "Alice";
const RATE = 16000;
const FRASI = [
  "Buongiorno, signore. Sono il suo nuovo assistente. Mi chiamo Jarvis, ma posso chiamarmi come vuole. Come vuole chiamarmi?",
  "Sono pronto, signore. Quando le serve, mi chiami: Jarvis.",
  "Ho trovato tre ristoranti giapponesi vicino alla stazione: il primo chiude alle dieci, gli altri due a mezzanotte.",
  "Fatto. Ho spostato la riunione a giovedì pomeriggio e ho avvisato Marco.",
];
const tmp = mkdtempSync(join(tmpdir(), "jarvis-parole-"));
const silenzio = (s: number) => new Float32Array(Math.round(s * RATE));

async function parola(w: string) {
  const f = join(tmp, "p.wav");
  await $`say -v ${VOCE} -o ${f} --data-format=LEI16@16000 ${w.replace(/[,.;:!?]/g, "")}`.quiet();
  const c = leggiWav(await Bun.file(f).arrayBuffer());
  const s = ricampiona(c.samples, c.rate, RATE);
  // say lascia un po' di silenzio prima e dopo: lo togliamo, così l'inizio è la voce
  let a = 0, b = s.length - 1;
  while (a < b && Math.abs(s[a]!) < 0.01) a++;
  while (b > a && Math.abs(s[b]!) < 0.01) b--;
  return s.subarray(a, b + 1);
}

let errStima = 0, errAllinea = 0, n = 0;
for (const testo of FRASI) {
  const parole = testo.split(/\s+/);
  const pezzi: Float32Array[] = [silenzio(0.25)];
  const veri: number[] = [];
  let t = 0.25;
  for (const w of parole) {
    const s = await parola(w);
    veri.push(t);
    pezzi.push(s);
    t += s.length / RATE;
    const pausa = /[.!?]$/.test(w) ? 0.45 : /[,;:]$/.test(w) ? 0.28 : 0.04;
    pezzi.push(silenzio(pausa));
    t += pausa;
  }
  pezzi.push(silenzio(0.35));
  const audio = new Float32Array(pezzi.reduce((x, p) => x + p.length, 0));
  let o = 0;
  for (const p of pezzi) { audio.set(p, o); o += p.length; }
  const durata = audio.length / RATE;
  const stima = stimaParole(testo, durata), allinea = allineaParole(testo, audio, RATE);
  const e1 = veri.map((v, i) => Math.abs(stima[i]!.t - v)), e2 = veri.map((v, i) => Math.abs(allinea[i]!.t - v));
  const media = (e: number[]) => Math.round((1000 * e.reduce((a, b) => a + b, 0)) / e.length);
  console.log(`«${testo.slice(0, 50)}...» ${durata.toFixed(1)} s: stima ${media(e1)} ms, allineate ${media(e2)} ms (peggiore ${Math.round(1000 * Math.max(...e1))} / ${Math.round(1000 * Math.max(...e2))})`);
  errStima += e1.reduce((a, b) => a + b, 0); errAllinea += e2.reduce((a, b) => a + b, 0); n += veri.length;
}
rmSync(tmp, { recursive: true, force: true });
console.log(`\nerrore medio sull'inizio delle parole: stima ${Math.round((1000 * errStima) / n)} ms, allineate ${Math.round((1000 * errAllinea) / n)} ms (${n} parole, voce ${VOCE})`);
