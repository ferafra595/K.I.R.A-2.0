// Agenda: abitudini (ogni giorno, o certi giorni, a un'ora), promemoria (una volta) e
// intervalli (ogni N minuti, magari solo in certe ore e certi giorni).
// Le crea il capo quando l'utente le chiede ("ogni sera alle sette riassumimi la giornata",
// "ricordami alle cinque di chiamare il dentista"). Stanno in .jarvis/agenda.json.
//
// Due modi: "di" Jarvis dice solo il testo (un promemoria non ha bisogno dell'agente);
// "fai" lo passa al capo come un comando e dice il risultato.
// Se il computer dormiva, quello che è passato da più di 30 minuti non parte più; un
// intervallo saltato parte una volta sola, appena può.
//
// Un impegno "fai" può andare a un membro di una squadra invece che al capo ("ogni 10 minuti Ada
// controlla WhatsApp"): parte quando quel membro è libero, senza aspettare Jarvis.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export interface Impegno {
  id: string;
  tipo: "abitudine" | "promemoria" | "intervallo";
  azione: "di" | "fai";
  testo: string;
  /** abitudine: "HH:MM" */
  ora?: string;
  /** abitudine: giorni della settimana, 0 = domenica; vuoto = tutti */
  giorni?: number[];
  /** promemoria: data e ora locali "AAAA-MM-GGTHH:MM" */
  quando?: string;
  /** abitudine: l'ultimo giorno in cui è partita */
  ultimo?: string;
  /** intervallo: ogni quanti minuti */
  ogni?: number;
  /** intervallo: solo tra queste ore ("HH:MM"; anche a cavallo della mezzanotte) */
  dalle?: string;
  alle?: string;
  /** intervallo: quando è partito l'ultima volta (ms) */
  ultimaVolta?: number;
  /** a chi va un "fai": un membro di una squadra (nomi come li conosce Squadre); senza, il capo */
  squadra?: string;
  membro?: string;
}

const OGNI_MIN = 5, OGNI_MAX = 24 * 60;

const RITARDO_MAX = 30 * 60_000;
const NOMI_GIORNI = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

const g = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

function ora(v: unknown): string | null {
  const m = typeof v === "string" ? v.trim().match(/^(\d{1,2})[:.](\d{2})$/) : null;
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? `${String(h).padStart(2, "0")}:${m[2]}` : null;
}

/** "2026-12-08T17:00" (anche con lo spazio o i secondi) in ora locale. */
function quando(v: unknown): Date | null {
  const m = typeof v === "string" ? v.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2})[:.](\d{2})/) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) || d.getDate() !== Number(m[3]) ? null : d;
}

const leggibile = (d: Date) => `${NOMI_GIORNI[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1} alle ${hm(d)}`;

export function descrivi(i: Impegno): string {
  const chi = i.membro ? `${i.membro} (squadra ${i.squadra}) fa` : "faccio";
  const cosa = i.azione === "di" ? `ti dico: "${i.testo}"` : `${chi}: "${i.testo}"`;
  if (i.tipo === "promemoria") return `[${i.id}] ${leggibile(quando(i.quando)!)} ${cosa}`;
  const giorni = !i.giorni?.length || i.giorni.length === 7 ? "ogni giorno" : i.giorni.map((x) => NOMI_GIORNI[x]).join(", ");
  if (i.tipo === "intervallo") {
    const ogni = i.ogni! % 60 === 0 ? (i.ogni === 60 ? "ogni ora" : `ogni ${i.ogni! / 60} ore`) : `ogni ${i.ogni} minuti`;
    const ore = i.dalle && i.alle ? ` dalle ${i.dalle} alle ${i.alle}` : "";
    return `[${i.id}] ${ogni}${ore}${giorni === "ogni giorno" ? "" : `, ${giorni}`} ${cosa}`;
  }
  return `[${i.id}] ${giorni} alle ${i.ora} ${cosa}`;
}

/** "HH:MM" dentro la finestra dalle..alle (a cavallo della mezzanotte se alle < dalle). */
function inFinestra(t: string, dalle?: string, alle?: string) {
  if (!dalle || !alle || dalle === alle) return true;
  return dalle < alle ? t >= dalle && t < alle : t >= dalle || t < alle;
}

export class Agenda {
  private lista: Impegno[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private file: string, private ora: () => Date = () => new Date()) {
    try { if (existsSync(file)) this.lista = (JSON.parse(readFileSync(file, "utf8")) as Impegno[]).filter((i) => i && i.id && i.testo); } catch { this.lista = []; }
  }

  private salva() { writeFileSync(this.file, JSON.stringify(this.lista, null, 2)); }

  elenco(): Impegno[] { return [...this.lista]; }

  testoElenco(): string {
    if (!this.lista.length) return "L'agenda è vuota.";
    return `Adesso è ${leggibile(this.ora())}.\n${this.lista.map(descrivi).join("\n")}`;
  }

  aggiungi(a: Record<string, unknown>): string {
    const testo = typeof a.testo === "string" ? a.testo.replace(/\s+/g, " ").trim().slice(0, 500) : "";
    if (!testo) throw new Error("serve il testo");
    const azione = a.azione === "fai" ? "fai" : "di";
    const membro = typeof a.membro === "string" && a.membro.trim() ? a.membro.trim().slice(0, 60) : undefined;
    const squadra = typeof a.squadra === "string" && a.squadra.trim() ? a.squadra.trim().slice(0, 60) : undefined;
    if (membro && !squadra) throw new Error("con il membro serve anche la squadra");
    if (membro && azione !== "fai") throw new Error("a un membro si dà un compito: azione 'fai'");
    const a_chi = membro ? { squadra, membro } : {};
    if (this.lista.length >= 50) throw new Error("l'agenda è piena (50): togli qualcosa prima");
    const id = Math.random().toString(36).slice(2, 7);
    let i: Impegno;
    if (a.tipo === "promemoria") {
      const d = quando(a.quando);
      if (!d) throw new Error("quando: data e ora locali come AAAA-MM-GGTHH:MM");
      if (d.getTime() < this.ora().getTime() - 60_000) throw new Error(`è già passato: adesso è ${leggibile(this.ora())}`);
      i = { id, tipo: "promemoria", azione, testo, quando: `${g(d)}T${hm(d)}`, ...a_chi };
    } else if (a.tipo === "intervallo") {
      const ogni = Math.round(Number(a.ogni));
      if (!Number.isFinite(ogni) || ogni < OGNI_MIN || ogni > OGNI_MAX) throw new Error(`ogni: minuti, da ${OGNI_MIN} a ${OGNI_MAX}`);
      const dalle = a.dalle === undefined || a.dalle === "" ? undefined : ora(a.dalle);
      const alle = a.alle === undefined || a.alle === "" ? undefined : ora(a.alle);
      if (dalle === null || alle === null || (!dalle !== !alle)) throw new Error("dalle e alle: tutte e due, HH:MM");
      const giorni = Array.isArray(a.giorni) ? [...new Set(a.giorni.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
      // la prima volta parte subito (se è nella finestra)
      i = { id, tipo: "intervallo", azione, testo, ogni, ...(dalle ? { dalle, alle: alle! } : {}), giorni, ...a_chi };
    } else {
      const o = ora(a.ora);
      if (!o) throw new Error("ora: HH:MM");
      const giorni = Array.isArray(a.giorni) ? [...new Set(a.giorni.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
      // creata dopo l'ora di oggi: parte da domani
      const adesso = this.ora();
      i = { id, tipo: "abitudine", azione, testo, ora: o, giorni, ...(hm(adesso) >= o ? { ultimo: g(adesso) } : {}), ...a_chi };
    }
    this.lista.push(i);
    this.salva();
    return `Fatto: ${descrivi(i)}`;
  }

  togli(id: string): string {
    const i = this.lista.find((x) => x.id === id.replace(/[[\]]/g, "").trim());
    if (!i) throw new Error(`nessun impegno ${id}. ${this.testoElenco()}`);
    this.lista = this.lista.filter((x) => x !== i);
    this.salva();
    return `Tolto: ${descrivi(i)}`;
  }

  /**
   * Quello che deve partire adesso. `pronto` falso (Jarvis, o il membro, sta lavorando):
   * si riprova al giro dopo, finché non sono passati 30 minuti; un intervallo aspetta e basta.
   */
  scadute(pronto: boolean | ((i: Impegno) => boolean)): Impegno[] {
    const adesso = this.ora();
    const oggi = g(adesso);
    const out: Impegno[] = [];
    let cambiato = false;
    const puo = (i: Impegno) => (typeof pronto === "function" ? pronto(i) : pronto);
    for (const i of [...this.lista]) {
      if (i.tipo === "intervallo") {
        if (i.giorni?.length && !i.giorni.includes(adesso.getDay())) continue;
        if (!inFinestra(hm(adesso), i.dalle, i.alle)) continue;
        if (i.ultimaVolta !== undefined && adesso.getTime() - i.ultimaVolta < i.ogni! * 60_000 - 1000) continue;
        if (!puo(i)) continue;
        i.ultimaVolta = adesso.getTime();
        out.push(i);
        cambiato = true;
        continue;
      }
      let quandoParte: Date;
      if (i.tipo === "promemoria") quandoParte = quando(i.quando)!;
      else {
        if (i.ultimo === oggi || (i.giorni?.length && !i.giorni.includes(adesso.getDay()))) continue;
        const [h, m] = i.ora!.split(":").map(Number);
        quandoParte = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate(), h!, m!);
      }
      const ritardo = adesso.getTime() - quandoParte.getTime();
      if (ritardo < 0) continue;
      const troppoTardi = ritardo > RITARDO_MAX;
      if (!troppoTardi && !puo(i)) continue;
      if (!troppoTardi) out.push(i);
      if (i.tipo === "promemoria") this.lista = this.lista.filter((x) => x !== i);
      else i.ultimo = oggi;
      cambiato = true;
    }
    if (cambiato) this.salva();
    return out;
  }

  /** Il prossimo impegno di oggi (abitudine o promemoria, non gli intervalli): "alle 15:30: ...". */
  prossimo(): string | undefined {
    const adesso = this.ora();
    const oggi = g(adesso);
    const ora = hm(adesso);
    const candidati: { ora: string; testo: string }[] = [];
    for (const i of this.lista) {
      if (i.tipo === "abitudine") {
        if (i.ultimo === oggi || (i.giorni?.length && !i.giorni.includes(adesso.getDay())) || !i.ora || i.ora <= ora) continue;
        candidati.push({ ora: i.ora, testo: i.testo });
      } else if (i.tipo === "promemoria" && i.quando?.startsWith(oggi)) {
        const o = i.quando.slice(11, 16);
        if (o > ora) candidati.push({ ora: o, testo: i.testo });
      }
    }
    candidati.sort((a, b) => a.ora.localeCompare(b.ora));
    const c = candidati[0];
    if (!c) return undefined;
    const t = c.testo.replace(/\s+/g, " ").trim();
    return `alle ${c.ora}, ${t.length > 90 ? `${t.slice(0, t.lastIndexOf(" ", 90))}…` : t.replace(/[.!?]+$/, "")}`;
  }

  /** Gli impegni di domani, in ordine di ora: abitudini del giorno, promemoria con quella data, intervalli. */
  domani(): string[] {
    const d = new Date(this.ora().getTime() + 86400_000);
    const giorno = g(d);
    const righe: { ora: string; testo: string }[] = [];
    const breve = (t: string) => { const x = t.replace(/\s+/g, " ").trim(); return x.length > 120 ? `${x.slice(0, x.lastIndexOf(" ", 120))}…` : x; };
    const chi = (i: Impegno) => (i.membro ? ` (${i.membro})` : "");
    for (const i of this.lista) {
      const oggiVale = !i.giorni?.length || i.giorni.includes(d.getDay());
      if (i.tipo === "abitudine" && i.ora && oggiVale) righe.push({ ora: i.ora, testo: `${i.ora} ${breve(i.testo)}${chi(i)}` });
      else if (i.tipo === "promemoria" && i.quando?.startsWith(giorno)) righe.push({ ora: i.quando.slice(11, 16), testo: `${i.quando.slice(11, 16)} ${breve(i.testo)}${chi(i)}` });
      else if (i.tipo === "intervallo" && oggiVale) {
        const ogni = i.ogni! % 60 === 0 ? (i.ogni === 60 ? "ogni ora" : `ogni ${i.ogni! / 60} ore`) : `ogni ${i.ogni} minuti`;
        righe.push({ ora: i.dalle ?? "00:00", testo: `${ogni}${i.dalle && i.alle ? ` dalle ${i.dalle} alle ${i.alle}` : ""}: ${breve(i.testo)}${chi(i)}` });
      }
    }
    return righe.sort((a, b) => a.ora.localeCompare(b.ora)).map((r) => r.testo);
  }

  /** Controlla ogni 20 secondi. */
  avvia(pronto: (i: Impegno) => boolean, parti: (i: Impegno) => void) {
    this.timer ??= setInterval(() => { for (const i of this.scadute(pronto)) parti(i); }, 20_000);
  }

  /** Toglie gli impegni dei membri che non ci sono più. */
  pulisci(esiste: (squadra: string, membro: string) => boolean): Impegno[] {
    const via = this.lista.filter((i) => i.membro && !esiste(i.squadra!, i.membro));
    if (!via.length) return [];
    this.lista = this.lista.filter((i) => !via.includes(i));
    this.salva();
    return via;
  }

  ferma() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}

/** "lunedì 8 dicembre 2026, 19:06": per il contesto del capo, che deve sapere che ore sono. */
export function adesso(d = new Date()) {
  return `${NOMI_GIORNI[d.getDay()]} ${d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" })}, ${hm(d)} (${g(d)}T${hm(d)})`;
}
