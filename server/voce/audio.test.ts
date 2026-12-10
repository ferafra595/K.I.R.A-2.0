// Tempi delle parole allineati all'audio: silenzio prima, pause alla punteggiatura, sillabe nel parlato.
import { expect, test } from "bun:test";
import { allineaParole, ParoleInFlusso, stimaParole, voceIn } from "./audio.ts";

const RATE = 16000;
/** Una "parola" finta: un tono lungo 0,15 s per sillaba; il resto silenzio. */
function clip(pezzi: ({ tono: number } | { zitto: number })[]) {
  const n = pezzi.reduce((t, p) => t + Math.round(("tono" in p ? p.tono : p.zitto) * RATE), 0);
  const s = new Float32Array(n);
  let o = 0;
  for (const p of pezzi) {
    const k = Math.round(("tono" in p ? p.tono : p.zitto) * RATE);
    if ("tono" in p) for (let i = 0; i < k; i++) s[o + i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE);
    o += k;
  }
  return s;
}

test("allinea le parole alla voce: silenzio iniziale e pause alla punteggiatura", () => {
  // "uno due, tre quattro." = 2 + 1 + 1 + 2 sillabe
  const s = clip([{ zitto: 0.4 }, { tono: 0.3 }, { tono: 0.15 }, { zitto: 0.5 }, { tono: 0.15 }, { tono: 0.3 }, { zitto: 0.6 }]);
  const veri = [0.4, 0.7, 1.35, 1.5];
  const allineate = allineaParole("uno due, tre quattro.", s, RATE);
  allineate.forEach((p, i) => expect(Math.abs(p.t - veri[i]!)).toBeLessThan(0.03));
  // la stima sulle sole sillabe ignora il silenzio iniziale e la pausa
  const stima = stimaParole("uno due, tre quattro.", s.length / RATE);
  expect(Math.abs(stima[0]!.t - veri[0]!)).toBeGreaterThan(0.3);
});

test("una virgola senza pausa non sposta le parole dopo", () => {
  const s = clip([{ zitto: 0.2 }, { tono: 0.3 }, { tono: 0.15 }, { tono: 0.15 }, { zitto: 0.3 }]);
  const p = allineaParole("uno, tre due", s, RATE);
  expect(p.map((x) => Math.round(x.t * 100) / 100)).toEqual([0.2, 0.5, 0.65]);
});

test("senza voce torna alla stima", () => {
  expect(allineaParole("ciao a tutti", new Float32Array(RATE), RATE)).toEqual(stimaParole("ciao a tutti", 1));
});

test("in streaming: il silenzio iniziale e la pausa già arrivati contano subito, a frase finita come allineaParole", () => {
  const s = clip([{ zitto: 0.4 }, { tono: 0.3 }, { tono: 0.15 }, { zitto: 0.5 }, { tono: 0.15 }, { tono: 0.3 }, { zitto: 0.6 }]);
  const testo = "uno due, tre quattro.";
  // il ritmo previsto è sbagliato apposta (il doppio): conta quello che è arrivato
  const f = new ParoleInFlusso(testo, RATE, 1.8);
  const primo = f.aggiungi(s.subarray(0, Math.round(0.6 * RATE)));
  expect(Math.abs(primo[0]!.t - 0.4)).toBeLessThan(0.03);
  const meta = f.aggiungi(s.subarray(Math.round(0.6 * RATE), Math.round(1.45 * RATE)));
  // la pausa dopo la virgola è arrivata: "tre" parte dopo di lei
  expect(Math.abs(meta[2]!.t - 1.35)).toBeLessThan(0.05);
  const fine = f.aggiungi(s.subarray(Math.round(1.45 * RATE)), true);
  expect(fine).toEqual(allineaParole(testo, s, RATE));
});

test("voceIn trova dove c'è voce", () => {
  const v = voceIn(clip([{ zitto: 0.4 }, { tono: 0.45 }, { zitto: 0.3 }]), RATE)!;
  expect(Math.abs(v.da - 0.4)).toBeLessThan(0.02);
  expect(Math.abs(v.a - 0.85)).toBeLessThan(0.02);
  expect(voceIn(new Float32Array(RATE), RATE)).toBeNull();
});
