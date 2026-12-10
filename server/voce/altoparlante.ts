// Altoparlante nel server (PvSpeaker): la voce suona anche senza finestre aperte,
// e il server sa sempre quando Jarvis sta parlando (eco, interruzioni).
// All'HUD manda, per ogni frase, il testo, i tempi delle parole e l'analisi (volume + 3 bande a 60 fps)
// con il ritardo a cui partirà davvero: la pagina la riproduce sul suo orologio.
import { EventEmitter } from "node:events";
import { caricaPvSpeaker } from "../nativo/pv.ts";
import { voceIO } from "../nativo/voceio.ts";
import { invia } from "../bus.ts";
import { aInt16, allineaParole, analizza, ricampiona, type Clip } from "./audio.ts";

const RATE = 24000;
/** JARVIS_MUTO=1: tutto come al solito (frasi, tempi, HUD), ma niente audio. Per le prove. */
const MUTO = process.env.JARVIS_MUTO === "1";
const BUFFER_SECONDI = 30;

type Eventi = { inizio: []; fine: [] };
export const altoparlante = new EventEmitter<Eventi>();

let pv: ReturnType<typeof caricaPvSpeaker> | null = null;
let handle: unknown = null;
let fineLinea = 0;        // quando finisce (ms, orologio locale) l'ultimo audio scritto
let timerFine: ReturnType<typeof setTimeout> | null = null;
let attivo = false;
let generazione = 0;      // cambia a ogni interruzione: le scritture vecchie si fermano

function apri() {
  pv ??= caricaPvSpeaker();
  const r = pv.init(RATE, 16, BUFFER_SECONDI, -1);
  if (r.status !== 0) throw new Error(`altoparlante: init fallito (stato ${r.status})`);
  handle = r.handle;
  const st = pv.start(handle);
  if (st !== 0) throw new Error(`altoparlante: start fallito (stato ${st})`);
}

export function parlando() { return attivo; }

// Quando la voce è suonata davvero (orologio performance.now): serve a riconoscere l'eco
// in base al momento in cui l'audio è stato registrato, non a quando Whisper ha finito.
const suonato: { da: number; a: number }[] = [];
/** Coda dopo ogni frase: riverbero della stanza e ritardo dell'uscita audio. */
const CODA_ECO_MS = 400;

/** Segna un intervallo in cui Jarvis parla (esportata per i test). */
export function registraSuonato(da: number, a: number) {
  suonato.push({ da, a });
  while (suonato.length && suonato[0]!.a < performance.now() - 60000) suonato.shift();
}

/** Frazione di [da, a] (ms, performance.now) che cade mentre Jarvis parlava. */
export function sovrapposizione(da: number, a: number) {
  if (!(a > da)) return 0;
  let dentro = 0;
  for (const i of suonato) dentro += Math.max(0, Math.min(a, i.a + CODA_ECO_MS) - Math.max(da, i.da));
  return Math.min(1, dentro / (a - da));
}

/**
 * Mette in coda una clip; restituisce quando finirà di suonare (ms, orologio locale).
 * Voci in streaming: il primo pezzo porta `parole` stimate, gli altri hanno `segue` (e l'ultimo, vuoto, le parole giuste).
 */

/**
 * Quando partirebbe adesso una clip messa in coda (ms, performance.now): dopo quello che suona già,
 * o subito più la latenza dell'uscita (con quella l'HUD accende le parole quando si sentono).
 */
export function prossimoInizio(ora = performance.now()) {
  const io = MUTO ? null : voceIO();
  return Math.max(ora + 30 + (io?.latenza ?? 0) * 1000, fineLinea);
}

export async function suona(clip: Clip, testo: string, opz: { segue?: boolean; parole?: { w: string; t: number }[] } = {}) {
  // su macOS la voce passa da jarvis-audio: è lo stesso motore del microfono, così l'eco si toglie
  const io = MUTO ? null : voceIO();
  if (!io && !handle && !MUTO) apri();
  const mia = generazione;
  const s = ricampiona(clip.samples, clip.rate, RATE);
  const durata = s.length / RATE;
  const ora = performance.now();
  const inizio = prossimoInizio(ora);
  fineLinea = inizio + durata * 1000;
  registraSuonato(inizio, fineLinea);

  invia({
    t: "frase",
    testo: opz.segue ? "" : testo,
    ritardo: Math.round(inizio - ora),
    durata: Math.round(durata * 1000),
    parole: (opz.parole ?? (opz.segue ? [] : clip.parole ?? allineaParole(testo, clip.samples, clip.rate))).map((p) => ({ w: p.w, t: Math.round(p.t * 1000) })),
    analisi: analizza(clip.samples, clip.rate),
    ...(opz.segue ? { segue: true } : {}),
  });
  if (!attivo) { attivo = true; altoparlante.emit("inizio"); }
  if (timerFine) clearTimeout(timerFine);
  timerFine = setTimeout(() => { attivo = false; altoparlante.emit("fine"); }, fineLinea - ora + 150);

  const pcm = aInt16(s);
  if (!pcm.length || MUTO) return fineLinea;
  if (io) { io.suona(pcm); return fineLinea; }
  // scrive a pezzi quando c'è posto nel buffer
  let off = 0;
  while (off < pcm.length && mia === generazione) {
    const pezzo = pcm.slice(off, off + RATE);
    const r = pv!.write(handle, 16, pezzo.buffer);
    if (r.status !== 0) throw new Error(`altoparlante: scrittura fallita (stato ${r.status})`);
    off += r.written_length;
    if (r.written_length < pezzo.length) await Bun.sleep(100);
  }
  return fineLinea;
}

/** Zitto subito: svuota il buffer riaprendo il dispositivo. */
export function interrompi() {
  generazione++;
  const ora = performance.now();
  for (const i of suonato) if (i.a > ora) i.a = Math.max(i.da, ora);
  if (!MUTO) voceIO()?.zitto();
  if (handle && pv) { pv.stop(handle); pv.delete(handle); handle = null; }
  fineLinea = 0;
  if (timerFine) clearTimeout(timerFine);
  invia({ t: "zitto" });
  if (attivo) { attivo = false; altoparlante.emit("fine"); }
}
