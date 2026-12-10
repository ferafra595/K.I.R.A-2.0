// Parole accese con una voce in streaming (Qwen): quanto sbagliano mentre la frase arriva a pezzi.
// Riferimento: `allineaParole` sulla frase intera (circa 70 ms dal vero, `parole.ts`). Per ogni parola
// vale la stima che l'HUD aveva quando la parola suonava: l'ultimo pezzo arrivato prima di quel
// momento (la riproduzione parte col primo pezzo). Non suona niente.
// Uso: bun server/prove/parole-flusso.ts <cartella modelli> [voce]   (maggiordomo di base)
import { allineaParole, durataStimata, ParoleInFlusso, stimaParole, voceIn } from "../voce/audio.ts";
import { linguaQwen, Qwen, riferimento, voceCreata, type VoceCreata } from "../voce/qwen.ts";

const modelli = process.argv[2];
if (!modelli) { console.error("uso: bun server/prove/parole-flusso.ts <cartella modelli> [voce]"); process.exit(1); }
const voce = process.argv[3] ?? "maggiordomo";
const FRASI = [
  "Buongiorno, signore.",
  "Sono il suo nuovo assistente.",
  "Mi chiamo Jarvis, ma posso chiamarmi come vuole.",
  "Come vuole chiamarmi?",
  "Sono le quindici e trentadue, signore.",
  "Ho trovato tre ristoranti giapponesi vicino alla stazione: il primo chiude alle dieci, gli altri due a mezzanotte.",
  "Fatto. Ho spostato la riunione a giovedì pomeriggio e ho avvisato Marco.",
  "Il sito è pronto, signore: l'ho aperto nel browser, così può dargli un'occhiata.",
];
const creata = voceCreata(voce);
const q = new Qwen(modelli, creata ? "create" : "voci");
await q.avviato();
const lingua = linguaQwen("it");

let ritmo = 1;
const tot = { vecchia: 0, ritmo: 0, flusso: 0, n: 0 };
for (const testo of FRASI) {
  const t0 = performance.now();
  const arrivi: { quando: number; s: Float32Array }[] = [];
  let rate = 24000;
  for await (const c of q.flusso(testo, creata ? { lingua, riferimento: riferimento(voce as VoceCreata) } : { voce, lingua })) {
    arrivi.push({ quando: (performance.now() - t0) / 1000, s: c.samples }); rate = c.rate;
  }
  const intero = new Float32Array(arrivi.reduce((n, a) => n + a.s.length, 0));
  let o = 0;
  for (const a of arrivi) { intero.set(a.s, o); o += a.s.length; }
  const vero = allineaParole(testo, intero, rate);
  const durata = intero.length / rate;

  // vecchia: stima sulle sillabe, solo all'inizio
  const vecchia = stimaParole(testo, durataStimata(testo));
  // flusso: riallineata a ogni pezzo; la riproduzione parte all'arrivo del primo
  const f = new ParoleInFlusso(testo, rate, durataStimata(testo) * ritmo);
  const stime: { quando: number; p: { t: number }[] }[] = [];
  let suonaDa = arrivi[0]!.quando, coda = 0, buchi = 0;
  arrivi.forEach((a, i) => {
    // posizione della riproduzione (con i buchi se il pezzo arriva tardi)
    const pos = a.quando - suonaDa;
    if (i > 0 && pos > coda) { buchi += pos - coda; coda = pos; }
    coda += a.s.length / rate;
    stime.push({ quando: a.quando - suonaDa, p: f.aggiungi(a.s, i === arrivi.length - 1) });
  });
  const primoPezzo = new ParoleInFlusso(testo, rate, durataStimata(testo) * ritmo).aggiungi(arrivi[0]!.s);
  let e1 = 0, e2 = 0, e3 = 0;
  vero.forEach((v, i) => {
    e1 += Math.abs(vecchia[i]!.t - v.t);
    e2 += Math.abs(primoPezzo[i]!.t - v.t);
    const ora = [...stime].reverse().find((s) => s.quando <= v.t) ?? stime[0]!;
    e3 += Math.abs(ora.p[i]!.t - v.t);
  });
  const n = vero.length;
  console.log(`«${testo.slice(0, 44)}» ${durata.toFixed(1)} s, ${arrivi.length} pezzi, generata in ${arrivi.at(-1)!.quando.toFixed(1)} s${buchi > 0.02 ? `, buchi ${buchi.toFixed(2)} s` : ""}: vecchia ${Math.round((1000 * e1) / n)} ms, col ritmo ${Math.round((1000 * e2) / n)}, a ogni pezzo ${Math.round((1000 * e3) / n)}`);
  tot.vecchia += e1; tot.ritmo += e2; tot.flusso += e3; tot.n += n;
  const v = voceIn(intero, rate);
  if (v) ritmo = 0.6 * ritmo + 0.4 * ((v.a - v.da) / durataStimata(testo));
}
q.chiudi();
const m = (x: number) => Math.round((1000 * x) / tot.n);
console.log(`\nerrore medio (${tot.n} parole, ${voce}): stima vecchia ${m(tot.vecchia)} ms, col ritmo misurato ${m(tot.ritmo)} ms, riallineata a ogni pezzo ${m(tot.flusso)} ms; ritmo finale ${ritmo.toFixed(2)}`);
