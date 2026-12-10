// Memoria che si richiama da sola, e diario delle conversazioni.
//
// Richiamo: prima di ogni comando Jarvis cerca in memoria/ e in procedure/ quello che c'entra
// (parole in comune, senza modelli né rete) e lo mette davanti al prompt del capo, così
// l'agente non deve ricordarsi di guardare l'indice. Con poca memoria passa tutto.
//
// Diario: ogni comando e ogni risposta detta, per giorno, in .jarvis/diario/<data>.jsonl
// (30 giorni). Il capo lo legge con lo strumento `diario` ("cosa abbiamo fatto ieri?"),
// e un'abitudine serale può farne il riassunto.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { elencoProcedure } from "./procedure.ts";

const VUOTE = new Set(("il lo la i gli le un una uno di da in con su per tra fra a e o ma se che chi cosa come quando dove perché " +
  "del dello della dei degli delle al allo alla ai agli alle dal dalla dai nel nella nei sul sulla sui mi ti si ci vi ne " +
  "è sono sei siamo era ho hai ha abbiamo hanno fa fai fare questo questa quello quella mio mia tuo tua suo sua più non " +
  "anche poi già ancora molto tutto tutti oggi ieri domani signore jarvis dimmi fammi puoi vorrei voglio grazie " +
  "the a an of to in on for and or is are was be it this that with my your").split(" "));

/** Le radici delle parole che contano: minuscole, senza accenti, le prime 5 lettere. */
export function radici(testo: string): Set<string> {
  const parole = testo.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[a-z0-9]+/g) ?? [];
  return new Set(parole.filter((p) => p.length >= 3 && !VUOTE.has(p)).map((p) => (/^\d+$/.test(p) ? p : p.slice(0, 5))));
}

interface Voce { tipo: "ricordo" | "procedura"; testo: string; radici: Set<string> }

function voci(cartella: string): Voce[] {
  const out: Voce[] = [];
  const mem = join(cartella, "memoria");
  if (existsSync(mem)) {
    for (const f of readdirSync(mem).filter((f) => f.endsWith(".md") && f !== "INDICE.md").sort()) {
      const t = readFileSync(join(mem, f), "utf8").replace(/\s+/g, " ").trim().slice(0, 400);
      if (t) out.push({ tipo: "ricordo", testo: t, radici: radici(t) });
    }
  }
  for (const p of elencoProcedure(cartella)) {
    const t = `${p.titolo} (procedure/${p.nome}.md): ${p.descrizione}`;
    out.push({ tipo: "procedura", testo: t, radici: radici(`${p.titolo} ${p.descrizione}`) });
  }
  return out;
}

/** Sotto questa misura la memoria passa tutta: costa poco e non si perde niente. */
const TUTTO_SOTTO = 1500;

/**
 * Il contesto da mettere davanti al comando: i ricordi e le procedure che c'entrano.
 * Vuoto se non c'è niente.
 */
export function richiamo(cartella: string, comando: string, extra: string[] = [], max = 6): string {
  const tutte = voci(cartella);
  let scelte: Voce[];
  if (tutte.reduce((n, v) => n + v.testo.length, 0) <= TUTTO_SOTTO) scelte = tutte;
  else {
    const r = radici(comando);
    scelte = tutte
      .map((v, i) => ({ v, i, punti: [...v.radici].filter((x) => r.has(x)).length }))
      .filter((x) => x.punti > 0)
      // a parità, i più recenti (i file hanno la data davanti)
      .sort((a, b) => b.punti - a.punti || b.i - a.i)
      .slice(0, max)
      .map((x) => x.v);
  }
  if (!scelte.length && !extra.length) return "";
  return [
    "<contesto di Jarvis: ricordi e procedure che forse c'entrano con la richiesta; usali se servono, non leggerli ad alta voce>",
    ...extra.map((e) => `- ${e}`),
    ...scelte.map((v) => `- ${v.tipo}: ${v.testo}`),
    "</contesto>",
  ].join("\n");
}

export interface RigaDiario { ora: string; chi: "utente" | "jarvis" | "operaio" | "agenda"; testo: string }

const GIORNI_DIARIO = 30;
const giorno = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export class Diario {
  private pulito = "";
  constructor(private dir: string) {}

  annota(chi: RigaDiario["chi"], testo: string, quando = new Date()) {
    const t = testo.replace(/\s+/g, " ").trim().slice(0, 2000);
    if (!t) return;
    mkdirSync(this.dir, { recursive: true });
    const g = giorno(quando);
    const riga: RigaDiario = { ora: `${String(quando.getHours()).padStart(2, "0")}:${String(quando.getMinutes()).padStart(2, "0")}`, chi, testo: t };
    appendFileSync(join(this.dir, `${g}.jsonl`), JSON.stringify(riga) + "\n");
    if (this.pulito !== g) { this.pulito = g; this.pulisci(quando); }
  }

  private pulisci(oggi: Date) {
    const limite = giorno(new Date(oggi.getTime() - GIORNI_DIARIO * 86400_000));
    for (const f of readdirSync(this.dir)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) < limite) rmSync(join(this.dir, f), { force: true });
  }

  /** "oggi", "ieri" o una data AAAA-MM-GG. */
  leggi(quale = "oggi", oggi = new Date()): { giorno: string; righe: RigaDiario[] } {
    const g = quale === "oggi" ? giorno(oggi) : quale === "ieri" ? giorno(new Date(oggi.getTime() - 86400_000)) : quale;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g)) throw new Error("giorno: oggi, ieri o AAAA-MM-GG");
    const f = join(this.dir, `${g}.jsonl`);
    if (!existsSync(f)) return { giorno: g, righe: [] };
    const righe = readFileSync(f, "utf8").split("\n").filter(Boolean).flatMap((r) => { try { return [JSON.parse(r) as RigaDiario]; } catch { return []; } });
    return { giorno: g, righe };
  }

  /** Il giorno come testo per il capo, al massimo `max` caratteri (le ultime righe). */
  testo(quale = "oggi", max = 12_000, oggi = new Date()): string {
    const { giorno: g, righe } = this.leggi(quale, oggi);
    if (!righe.length) return `Niente nel diario del ${g}.`;
    const nomi = { utente: "Utente", jarvis: "Jarvis", operaio: "Operaio", agenda: "Agenda" };
    const out: string[] = [];
    let n = 0;
    for (const r of [...righe].reverse()) {
      const l = `${r.ora} ${nomi[r.chi]}: ${r.testo}`;
      if (n + l.length > max) break;
      out.unshift(l);
      n += l.length + 1;
    }
    return `Diario del ${g}${out.length < righe.length ? " (solo le ultime righe)" : ""}:\n${out.join("\n")}`;
  }
}
