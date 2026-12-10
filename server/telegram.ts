// Telegram: Jarvis dal telefono. Un bot dell'utente (token da @BotFather, nel .env dei dati
// dell'app come TELEGRAM_BOT_TOKEN), letto con il long polling di getUpdates: nessuna porta
// aperta, nessun server esterno nostro. Risponde a una chat sola, quella che ha mandato il
// codice mostrato nelle Impostazioni; tutti gli altri vengono ignorati.
// Testo e vocali diventano comandi per il capo (i vocali li trascrive Whisper in locale,
// con ffmpeg per leggere l'OGG di Telegram), foto e documenti finiscono nella cartella di
// lavoro, la posizione arriva come coordinate. Le risposte tornano come messaggi scritti.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const API = "https://api.telegram.org";
/** Telegram taglia i messaggi oltre 4096 caratteri */
const MAX = 3900;

export interface Messaggio {
  chat: number;
  /** nome di chi scrive, per il registro */
  da: string;
  testo?: string;
  vocale?: { file: string; durata: number };
  foto?: { file: string };
  documento?: { file: string; nome: string };
  posizione?: { lat: number; lon: number };
}

/** Un update di getUpdates nella nostra forma; null se non ci interessa. */
export function leggiUpdate(u: unknown): Messaggio | null {
  const m = (u as { message?: Record<string, any> })?.message;
  if (!m || typeof m.chat?.id !== "number") return null;
  const out: Messaggio = { chat: m.chat.id, da: [m.from?.first_name, m.from?.username && `@${m.from.username}`].filter(Boolean).join(" ") || "?" };
  const testo = typeof m.text === "string" ? m.text : typeof m.caption === "string" ? m.caption : "";
  if (testo) out.testo = testo.slice(0, 4000);
  if (m.voice?.file_id) out.vocale = { file: m.voice.file_id, durata: Number(m.voice.duration) || 0 };
  else if (m.audio?.file_id) out.vocale = { file: m.audio.file_id, durata: Number(m.audio.duration) || 0 };
  if (Array.isArray(m.photo) && m.photo.length) out.foto = { file: m.photo[m.photo.length - 1].file_id };
  if (m.document?.file_id) out.documento = { file: m.document.file_id, nome: String(m.document.file_name ?? "documento") };
  if (m.location && typeof m.location.latitude === "number") out.posizione = { lat: m.location.latitude, lon: m.location.longitude };
  return out.testo || out.vocale || out.foto || out.documento || out.posizione ? out : null;
}

/** Divide una risposta lunga in messaggi, alle righe vuote o alle frasi quando si può. */
export function dividi(testo: string, max = MAX): string[] {
  const out: string[] = [];
  let resto = testo.trim();
  while (resto.length > max) {
    const pezzo = resto.slice(0, max);
    let taglio = Math.max(pezzo.lastIndexOf("\n\n"), pezzo.lastIndexOf("\n"));
    if (taglio < max / 2) taglio = Math.max(pezzo.lastIndexOf(". "), pezzo.lastIndexOf("! "), pezzo.lastIndexOf("? ")) + 1;
    if (taglio < max / 2) taglio = max;
    out.push(resto.slice(0, taglio).trim());
    resto = resto.slice(taglio).trim();
  }
  if (resto) out.push(resto);
  return out;
}

/** Il nome di un file mandato dal telefono, senza percorsi né caratteri strani. */
export function nomeSicuro(nome: string) {
  const n = nome.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "").trim().slice(0, 80);
  return n || "file";
}

/** Il codice si scrive da solo o con /start (il link t.me/bot?start=codice lo manda così). */
export function contieneCodice(testo: string | undefined, codice: string) {
  if (!testo || !codice) return false;
  return testo.replace(/^\/start\s*/i, "").replace(/\s+/g, "").trim() === codice;
}

export interface Dipendenze {
  token: () => string | undefined;
  /** la chat collegata (0 = nessuna) */
  chat: () => number;
  /** il codice da mandare per collegare una chat */
  codice: () => string;
  collega: (chat: number, da: string) => void;
  /** un messaggio dalla chat collegata */
  messaggio: (m: Messaggio) => void;
  /** stato per le Impostazioni */
  stato: (s: StatoTelegram) => void;
}

export type StatoTelegram = { t: "spento" } | { t: "errore"; testo: string } | { t: "attivo"; bot: string };

export class Telegram {
  private offset = 0;
  private acceso = false;
  private controllo: AbortController | null = null;
  bot = "";

  constructor(private d: Dipendenze) {}

  get attivo() { return this.acceso; }

  /** Parte (o riparte con un token nuovo). Senza token resta spento. */
  async avvia() {
    this.ferma();
    const token = this.d.token();
    if (!token) { this.d.stato({ t: "spento" }); return; }
    try {
      const me = await this.chiama<{ username: string }>("getMe");
      this.bot = me.username;
    } catch (e) {
      this.d.stato({ t: "errore", testo: `token non valido o rete assente: ${e instanceof Error ? e.message : e}` });
      return;
    }
    this.acceso = true;
    this.d.stato({ t: "attivo", bot: this.bot });
    console.log(`telegram: collegato al bot @${this.bot}`);
    void this.ciclo();
  }

  ferma() {
    this.acceso = false;
    this.controllo?.abort();
    this.controllo = null;
  }

  private async ciclo() {
    let attesa = 1000;
    while (this.acceso) {
      try {
        this.controllo = new AbortController();
        const updates = await this.chiama<{ update_id: number }[]>("getUpdates", { offset: this.offset, timeout: 30, allowed_updates: ["message"] }, this.controllo.signal, 40_000);
        attesa = 1000;
        for (const u of updates) {
          this.offset = u.update_id + 1;
          const m = leggiUpdate(u);
          if (m) this.arrivato(m);
        }
      } catch (e) {
        if (!this.acceso) return;
        const msg = e instanceof Error ? e.message : String(e);
        // 409: un altro programma legge lo stesso bot
        if (msg.includes("409")) { this.d.stato({ t: "errore", testo: "un altro programma usa lo stesso bot" }); }
        await new Promise((r) => setTimeout(r, attesa));
        attesa = Math.min(attesa * 2, 60_000);
      }
    }
  }

  private arrivato(m: Messaggio) {
    const collegata = this.d.chat();
    if (!collegata) {
      if (contieneCodice(m.testo, this.d.codice())) {
        this.d.collega(m.chat, m.da);
        void this.scrivi("Collegato. Da adesso puoi scrivermi o mandarmi un vocale da qui.", m.chat);
      } else {
        void this.scrivi("Per collegarmi scrivi qui il codice che vedi nelle Impostazioni di Jarvis, sezione Telefono.", m.chat);
      }
      return;
    }
    // un'altra chat: silenzio, non deve nemmeno sapere che il bot è di qualcuno
    if (m.chat !== collegata) { console.log(`telegram: ignorato un messaggio da un'altra chat (${m.da})`); return; }
    this.d.messaggio(m);
  }

  /** Manda un testo alla chat collegata (o a quella data), diviso se è lungo. */
  async scrivi(testo: string, chat = this.d.chat()) {
    if (!this.acceso || !chat || !testo.trim()) return;
    for (const pezzo of dividi(testo)) {
      try { await this.chiama("sendMessage", { chat_id: chat, text: pezzo }); } catch (e) { console.error("telegram: invio:", e); return; }
    }
  }

  /** Manda un vocale (OGG Opus) alla chat collegata. */
  async vocale(ogg: Uint8Array, chat = this.d.chat()) {
    const token = this.d.token();
    if (!this.acceso || !chat || !token) return;
    const f = new FormData();
    f.append("chat_id", String(chat));
    f.append("voice", new Blob([new Uint8Array(ogg)], { type: "audio/ogg" }), "jarvis.ogg");
    try {
      const r = await fetch(`${API}/bot${token}/sendVoice`, { method: "POST", body: f, signal: AbortSignal.timeout(60_000) });
      if (!r.ok) console.error(`telegram: vocale ${r.status}`);
    } catch { console.error("telegram: vocale non inviato"); }
  }

  /** "sta scrivendo..." nella chat: dura 5 secondi, va ripetuto. */
  async scrivendo(chat = this.d.chat()) {
    if (!this.acceso || !chat) return;
    try { await this.chiama("sendChatAction", { chat_id: chat, action: "typing" }); } catch { /* niente */ }
  }

  /** Scarica un file mandato dal telefono (al massimo 20 MB, il limite dei bot). */
  async scarica(id: string): Promise<{ dati: Uint8Array; percorso: string }> {
    const f = await this.chiama<{ file_path: string; file_size?: number }>("getFile", { file_id: id });
    if ((f.file_size ?? 0) > 20 * 1024 * 1024) throw new Error("file troppo grande");
    const r = await fetch(`${API}/file/bot${this.d.token()}/${f.file_path}`, { signal: AbortSignal.timeout(60_000) }).catch(() => { throw new Error("download non riuscito"); });
    if (!r.ok) throw new Error(`download ${r.status}`);
    return { dati: new Uint8Array(await r.arrayBuffer()), percorso: f.file_path };
  }

  /** Salva un file del telefono in <cartella>/telefono/ e dice dove. */
  async salva(id: string, cartella: string, nome: string) {
    const { dati } = await this.scarica(id);
    const dir = join(cartella, "telefono");
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const file = join(dir, `${stamp}-${nomeSicuro(nome)}`);
    writeFileSync(file, dati);
    return file;
  }

  private async chiama<T>(metodo: string, corpo?: unknown, signal?: AbortSignal, timeout = 20_000): Promise<T> {
    const token = this.d.token();
    if (!token) throw new Error("manca il token");
    let r: Response;
    try {
      r = await fetch(`${API}/bot${token}/${metodo}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpo ?? {}),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
      });
    } catch (e) {
      // mai l'errore originale: potrebbe contenere l'indirizzo, e quindi il token
      throw new Error(e instanceof Error && e.name === "TimeoutError" ? "nessuna risposta da Telegram" : "Telegram non raggiungibile");
    }
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
    if (!r.ok || !j.ok) throw new Error(`${r.status} ${j.description ?? ""}`.trim());
    return j.result as T;
  }
}
