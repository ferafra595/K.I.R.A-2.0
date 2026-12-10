// Voci in streaming: la stessa frase arriva a pezzi. Il primo pezzo porta testo e parole stimate;
// gli altri hanno `segue` e allungano la frase che sta suonando. L'ultimo corregge i tempi delle parole.
import type { Messaggio } from "./tipi.ts";

type Frase = Extract<Messaggio, { t: "frase" }>;

/** Attacca il pezzo `s` (che parte a `inizioS`) alla frase `f` partita a `inizio`. */
export function estendi(f: Frase, inizio: number, s: Frase, inizioS: number) {
  const fps = f.analisi.fps;
  // se il pezzo arriva in ritardo, il buco resta in silenzio
  const buco = Math.max(0, Math.round(((inizioS - inizio) / 1000) * fps) - f.analisi.v.length);
  for (let i = 0; i < buco; i++) { f.analisi.v.push(0); f.analisi.b.push([0, 0, 0]); }
  f.analisi.v.push(...s.analisi.v);
  f.analisi.b.push(...s.analisi.b);
  f.durata = Math.max(f.durata, Math.round(inizioS - inizio) + s.durata);
  if (s.parole.length === f.parole.length) f.parole.forEach((p, i) => { p.t = s.parole[i]!.t; });
}
