// Consumi: quanto lavorano gli agenti di Jarvis, e quanto resta dell'abbonamento.
// Gli agenti lo dicono da soli via ACP: token di ogni turno, costo della sessione ai prezzi delle
// API (con l'abbonamento non si paga, ma dà la misura) e, per Claude e Codex, la percentuale
// usata delle finestre dell'abbonamento (5 ore, settimana) con l'ora in cui si azzerano.
// Jarvis non legge credenziali e non chiama nessun servizio per saperlo.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Consumo, Limite } from "./acp.ts";
import type { Cervello } from "./agenti.ts";
import type { InfoConsumi } from "./protocollo.ts";

interface Conto { turni: number; token: number; costo: number }
interface Giorno { data: string; cervelli: Record<string, Conto>; chi: Record<string, Conto> }
interface Dati { giorni: Giorno[]; limiti: Record<string, { limiti: Limite[]; quando: number }> }

const GIORNI = 30;
const vuoto = (): Conto => ({ turni: 0, token: 0, costo: 0 });
const oggi = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export class Consumi {
  private d: Dati = { giorni: [], limiti: {} };
  /** ultimo costo cumulato di ogni sessione: si somma solo la differenza */
  private costi = new Map<string, number>();
  private salva: ReturnType<typeof setTimeout> | null = null;

  constructor(private file: string, private cambiati: (i: InfoConsumi) => void, private cervello: () => Cervello) {
    try { if (existsSync(file)) this.d = { giorni: [], limiti: {}, ...JSON.parse(readFileSync(file, "utf8")) }; } catch { /* file rotto: si riparte */ }
  }

  /** Callback da dare a un Agente: `chi` è come comparirà nei conti ("capo", "Ada · vendite"). */
  per(chi: string) { return (c: Consumo) => this.registra(chi, c); }

  registra(chi: string, c: Consumo, quando = new Date()) {
    const g = this.giorno(oggi(quando));
    const conti = [g.cervelli[c.cervello] ??= vuoto(), g.chi[chi] ??= vuoto()];
    if (c.token) for (const x of conti) { x.turni++; x.token += c.token.totale; }
    if (typeof c.costoSessione === "number") {
      const prima = this.costi.get(c.sessione) ?? 0;
      const delta = c.costoSessione >= prima ? c.costoSessione - prima : c.costoSessione; // sessione nuova con lo stesso id
      this.costi.set(c.sessione, c.costoSessione);
      for (const x of conti) x.costo += delta;
    }
    if (c.limiti?.length) {
      const vecchi = this.d.limiti[c.cervello]?.limiti ?? [];
      // Claude a volte manda solo la finestra che conta adesso: le altre restano quelle di prima
      const tutti = [...c.limiti, ...vecchi.filter((v) => !c.limiti!.some((n) => n.finestra === v.finestra))];
      this.d.limiti[c.cervello] = { limiti: tutti, quando: quando.getTime() };
    }
    this.aggiorna();
  }

  private giorno(data: string): Giorno {
    let g = this.d.giorni.find((x) => x.data === data);
    if (!g) {
      g = { data, cervelli: {}, chi: {} };
      this.d.giorni.push(g);
      this.d.giorni = this.d.giorni.sort((a, b) => a.data.localeCompare(b.data)).slice(-GIORNI);
    }
    return g;
  }

  private aggiorna() {
    this.cambiati(this.info());
    if (this.salva) return;
    this.salva = setTimeout(() => {
      this.salva = null;
      try { writeFileSync(this.file, JSON.stringify(this.d, null, 2)); } catch { /* non grave */ }
    }, 2000);
  }

  info(ora = Date.now()): InfoConsumi {
    const totale = (g: Giorno | undefined) => Object.values(g?.cervelli ?? {}).reduce((t, x) => ({ turni: t.turni + x.turni, token: t.token + x.token, costo: t.costo + x.costo }), vuoto());
    const g = this.d.giorni.find((x) => x.data === oggi(new Date(ora)));
    const settimana = this.d.giorni.filter((x) => ora - new Date(`${x.data}T12:00:00`).getTime() < 7 * 86_400_000);
    const c = this.cervello();
    const lim = this.d.limiti[c];
    return {
      cervello: c,
      oggi: totale(g),
      settimana: settimana.map(totale).reduce((t, x) => ({ turni: t.turni + x.turni, token: t.token + x.token, costo: t.costo + x.costo }), vuoto()),
      // i limiti di un'ora fa non dicono più niente se la finestra nel frattempo si è azzerata
      limiti: (lim?.limiti ?? []).filter((l) => !l.azzera || l.azzera > ora).map((l) => ({ ...l, quando: lim!.quando })),
      chi: Object.entries(g?.chi ?? {}).sort(([, a], [, b]) => b.token - a.token).map(([nome, x]) => ({ nome, ...x })),
      giorni: this.d.giorni.slice(-7).map((x) => ({ data: x.data, ...totale(x) })),
    };
  }

  /** Per il capo (strumento consumi) e per la voce. */
  testo(ora = Date.now()): string {
    const i = this.info(ora);
    const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} milioni` : n >= 1000 ? `${Math.round(n / 1000)} mila` : String(n));
    const righe: string[] = [];
    if (i.limiti.length) {
      righe.push(`Abbonamento ${i.cervello}: ${i.limiti.map((l) => `${l.finestra} ${Math.round(l.uso * 100)}% usato${l.azzera ? `, si azzera ${new Date(l.azzera).toLocaleString("it-IT", { weekday: "long", hour: "2-digit", minute: "2-digit" })}` : ""}`).join("; ")}.`);
    } else {
      righe.push(`Per ${i.cervello} l'agente non manda la percentuale dell'abbonamento: ci sono solo token e costo.`);
    }
    righe.push(`Oggi: ${i.oggi.turni} turni, ${k(i.oggi.token)} token${i.oggi.costo ? `, ${i.oggi.costo.toFixed(2)} dollari ai prezzi delle API (con l'abbonamento non li paghi)` : ""}.`);
    righe.push(`Ultimi 7 giorni: ${k(i.settimana.token)} token${i.settimana.costo ? `, ${i.settimana.costo.toFixed(2)} dollari ai prezzi delle API` : ""}.`);
    if (i.chi.length) righe.push(`Oggi per agente: ${i.chi.map((x) => `${x.nome} ${k(x.token)} token`).join(", ")}.`);
    return righe.join("\n");
  }
}
