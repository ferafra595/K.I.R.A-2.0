// Lavagna: i widget che il capo mette sullo schermo intero (grafici, tabelle, note, immagini,
// video, gallerie, file, numeri, html libero, la vista dal vivo del browser). Una griglia di 12 colonne per 4 righe; il capo sceglie tipo e
// misura, l'HUD li disegna nello stile di Jarvis.
//
// Sicurezza: immagini, video e file solo dalla cartella di lavoro (niente link simbolici che
// escono); l'html libero gira nell'HUD dentro un iframe sandbox senza rete né accesso alla pagina,
// e vede solo i file che il capo gli dà in `media` (serviti da /lavagna/media/<id>/<n>).
// Un sito della cartella di lavoro (`percorso` di un .html) si mostra com'è, con i file della sua
// cartella (/lavagna/sito/<id>/...), sempre in sandbox e senza rete.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, relative, resolve, sep } from "node:path";
import type { Widget } from "./protocollo.ts";

export const TIPI = ["barre", "linee", "torta", "numero", "tabella", "nota", "compiti", "cronologia", "progresso", "grafo", "arena", "immagine", "video", "galleria", "file", "html", "browser"] as const;
export type Tipo = (typeof TIPI)[number];

/** Misure di partenza (colonne su 12, righe su 4) se il capo non le dice. */
const MISURE: Record<Tipo, [number, number]> = {
  barre: [5, 4], linee: [6, 4], torta: [4, 3], numero: [3, 1], tabella: [4, 4],
  nota: [3, 2], compiti: [4, 3], cronologia: [4, 3], progresso: [4, 1], grafo: [8, 4], arena: [12, 3], immagine: [4, 2], video: [6, 3], galleria: [12, 3], file: [4, 2], html: [6, 4], browser: [8, 4],
};
const MAX_WIDGET = 12;
const IMMAGINI: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml", ".avif": "image/avif" };
const VIDEO: Record<string, string> = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime" };
const MAX_GALLERIA = 24;
/** Tipi dei file di un sito mostrato sulla lavagna; il resto non si serve. */
const SITO: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
  ...IMMAGINI, ...VIDEO,
};
/** Il widget della vista dal vivo del browser del capo (lo mette Jarvis, non l'agente). */
export const ID_DAL_VIVO = "browser-dal-vivo";

const testo = (v: unknown, max = 2000) => String(v ?? "").slice(0, max);
const numeri = (v: unknown) => (Array.isArray(v) ? v.slice(0, 200).map((x) => Number(x)).map((x) => (Number.isFinite(x) ? x : 0)) : []);
/** Testi corti: se è troppo lungo si taglia a una parola intera, con i puntini (mai a metà parola senza dirlo). */
const corto = (v: unknown, max: number) => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const p = t.slice(0, max - 1);
  return `${p.slice(0, Math.max(p.lastIndexOf(" "), max * 0.7)).trimEnd()}…`;
};
const stringhe = (v: unknown, max = 60) => (Array.isArray(v) ? v.slice(0, 200).map((x) => corto(x, max)) : []);
const intero = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

const STATI_COMPITO = ["da_fare", "in_corso", "fatto", "bloccato"];
const STATI_MEMBRO = ["fermo", "lavora", "permesso", "aspetta", "in_coda", "errore"];
const FA = ["ragiona", "cerca", "terminale", "file", "web"];
const colore = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : undefined);

/** Didascalia e link della fonte (solo http e https: nell'HUD si legge, non si apre). */
function didascalia(d: Record<string, unknown>) {
  const link = typeof d.link === "string" && /^https?:\/\/[^\s]+$/i.test(d.link.trim()) ? d.link.trim().slice(0, 400) : undefined;
  return { didascalia: d.didascalia ? corto(d.didascalia, 160) : undefined, link };
}

export class Lavagna {
  private widget: Widget[] = [];
  /** id -> percorsi veri dei file del widget, serviti da /lavagna/media/<id>/<n> */
  private media = new Map<string, string[]>();
  /** id -> cartella vera di un sito mostrato con `percorso` */
  private siti = new Map<string, string>();
  private versione = 0;

  constructor(private cartella: string, private cambiata: (w: Widget[]) => void) {}

  elenco() { return this.widget; }

  /** Mette (o sostituisce, se l'id c'è già) un widget. Restituisce l'id. */
  metti(a: Record<string, unknown>): string {
    const tipo = String(a.tipo ?? "") as Tipo;
    if (!TIPI.includes(tipo)) throw new Error(`tipo sconosciuto: ${a.tipo}. Tipi: ${TIPI.join(", ")}`);
    const dati = (typeof a.dati === "object" && a.dati !== null ? a.dati : {}) as Record<string, unknown>;
    const id = testo(a.id, 40).replace(/[^\w-]/g, "") || `w${++this.versione}`;
    const [w0, h0] = MISURE[tipo];
    // se i dati nuovi sono sbagliati il widget di prima resta com'era, con i suoi file
    const mediaPrima = this.media.get(id), sitoPrima = this.siti.get(id);
    let datiNuovi: Record<string, unknown>;
    try { this.siti.delete(id); datiNuovi = this.datiPer(tipo, dati, id); } catch (e) {
      if (mediaPrima) this.media.set(id, mediaPrima); else this.media.delete(id);
      if (sitoPrima) this.siti.set(id, sitoPrima);
      throw e;
    }
    const w: Widget = {
      id, tipo,
      titolo: testo(a.titolo, 120),
      sottotitolo: a.sottotitolo ? testo(a.sottotitolo, 60) : undefined,
      larghezza: intero(a.larghezza, 2, 12, w0),
      altezza: intero(a.altezza, 1, 4, h0),
      centro: a.centro === true ? true : undefined,
      dati: datiNuovi,
    };
    const i = this.widget.findIndex((x) => x.id === id);
    // uno solo in evidenza alla volta
    if (w.centro) for (const x of this.widget) delete x.centro;
    if (i >= 0) this.widget[i] = w; else this.widget.push(w);
    while (this.widget.length > MAX_WIDGET) this.togli(this.widget[0]!.id, false);
    this.cambiata(this.widget);
    return id;
  }

  togli(id: string, avvisa = true) {
    const prima = this.widget.length;
    this.widget = this.widget.filter((w) => w.id !== id);
    this.media.delete(id);
    this.siti.delete(id);
    if (avvisa && prima !== this.widget.length) this.cambiata(this.widget);
    return prima !== this.widget.length;
  }

  /** Toglie tutto; true se c'era qualcosa. */
  pulisci() {
    const c = this.widget.length > 0;
    this.widget = [];
    this.media.clear();
    this.siti.clear();
    if (c) this.cambiata(this.widget);
    return c;
  }

  /** Il file n di un widget (immagine, video, galleria, html), per la rotta HTTP. */
  file(id: string, n = 0): { percorso: string; tipo: string } | null {
    const p = this.media.get(id)?.[n];
    if (!p || !existsSync(p)) return null;
    const e = extname(p).toLowerCase();
    return { percorso: p, tipo: IMMAGINI[e] ?? VIDEO[e] ?? "application/octet-stream" };
  }

  /** Un file del sito del widget (`rel` dentro la sua cartella), per la rotta HTTP. Mai fuori da lì. */
  fileSito(id: string, rel: string): { percorso: string; tipo: string } | null {
    const cartella = this.siti.get(id);
    if (!cartella) return null;
    let p: string;
    try { p = realpathSync(resolve(cartella, decodeURIComponent(rel).replace(/^\/+/, ""))); } catch { return null; }
    if (!p.startsWith(cartella + sep) || !statSync(p).isFile()) return null;
    const tipo = SITO[extname(p).toLowerCase()];
    return tipo ? { percorso: p, tipo } : null;
  }

  /** Un'immagine o un video della cartella di lavoro, registrato come file n del widget. */
  private registra(id: string, percorso: unknown, n: number, ammessi: Record<string, string>) {
    const { vero, rel } = this.dentro(testo(percorso, 400));
    const e = extname(vero).toLowerCase();
    if (!ammessi[e]) throw new Error(`${rel}: ${ammessi === VIDEO ? "video mp4, webm o mov" : "immagini png, jpg, gif, webp, avif o svg"}`);
    const lista = this.media.get(id) ?? [];
    lista[n] = vero;
    this.media.set(id, lista);
    return { src: `/lavagna/media/${id}/${n}?v=${++this.versione}`, percorso: rel, video: ammessi === VIDEO };
  }

  /** Percorso dentro la cartella di lavoro, seguendo i link simbolici. */
  private dentro(percorso: string) {
    const base = realpathSync(this.cartella);
    const p = resolve(base, percorso.replace(/^\/+/, ""));
    if (!existsSync(p)) throw new Error(`non trovo ${percorso} nella cartella di lavoro`);
    const vero = realpathSync(p);
    if (vero !== base && !vero.startsWith(base + sep)) throw new Error("solo file dentro la cartella di lavoro");
    if (!statSync(vero).isFile()) throw new Error(`${percorso} non è un file`);
    return { vero, rel: relative(base, vero) };
  }

  private datiPer(tipo: Tipo, d: Record<string, unknown>, id: string): Record<string, unknown> {
    switch (tipo) {
      case "barre":
      case "torta": {
        const etichette = stringhe(d.etichette, 40), valori = numeri(d.valori);
        if (!valori.length) throw new Error("servono dati.valori (numeri) e dati.etichette");
        return { etichette, valori, unita: testo(d.unita, 12), evidenzia: d.evidenzia === undefined ? undefined : Number(d.evidenzia) };
      }
      case "linee": {
        const serie = Array.isArray(d.serie) ? d.serie.slice(0, 4).map((s) => {
          const o = (s ?? {}) as Record<string, unknown>;
          return { nome: testo(o.nome, 40), valori: numeri(o.valori) };
        }) : [];
        if (!serie.length || !serie[0]!.valori.length) throw new Error("servono dati.serie: [{nome, valori}] (la prima è quella in evidenza)");
        return { etichette: stringhe(d.etichette, 20), serie, unita: testo(d.unita, 12) };
      }
      case "numero":
        return { valore: testo(d.valore, 24), unita: testo(d.unita, 16), variazione: testo(d.variazione, 24), nota: testo(d.nota, 120) };
      case "tabella": {
        const colonne = stringhe(d.colonne, 40).slice(0, 8);
        const righe = Array.isArray(d.righe) ? d.righe.slice(0, 40).map((r) => stringhe(r, 240).slice(0, 8)) : [];
        return { colonne, righe, evidenzia: d.evidenzia === undefined ? undefined : Number(d.evidenzia) };
      }
      case "nota":
        return { testo: testo(d.testo, 1500) };
      case "compiti": {
        const voci = Array.isArray(d.voci) ? d.voci.slice(0, 30).map((v) => {
          const o = (typeof v === "string" ? { testo: v } : v ?? {}) as Record<string, unknown>;
          return { testo: corto(o.testo, 160), stato: STATI_COMPITO.includes(o.stato as string) ? o.stato : "da_fare", nota: o.nota ? corto(o.nota, 80) : undefined };
        }).filter((v) => v.testo) : [];
        if (!voci.length) throw new Error("servono dati.voci: [{testo, stato: da_fare | in_corso | fatto | bloccato, nota?}]");
        return { voci };
      }
      case "cronologia": {
        const eventi = Array.isArray(d.eventi) ? d.eventi.slice(0, 20).map((v) => {
          const o = (v ?? {}) as Record<string, unknown>;
          return { quando: corto(o.quando, 24), titolo: corto(o.titolo, 120), nota: o.nota ? corto(o.nota, 200) : undefined, stato: ["fatto", "adesso", "poi"].includes(o.stato as string) ? o.stato : undefined };
        }).filter((e) => e.titolo) : [];
        if (!eventi.length) throw new Error("servono dati.eventi: [{quando, titolo, nota?, stato?: fatto | adesso | poi}]");
        return { eventi };
      }
      case "progresso": {
        // conto alla rovescia: l'HUD lo fa scorrere da solo fino a `fine`
        const secondi = Number(d.secondi);
        const scade = typeof d.scade === "string" ? Date.parse(d.scade) : NaN;
        const fine = Number.isFinite(secondi) && secondi > 0 ? Date.now() + Math.min(secondi, 86400) * 1000 : Number.isFinite(scade) ? scade : undefined;
        const base = { nota: d.nota ? corto(d.nota, 120) : undefined };
        if (fine) return { ...base, fine, inizio: Date.now() };
        const valore = Number(d.valore), totale = Number(d.totale ?? 100);
        if (!Number.isFinite(valore) || !Number.isFinite(totale) || totale <= 0) throw new Error("servono dati.valore e dati.totale, oppure dati.secondi (o dati.scade) per un conto alla rovescia");
        return { ...base, valore: Math.max(0, Math.min(valore, totale)), totale, unita: testo(d.unita, 12) };
      }
      case "grafo": {
        // nodi collegati: nuvole di punti con l'etichetta, archi tratteggiati
        const grezzi = Array.isArray(d.nodi) ? d.nodi.slice(0, 80) : [];
        const nodi = grezzi.map((v, i) => {
          const o = (typeof v === "string" ? { etichetta: v } : v ?? {}) as Record<string, unknown>;
          const peso = Number(o.peso);
          return { id: corto(o.id ?? o.etichetta ?? String(i), 80), etichetta: corto(o.etichetta ?? o.id, 40), gruppo: o.gruppo ? corto(o.gruppo, 24) : undefined, peso: Number.isFinite(peso) && peso > 0 ? peso : 1 };
        }).filter((n) => n.etichetta);
        if (!nodi.length) throw new Error("servono dati.nodi: [{etichetta, id?, gruppo?, peso?}] e dati.archi: [{da, a, peso?}] (da e a: id o indice del nodo)");
        const indice = (v: unknown) => {
          if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < nodi.length) return v;
          const i = nodi.findIndex((n) => n.id === String(v));
          return i >= 0 ? i : -1;
        };
        const archi = (Array.isArray(d.archi) ? d.archi.slice(0, 300) : []).flatMap((v) => {
          const o = (Array.isArray(v) ? { da: v[0], a: v[1], peso: v[2] } : v ?? {}) as Record<string, unknown>;
          const a = indice(o.da), b = indice(o.a), peso = Number(o.peso);
          return a >= 0 && b >= 0 && a !== b ? [[a, b, Number.isFinite(peso) && peso > 0 ? peso : 1] as [number, number, number]] : [];
        });
        return { nodi, archi };
      }
      case "arena": {
        // il quartier generale: Jarvis al centro, i membri delle squadre come sfere intorno (fa: la forma della sfera)
        const gruppi = (Array.isArray(d.gruppi) ? d.gruppi.slice(0, 8) : []).map((v) => {
          const o = (v ?? {}) as Record<string, unknown>;
          const membri = (Array.isArray(o.membri) ? o.membri.slice(0, 12) : []).map((m) => {
            const x = (m ?? {}) as Record<string, unknown>;
            return { nome: corto(x.nome, 24), ruolo: corto(x.ruolo, 40), stato: STATI_MEMBRO.includes(x.stato as string) ? x.stato : "fermo", fa: FA.includes(x.fa as string) ? x.fa : undefined, colore: colore(x.colore), compito: x.compito ? corto(x.compito, 80) : undefined, coda: intero(x.coda, 0, 99, 0) };
          }).filter((m) => m.nome);
          return { nome: corto(o.nome, 40), obiettivo: o.obiettivo ? corto(o.obiettivo, 80) : undefined, membri };
        }).filter((g) => g.membri.length);
        return { centro: corto(d.centro ?? "Jarvis", 24), gruppi };
      }
      case "immagine":
      case "video": {
        this.media.delete(id);
        const m = this.registra(id, d.percorso, 0, tipo === "video" ? VIDEO : IMMAGINI);
        return { src: m.src, percorso: m.percorso, ...didascalia(d), ...(tipo === "video" ? { ciclo: d.ciclo !== false } : {}) };
      }
      case "galleria": {
        this.media.delete(id);
        const lista = Array.isArray(d.elementi) ? d.elementi.slice(0, MAX_GALLERIA) : [];
        if (!lista.length) throw new Error("servono dati.elementi: [{percorso, didascalia?, link?}]");
        const elementi = lista.map((v, n) => {
          const o = (typeof v === "string" ? { percorso: v } : v ?? {}) as Record<string, unknown>;
          const vid = !!VIDEO[extname(testo(o.percorso, 400)).toLowerCase()];
          const m = this.registra(id, o.percorso, n, vid ? VIDEO : IMMAGINI);
          return { src: m.src, percorso: m.percorso, video: vid, ...didascalia(o) };
        });
        return { elementi, colonne: d.colonne === undefined ? undefined : intero(d.colonne, 1, 6, 3) };
      }
      case "browser":
        return { src: "/lavagna/dal-vivo", azione: corto(d.azione, 80) };
      case "file": {
        const { vero, rel } = this.dentro(testo(d.percorso, 400));
        const righe = intero(d.righe, 1, 80, 30);
        const contenuto = readFileSync(vero, "utf8").slice(0, 12000).split("\n").slice(0, righe).join("\n");
        return { percorso: rel, contenuto, evidenzia: stringhe(d.evidenzia, 200).slice(0, 10) };
      }
      case "html": {
        this.media.delete(id);
        // un sito già scritto nella cartella di lavoro: si mostra com'è, con la sua cartella
        if (d.percorso) {
          const { vero, rel } = this.dentro(testo(d.percorso, 400));
          if (!/^\.html?$/i.test(extname(vero))) throw new Error(`${rel}: serve un file .html`);
          const cartella = dirname(vero);
          if (cartella === realpathSync(this.cartella)) throw new Error("il sito deve stare in una sua cartella (per esempio progetti/<nome>/index.html), non nella radice della cartella di lavoro");
          this.siti.set(id, cartella);
          return { src: `/lavagna/sito/${id}/${++this.versione}/${encodeURIComponent(basename(vero))}`, percorso: rel };
        }
        // i file dati in media si usano nell'html come "media:nome" (img, video, sfondi css)
        const media = (typeof d.media === "object" && d.media !== null ? Object.entries(d.media as Record<string, unknown>) : []).slice(0, MAX_GALLERIA);
        const url = new Map(media.map(([nome, percorso], n) => {
          const vid = !!VIDEO[extname(testo(percorso, 400)).toLowerCase()];
          return [nome.replace(/[^\w-]/g, ""), this.registra(id, percorso, n, vid ? VIDEO : IMMAGINI).src] as const;
        }));
        return { html: testo(d.html, 60000).replace(/media:([\w-]+)/g, (t, nome: string) => url.get(nome) ?? t) };
      }
    }
  }
}
