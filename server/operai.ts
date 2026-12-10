// Operai: agenti in background, ognuno con la sua sessione in progetti/<nome>.
// Massimo `operai_max` alla volta: consumano i limiti dell'abbonamento.
import { $ } from "bun";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { Agente, type ExtraAgente, type McpServer, type RequestPermissionRequest, type RequestPermissionResponse } from "./acp.ts";
import type { Cervello } from "./agenti.ts";
import { faDaStrumento, type InfoOperaio } from "./protocollo.ts";

export interface Eventi {
  /** Lista aggiornata, per l'HUD. */
  aggiorna(lista: InfoOperaio[]): void;
  /** Un operaio ha finito (o si è bloccato): da annunciare a voce. */
  finito(o: InfoOperaio, riassunto: string, ok: boolean): void;
  permesso(o: InfoOperaio, req: RequestPermissionRequest): Promise<RequestPermissionResponse>;
  attivita(tipo: string, testo: string): void;
}

interface Operaio extends InfoOperaio { agente: Agente; testo: string; sid?: string; token: string }

/** Come si chiama un operaio per il browser e per l'MCP di Jarvis. */
export const chiOperaio = (id: number) => `operaio/${id}`;

export class Operai {
  private lista: Operaio[] = [];
  private prossimo = 1;
  /** token MCP -> chi: ogni operaio ha il suo, e con quello la sua finestra di Chrome */
  private perToken = new Map<string, string>();

  /** `altri`: agenti delle squadre al lavoro, che contano nello stesso limite */
  constructor(private cartellaProgetti: string, private cervello: () => Cervello, private max: () => number, private ev: Eventi, private altri: () => number = () => 0, private extra: ExtraAgente = () => ({}), private mcp: (http: boolean, token: string) => McpServer[] = () => []) {}

  diToken(token: string) { return this.perToken.get(token); }

  info(): InfoOperaio[] {
    return this.lista.map(({ id, nome, stato, passi, nomiPassi, ultimo, fa, inizio }) => ({ id, nome, stato, passi, nomiPassi, ultimo, fa, inizio }));
  }

  private aggiorna() { this.ev.aggiorna(this.info()); }

  attivi() { return this.lista.filter((o) => o.stato === "lavora" || o.stato === "permesso"); }

  async lancia(cartella: string, istruzioni: string): Promise<string> {
    if (!istruzioni.trim()) throw new Error("servono le istruzioni");
    if (this.attivi().length + this.altri() >= this.max()) throw new Error(`ci sono già ${this.max()} agenti al lavoro (operai e squadre): aspetta che uno finisca`);
    const nome = cartella.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|-+$/g, "").slice(0, 40) || `progetto-${this.prossimo}`;
    const dir = resolve(this.cartellaProgetti, nome);
    if (relative(this.cartellaProgetti, dir).startsWith("..")) throw new Error("cartella fuori da progetti/");
    mkdirSync(dir, { recursive: true });
    if (!existsSync(join(dir, ".git"))) await $`git init -q`.cwd(dir).nothrow();

    const id = this.prossimo++;
    const token = randomBytes(24).toString("hex");
    this.perToken.set(token, chiOperaio(id));
    const o: Operaio = { id, nome, stato: "lavora", fa: "ragiona", passi: [], testo: "", inizio: Date.now(), agente: null as unknown as Agente, token };
    o.agente = new Agente({
      ...this.extra(`operaio ${nome}`),
      cervello: this.cervello(),
      cartella: dir,
      permesso: async (req) => {
        o.stato = "permesso"; this.aggiorna();
        try { return await this.ev.permesso(o, req); } finally { if (o.stato === "permesso") { o.stato = "lavora"; this.aggiorna(); } }
      },
    });
    this.lista.push(o);
    this.aggiorna();
    this.ev.attivita("operaio", `#${id} parte su progetti/${nome}`);
    void this.lavora(o, dir, istruzioni);
    return `Operaio #${id} al lavoro su progetti/${nome}. Il risultato verrà annunciato a voce quando finisce.`;
  }

  private async lavora(o: Operaio, dir: string, istruzioni: string) {
    let ok = false;
    try {
      await o.agente.avvia();
      const sid = await o.agente.nuovaSessione(dir, this.mcp(o.agente.mcpHttp, o.token));
      o.sid = sid;
      const motivo = await o.agente.prompt(sid, istruzioni, (u) => {
        switch (u.sessionUpdate) {
          case "agent_message_chunk":
            if (u.content.type === "text") o.testo += u.content.text;
            break;
          case "agent_thought_chunk":
            if (o.fa !== "ragiona") { o.fa = "ragiona"; this.aggiorna(); }
            break;
          case "plan":
            o.passi = u.entries.map((e) => (e.status === "completed" ? "fatto" : e.status === "in_progress" ? "in_corso" : "da_fare"));
            o.nomiPassi = u.entries.map((e) => e.content.slice(0, 80));
            this.aggiorna();
            break;
          case "tool_call":
            o.ultimo = u.title;
            o.fa = faDaStrumento(u.kind, u.title);
            o.testo = ""; // conta il testo dopo l'ultimo strumento: è il riassunto finale
            this.ev.attivita(`#${o.id} ${u.kind ?? "azione"}`, u.title);
            this.aggiorna();
            break;
        }
      });
      ok = motivo === "end_turn";
      o.stato = ok ? "finito" : "errore";
    } catch (e) {
      o.stato = "errore";
      o.testo = String(e instanceof Error ? e.message : e);
    } finally {
      await o.agente.chiudi().catch(() => {});
      this.perToken.delete(o.token);
    }
    if (ok) o.passi = o.passi.map(() => "fatto");
    this.aggiorna();
    this.ev.finito(this.info().find((x) => x.id === o.id)!, o.testo.trim(), ok);
  }

  stato(): string {
    if (!this.lista.length) return "Nessun operaio finora.";
    return this.lista.map((o) => {
      const fatti = o.passi.filter((p) => p === "fatto").length;
      return `#${o.id} progetti/${o.nome}: ${o.stato}${o.passi.length ? `, ${fatti}/${o.passi.length} passi` : ""}${o.ultimo ? `, ultima azione: ${o.ultimo}` : ""}`;
    }).join("\n");
  }

  /** La modalità dei permessi nuova vale subito anche per gli operai al lavoro. */
  async impostaModo(id: string) {
    await Promise.all(this.attivi().map((o) => (o.sid ? o.agente.impostaModo(o.sid, id).catch(() => false) : false)));
  }

  async fermaTutti() {
    await Promise.all(this.lista.map((o) => o.agente.chiudi().catch(() => {})));
  }
}
