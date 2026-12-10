// Client ACP: avvia un agente (il CLI ufficiale) come processo figlio e parla con lui su stdin/stdout.
// Il capo resta sempre acceso; gli operai sono altri Agente con la loro sessione.
import {
  client, ndJsonStream,
  type ClientConnection, type InitializeResponse, type McpServer,
  type RequestPermissionRequest, type RequestPermissionResponse, type SessionUpdate, type StopReason,
} from "@agentclientprotocol/sdk";
import { homedir } from "node:os";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { ambienteExtra, ambientePulito, COMANDI, MODI_OPENCODE, modelliOllama, type Cervello, type Modo } from "./agenti.ts";

export type { SessionUpdate, McpServer, RequestPermissionRequest, RequestPermissionResponse };

export function controllaCartella(cartella: string, cervello: Cervello) {
  const abs = resolve(cartella);
  if (!isAbsolute(abs) || !existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`cartella non valida: ${abs}`);
  // rifiuta la home e ogni cartella che la contiene (la radice compresa)
  const versoHome = relative(abs, resolve(homedir()));
  if (versoHome === "" || (!versoHome.startsWith("..") && !isAbsolute(versoHome))) throw new Error("gli agenti non lavorano nella home né sopra di essa");
  // nemmeno nella radice di un disco: su Windows la home sta su C:, e D:\ non la contiene
  if (dirname(abs) === abs) throw new Error("gli agenti non lavorano nella radice di un disco");
  if (cervello === "codex" && !existsSync(resolve(abs, ".git"))) throw new Error("codex richiede una cartella git (git init)");
  return abs;
}

/** Un limite dell'abbonamento: quanto è usato (0..1) e quando si azzera. */
export interface Limite { finestra: "5h" | "settimana" | string; uso: number; azzera?: number }

/** Quello che un agente dice dei suoi consumi, dopo ogni turno (e durante, per Claude). */
export interface Consumo {
  cervello: Cervello;
  sessione: string;
  modello?: string;
  /** token del turno appena finito */
  token?: { entrata: number; uscita: number; cache: number; totale: number };
  /** costo della sessione fin qui, in dollari ai prezzi delle API (con l'abbonamento non lo paghi) */
  costoSessione?: number;
  limiti?: Limite[];
}

/** Quello che il server aggiunge a ogni agente: modello scelto e conto dei consumi. */
export type ExtraAgente = (chi: string) => Pick<OpzioniAgente, "modello" | "consumo" | "modo">;

export interface OpzioniAgente {
  cervello: Cervello;
  /** Cartella in cui gira il processo. */
  cartella: string;
  permesso: (req: RequestPermissionRequest) => Promise<RequestPermissionResponse>;
  log?: (riga: string) => void;
  /** Il processo è morto (crash o chiusura). */
  morto?: (codice: number | null) => void;
  /** Modello scelto dall'utente (vuoto: quello dell'agente). */
  modello?: () => string;
  consumo?: (c: Consumo) => void;
  /** Modalità dei permessi scelta dall'utente tra quelle dell'agente (vuoto: quella predefinita dell'agente). */
  modo?: () => string;
}

type OpzioneConfig = { id: string; category?: string | null; currentValue?: string; options?: ({ value: string; name?: string } | { group: string; options: { value: string; name?: string }[] })[] };

/** I modelli che l'agente offre, da una risposta di session/new o session/load (con il nome da mostrare). */
export function modelliDa(configOptions: unknown): { id: string; corrente?: string; valori: string[]; nomi: Record<string, string> } | null {
  const o = (Array.isArray(configOptions) ? configOptions as OpzioneConfig[] : []).find((x) => x.category === "model" || x.id === "model");
  if (!o) return null;
  const tutte = (o.options ?? []).flatMap((x) => ("value" in x ? [x] : x.options));
  const nomi = Object.fromEntries(tutte.filter((x) => x.name && x.name !== x.value).map((x) => [x.value, x.name!]));
  return { id: o.id, corrente: o.currentValue, valori: tutte.map((x) => x.value), nomi };
}

/** Limiti dell'abbonamento Claude da un usage_update (claude-agent-acp li mette in `_meta`). */
export function limitiClaude(meta: unknown): Limite[] | undefined {
  const r = (meta as Record<string, unknown> | null)?.["_claude/rateLimit"] as { unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number }> } | undefined;
  if (!r?.unifiedWindows) return undefined;
  const nomi: Record<string, string> = { five_hour: "5h", seven_day: "settimana" };
  return Object.entries(r.unifiedWindows).filter(([, w]) => typeof w.utilization === "number")
    .map(([k, w]) => ({ finestra: nomi[k] ?? k.replace(/_/g, " "), uso: w.utilization!, azzera: w.resetsAt ? w.resetsAt * 1000 : undefined }));
}

/**
 * Limiti dell'abbonamento ChatGPT: Codex non li manda via ACP ma li scrive nel registro della
 * sessione (~/.codex/sessions/.../rollout-*-<sessione>.jsonl). Si legge solo il registro della
 * sessione aperta da Jarvis, mai altro (credenziali comprese).
 */
export function limitiCodex(sessione: string, base = resolve(homedir(), ".codex", "sessions")): Limite[] | undefined {
  if (!/^[\w-]+$/.test(sessione)) return undefined;
  const oggi = new Date();
  for (const giorni of [0, 1]) {
    const d = new Date(oggi.getTime() - giorni * 86_400_000);
    const cartella = resolve(base, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
    if (!existsSync(cartella)) continue;
    const f = readdirSync(cartella).find((x) => x.startsWith("rollout-") && x.endsWith(`${sessione}.jsonl`));
    if (!f) continue;
    const righe = readFileSync(resolve(cartella, f), "utf8").trimEnd().split("\n");
    for (let i = righe.length - 1; i >= 0; i--) {
      if (!righe[i]!.includes("rate_limits")) continue;
      try {
        const trova = (o: unknown): Record<string, unknown> | undefined => {
          if (!o || typeof o !== "object") return undefined;
          const x = o as Record<string, unknown>;
          if (x.rate_limits && typeof x.rate_limits === "object") return x.rate_limits as Record<string, unknown>;
          for (const v of Object.values(x)) { const r = trova(v); if (r) return r; }
          return undefined;
        };
        const rl = trova(JSON.parse(righe[i]!));
        if (!rl) continue;
        return (["primary", "secondary"] as const).flatMap((k) => {
          const w = rl[k] as { used_percent?: number; window_minutes?: number; resets_at?: number } | null;
          if (!w || typeof w.used_percent !== "number") return [];
          const finestra = w.window_minutes === 300 ? "5h" : w.window_minutes === 10080 ? "settimana" : `${Math.round((w.window_minutes ?? 0) / 60)}h`;
          return [{ finestra, uso: w.used_percent / 100, azzera: w.resets_at ? w.resets_at * 1000 : undefined }];
        });
      } catch { continue; }
    }
  }
  return undefined;
}

export class Agente {
  private proc: ReturnType<typeof Bun.spawn> | null = null;
  private conn: ClientConnection | null = null;
  private ascoltatori = new Map<string, (u: SessionUpdate) => void>();
  /** istruzioni da dare nel primo messaggio (agenti senza `_meta.systemPrompt`) */
  private daDire = new Map<string, string>();
  /** modelli offerti dall'agente nell'ultima sessione aperta */
  modelli: { corrente?: string; valori: string[]; nomi: Record<string, string> } | null = null;
  info: InitializeResponse | null = null;

  constructor(private opz: OpzioniAgente) {}

  get cervello() { return this.opz.cervello; }
  get vivo() { return this.proc !== null && this.proc.exitCode === null; }

  async avvia() {
    const cartella = controllaCartella(this.opz.cartella, this.opz.cervello);
    const { env } = ambientePulito();
    const ollama = this.opz.cervello === "opencode" ? await modelliOllama() : [];
    const proc = Bun.spawn(COMANDI[this.opz.cervello], { cwd: cartella, env: { ...env, ...ambienteExtra(this.opz.cervello, this.opz.modo?.() === "liberi", ollama) }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    this.proc = proc;
    void proc.exited.then((c) => { this.proc = null; this.conn = null; this.opz.morto?.(c); });

    // stderr dell'agente, riga per riga
    void (async () => {
      const dec = new TextDecoder();
      let resto = "";
      for await (const pezzo of proc.stderr as ReadableStream<Uint8Array>) {
        resto += dec.decode(pezzo, { stream: true });
        const righe = resto.split("\n");
        resto = righe.pop()!;
        for (const r of righe) if (r.trim()) this.opz.log?.(r);
      }
    })();

    const stdin = proc.stdin as import("bun").FileSink;
    const verso = new WritableStream<Uint8Array>({
      write(pezzo) { stdin.write(pezzo); stdin.flush(); },
      close() { stdin.end(); },
    });
    const app = client({ name: "jarvis" })
      .onRequest("session/request_permission", ({ params }) => this.opz.permesso(params))
      .onNotification("session/update", ({ params }) => {
        const u = params.update;
        if (u.sessionUpdate === "usage_update") {
          const x = u as { cost?: { amount: number } | null; _meta?: Record<string, unknown> | null };
          const limiti = limitiClaude(x._meta);
          const modello = typeof x._meta?.["_claude/model"] === "string" ? x._meta["_claude/model"] as string : undefined;
          if (x.cost || limiti) this.opz.consumo?.({ cervello: this.opz.cervello, sessione: params.sessionId, costoSessione: x.cost?.amount, limiti, modello });
        }
        // l'agente può cambiare modalità da solo (Claude che esce da "plan")
        if (u.sessionUpdate === "current_mode_update" && this.modi) this.modi.corrente = u.currentModeId;
        this.ascoltatori.get(params.sessionId)?.(u);
      });
    this.conn = app.connect(ndJsonStream(verso, proc.stdout as ReadableStream<Uint8Array>));
    this.info = await this.conn.agent.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "jarvis", version: "0.1.0" },
    });
    return this.info;
  }

  private get agente() {
    if (!this.conn) throw new Error("agente non avviato");
    return this.conn.agent;
  }

  /** L'agente accetta server MCP via HTTP? */
  get mcpHttp() { return this.info?.agentCapabilities?.mcpCapabilities?.http === true; }

  /**
   * Istruzioni in più nel system prompt (solo Claude: claude-agent-acp legge `_meta.systemPrompt.append`).
   * Valgono anche quando la cartella di lavoro ha un CLAUDE.md vecchio, che Jarvis non sovrascrive.
   */
  private meta(istruzioni?: string) {
    return istruzioni && this.opz.cervello === "claude" ? { _meta: { systemPrompt: { append: istruzioni } } } : {};
  }

  async nuovaSessione(cwd: string, mcpServers: McpServer[] = [], istruzioni?: string) {
    const r = await this.agente.request("session/new", { cwd: controllaCartella(cwd, this.opz.cervello), mcpServers, ...this.meta(istruzioni) });
    // gli altri agenti non hanno un system prompt da riempire: le istruzioni vanno nel primo messaggio
    if (istruzioni && this.opz.cervello !== "claude") this.daDire.set(r.sessionId, istruzioni);
    await this.scegliModello(r.sessionId, (r as { configOptions?: unknown }).configOptions);
    await this.scegliModo(r.sessionId, (r as { modes?: unknown }).modes);
    return r.sessionId;
  }

  /** Imposta il modello della config, se l'agente lo offre. */
  private async scegliModello(sessionId: string, configOptions: unknown) {
    const m = modelliDa(configOptions);
    if (!m) return;
    this.modelli = { corrente: m.corrente, valori: m.valori, nomi: m.nomi };
    const voluto = this.opz.modello?.().trim();
    if (!voluto || voluto === m.corrente) return;
    if (!m.valori.includes(voluto)) { this.opz.log?.(`modello «${voluto}» non offerto da ${this.opz.cervello}: resta ${m.corrente}`); return; }
    try {
      await this.agente.request("session/set_config_option", { sessionId, configId: m.id, value: voluto } as never);
      this.modelli.corrente = voluto;
    } catch (e) { this.opz.log?.(`modello «${voluto}»: ${e instanceof Error ? e.message : e}`); }
  }

  /** Le modalità dei permessi che l'agente offre e quella in uso (dall'ultima sessione aperta). */
  modi: { corrente?: string; predefinito?: string; disponibili: Modo[] } | null = null;

  /** Legge le modalità dalla risposta di session/new o session/load e mette quella scelta dall'utente. */
  private async scegliModo(sessionId: string, modi: unknown) {
    const m = modi as { currentModeId?: string; availableModes?: Modo[] } | null | undefined;
    if (this.opz.cervello === "opencode") this.modi = { corrente: this.opz.modo?.() || "chiedi", predefinito: "chiedi", disponibili: MODI_OPENCODE };
    // quella con cui l'agente apre la sessione è la sua predefinita (Claude: auto, o quella delle sue impostazioni)
    else if (m?.availableModes?.length) this.modi = { corrente: m.currentModeId, predefinito: this.modi?.predefinito ?? m.currentModeId, disponibili: m.availableModes.map(({ id, name, description }) => ({ id, name, description })) };
    else return;
    const voluto = this.opz.modo?.().trim();
    if (voluto) await this.impostaModo(sessionId, voluto);
  }

  /** Cambia la modalità dei permessi di una sessione aperta, anche a metà lavoro. */
  async impostaModo(sessionId: string, id: string): Promise<boolean> {
    if (!this.modi || this.opz.cervello === "opencode") return false;
    if (!this.modi.disponibili.some((x) => x.id === id)) { this.opz.log?.(`modalità «${id}» non offerta da ${this.opz.cervello}`); return false; }
    if (this.modi.corrente === id) return true;
    try {
      await this.agente.request("session/set_mode", { sessionId, modeId: id });
      this.modi.corrente = id;
      return true;
    } catch (e) { this.opz.log?.(`modalità «${id}»: ${e instanceof Error ? e.message : e}`); return false; }
  }

  /** Riprende una sessione salvata, se l'agente lo sa fare. La storia rigiocata viene ignorata. */
  async riprendiSessione(sessionId: string, cwd: string, mcpServers: McpServer[] = [], istruzioni?: string) {
    if (!this.info?.agentCapabilities?.loadSession) return false;
    try {
      const r = await this.agente.request("session/load", { sessionId, cwd: controllaCartella(cwd, this.opz.cervello), mcpServers, ...this.meta(istruzioni) });
      await this.scegliModello(sessionId, (r as { configOptions?: unknown } | null)?.configOptions);
      await this.scegliModo(sessionId, (r as { modes?: unknown } | null)?.modes);
      return true;
    } catch {
      return false;
    }
  }

  /** Manda un messaggio e passa ogni aggiornamento a `aggiornamento` finché il turno non finisce. */
  async prompt(sessionId: string, testo: string, aggiornamento: (u: SessionUpdate) => void): Promise<StopReason> {
    this.ascoltatori.set(sessionId, aggiornamento);
    const istr = this.daDire.get(sessionId);
    if (istr) { this.daDire.delete(sessionId); testo = `Istruzioni di sistema (valgono per tutta la conversazione):\n${istr}\n\n---\n\n${testo}`; }
    try {
      const r = await this.agente.request("session/prompt", { sessionId, prompt: [{ type: "text", text: testo }] });
      const u = (r as { usage?: { inputTokens?: number; outputTokens?: number; cachedReadTokens?: number; cachedWriteTokens?: number; totalTokens?: number } | null }).usage;
      if (u) {
        this.opz.consumo?.({
          cervello: this.opz.cervello, sessione: sessionId,
          token: { entrata: u.inputTokens ?? 0, uscita: u.outputTokens ?? 0, cache: (u.cachedReadTokens ?? 0) + (u.cachedWriteTokens ?? 0), totale: u.totalTokens ?? 0 },
          limiti: this.opz.cervello === "codex" ? limitiCodex(sessionId) : undefined,
          modello: this.modelli?.corrente,
        });
      }
      return r.stopReason;
    } finally {
      this.ascoltatori.delete(sessionId);
    }
  }

  async annulla(sessionId: string) {
    if (this.conn) await this.conn.agent.notify("session/cancel", { sessionId }).catch(() => {});
  }

  async chiudi() {
    this.conn?.close();
    this.proc?.kill();
    await this.proc?.exited;
  }
}

/** Per le prove: avvia, apre una sessione, esegue `op`, chiude. */
export async function conAgente<T>(
  opz: { cervello: Cervello; cartella: string; istruzioni?: string; aggiornamento?: (u: SessionUpdate) => void; log?: (r: string) => void },
  op: (x: { prompt: (testo: string) => Promise<string> }) => Promise<T>,
) {
  const a = new Agente({
    cervello: opz.cervello,
    cartella: opz.cartella,
    log: opz.log,
    permesso: async (req) => {
      opz.log?.(`permesso chiesto: ${req.toolCall.title ?? "?"} -> rifiutato (prova)`);
      return { outcome: { outcome: "cancelled" } };
    },
  });
  try {
    await a.avvia();
    const sid = await a.nuovaSessione(opz.cartella, [], opz.istruzioni);
    return await op({
      prompt: async (testo) => {
        let completo = "";
        await a.prompt(sid, testo, (u) => {
          opz.aggiornamento?.(u);
          if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") completo += u.content.text;
        });
        return completo;
      },
    });
  } finally {
    await a.chiudi();
  }
}
