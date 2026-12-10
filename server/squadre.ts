// Squadre: agenti stabili con un ruolo ("il team vendite: uno controlla le ads, uno scrive").
// A differenza degli operai non spariscono: ogni membro ha la sua cartella in
// squadre/<squadra>/<membro>/ (istruzioni del ruolo e memoria.md) e la sua sessione, ripresa a
// ogni compito, così si ricorda il lavoro fatto. Quando non lavora non gira nessun processo.
//
// I membri lavorano in parallelo fino al limite di agenti insieme (operai compresi, consumano
// l'abbonamento); gli altri compiti aspettano in coda. Ognuno ha la sua finestra di Chrome e può
// passare un compito a un collega, anche aspettandone il risultato.
import { $ } from "bun";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { Agente, type ExtraAgente, type McpServer, type RequestPermissionRequest, type RequestPermissionResponse } from "./acp.ts";
import type { Cervello } from "./agenti.ts";
import { faDaStrumento, type InfoMembro, type InfoSquadra } from "./protocollo.ts";

export interface DefMembro { nome: string; ruolo: string; istruzioni: string }
interface DefSquadra { nome: string; membri: DefMembro[]; /** a cosa lavora tutta la squadra */ obiettivo?: string }

interface Compito {
  testo: string;
  /** "capo" o l'id del collega che l'ha passato */
  da: string;
  /** chi aspetta il risultato (un collega); senza, il risultato si annuncia a voce */
  fatto?: (ok: boolean, testo: string) => void;
  /** dall'agenda, si ripete: se non c'è niente di nuovo il membro risponde NIENTE e Jarvis tace */
  programmato?: boolean;
}

/** La risposta di un compito programmato quando non c'è niente da dire. */
export const NIENTE = /^\W*niente\W*$/i;

interface Membro extends DefMembro {
  id: string;
  squadra: string;
  cartella: string;
  colore: string;
  token: string;
  stato: InfoMembro["stato"];
  coda: Compito[];
  compito?: string;
  da?: string;
  ultimo?: string;
  fa?: InfoMembro["fa"];
  risultato?: string;
  inizio?: number;
  passi: InfoMembro["passi"];
  nomiPassi: string[];
  agente?: Agente;
  sessione?: string;
}

export interface EventiSquadre {
  aggiorna(lista: InfoSquadra[]): void;
  /** Un compito dato dal capo è finito: da annunciare a voce. */
  finito(m: InfoMembro, squadra: string, riassunto: string, ok: boolean): void;
  permesso(m: InfoMembro, squadra: string, req: RequestPermissionRequest): Promise<RequestPermissionResponse>;
  attivita(tipo: string, testo: string): void;
}

export interface OpzioniSquadre {
  cartella: string;
  fileSessioni: string;
  cervello: () => Cervello;
  /** quanti agenti possono lavorare insieme, e quanti operai lo stanno già facendo */
  max: () => number;
  altriAttivi: () => number;
  mcp: (token: string, http: boolean) => McpServer[];
  /** impronta dei connettori, per la firma della sessione */
  connettori?: () => string;
  /** strumenti MCP dei membri: entrano nella firma della sessione */
  strumenti: unknown;
  nomeCapo: () => string;
  lingua: () => string;
  /** la finestra del browser del membro, da chiudere quando il membro sparisce */
  chiudiFinestra: (id: string) => void;
  extra?: ExtraAgente;
}

const COLORI = ["#F472B6", "#34D399", "#FBBF24", "#A78BFA", "#60A5FA", "#FB923C", "#22D3EE", "#E879F9"];
const LINGUE: Record<string, string> = { it: "italiano", en: "inglese", es: "spagnolo", fr: "francese", de: "tedesco", pt: "portoghese" };
const ATTESA_COLLEGA_MS = 10 * 60_000;
const MAX_MEMBRI = 8;

export function slug(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 40);
}

/** Chi è e come lavora un membro: va nel system prompt e nei suoi CLAUDE.md / AGENTS.md. */
export function istruzioniMembro(m: DefMembro, squadra: string, capo: string, lingua: string, obiettivo = "") {
  const l = LINGUE[lingua] ?? `la lingua con codice "${lingua}"`;
  return [
    `Sei ${m.nome}, membro della squadra "${squadra}" di ${capo}, l'assistente vocale dell'utente. Il tuo ruolo: ${m.ruolo}.`,
    obiettivo.trim() ? `L'obiettivo di tutta la squadra: ${obiettivo.trim()}. Ogni compito serve a questo; se vedi qualcosa che lo aiuta, dillo nel risultato.` : "",
    m.istruzioni.trim() ? `Istruzioni del tuo ruolo:\n${m.istruzioni.trim()}` : "",
    `Lavori in background: l'utente non legge i tuoi passaggi. Il tuo ultimo messaggio è il risultato e ${capo} lo riferisce a voce: breve (due o quattro frasi), in ${l}, senza markdown.`,
    `Questa cartella è tua. memoria.md è la tua memoria: leggila all'inizio di ogni compito e aggiungi quello che conviene ricordare la prossima volta (anche con lo strumento ricorda).`,
    `Il web: hai una finestra di Chrome tutta tua (strumenti browser_*), separata da quelle dei colleghi, che lavorano in parallelo. Gli accessi ai siti li fa l'utente: se serve, chiediglielo nel risultato. Mai password, mai aggirare captcha. Chiudi la tua finestra quando hai finito, a meno che l'utente debba vedere la pagina.`,
    `Lavoro di squadra: con passa_a_collega dai un compito a un collega (con aspetta=true ricevi il suo risultato e continui). Numeri e confronti da far vedere: lavagna_metti.`,
  ].filter(Boolean).join("\n\n");
}

export class Squadre {
  private squadre = new Map<string, DefSquadra>();
  private membri = new Map<string, Membro>();
  private perToken = new Map<string, string>();
  private base: string;

  constructor(private o: OpzioniSquadre, private ev: EventiSquadre) {
    this.base = join(o.cartella, "squadre");
    this.carica();
  }

  // ---------------- definizione ----------------

  private carica() {
    if (!existsSync(this.base)) return;
    for (const d of readdirSync(this.base, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name.startsWith(".")) continue;
      const f = join(this.base, d.name, "squadra.json");
      try {
        const s = JSON.parse(readFileSync(f, "utf8")) as DefSquadra;
        if (!s?.nome || !Array.isArray(s.membri)) continue;
        this.squadre.set(d.name, { nome: String(s.nome), obiettivo: typeof s.obiettivo === "string" ? s.obiettivo.slice(0, 600) : undefined, membri: s.membri.slice(0, MAX_MEMBRI).map((m) => ({ nome: String(m.nome), ruolo: String(m.ruolo ?? ""), istruzioni: String(m.istruzioni ?? "") })) });
        for (const m of this.squadre.get(d.name)!.membri) this.prepara(d.name, m);
      } catch { /* squadra.json rotto: la si salta */ }
    }
  }

  /** Crea la squadra o aggiunge/aggiorna i membri (stesso nome = stesso membro). */
  crea(nome: string, membri: DefMembro[], obiettivo?: string): string {
    const id = slug(nome);
    if (!id) throw new Error("serve il nome della squadra");
    if (!membri.length) throw new Error("serve almeno un membro: {nome, ruolo, istruzioni}");
    const s: DefSquadra = this.squadre.get(id) ?? { nome: nome.trim(), membri: [] };
    if (typeof obiettivo === "string" && obiettivo.trim()) s.obiettivo = obiettivo.trim().slice(0, 600);
    for (const m of membri) {
      const def = { nome: String(m.nome ?? "").trim().slice(0, 40), ruolo: String(m.ruolo ?? "").trim().slice(0, 200), istruzioni: String(m.istruzioni ?? "").trim().slice(0, 4000) };
      if (!slug(def.nome)) throw new Error("ogni membro ha bisogno di un nome");
      const i = s.membri.findIndex((x) => slug(x.nome) === slug(def.nome));
      if (i >= 0) s.membri[i] = def;
      else if (s.membri.length >= MAX_MEMBRI) throw new Error(`al massimo ${MAX_MEMBRI} membri per squadra`);
      else s.membri.push(def);
    }
    this.squadre.set(id, s);
    mkdirSync(join(this.base, id), { recursive: true });
    writeFileSync(join(this.base, id, "squadra.json"), JSON.stringify(s, null, 2));
    for (const m of s.membri) this.prepara(id, m);
    this.aggiorna();
    this.ev.attivita("squadra", `${s.nome}: ${s.membri.map((m) => m.nome).join(", ")}`);
    return `Squadra «${s.nome}» pronta in squadre/${id}: ${s.membri.map((m) => `${m.nome} (${m.ruolo})`).join(", ")}.`;
  }

  /** Cartella, istruzioni e stato di un membro. */
  private prepara(squadra: string, def: DefMembro) {
    const id = `${squadra}/${slug(def.nome)}`;
    const cartella = join(this.base, squadra, slug(def.nome));
    const dentro = relative(this.base, resolve(cartella));
    if (dentro.startsWith("..")) throw new Error("cartella fuori da squadre/");
    mkdirSync(cartella, { recursive: true });
    const testo = istruzioniMembro(def, this.squadre.get(squadra)?.nome ?? squadra, this.o.nomeCapo(), this.o.lingua(), this.squadre.get(squadra)?.obiettivo);
    for (const f of ["CLAUDE.md", "AGENTS.md"]) writeFileSync(join(cartella, f), `${testo}\n`);
    const mem = join(cartella, "memoria.md");
    if (!existsSync(mem)) writeFileSync(mem, `# Memoria di ${def.nome}\n\n`);
    if (!existsSync(join(cartella, ".git"))) void $`git init -q`.cwd(cartella).nothrow().quiet();
    const c = this.membri.get(id);
    if (c) { Object.assign(c, def); return; }
    const token = randomBytes(24).toString("hex");
    this.perToken.set(token, id);
    this.membri.set(id, {
      ...def, id, squadra, cartella, token, colore: COLORI[this.membri.size % COLORI.length]!,
      stato: "fermo", coda: [], passi: [], nomiPassi: [],
    });
  }

  /** Toglie un membro o tutta la squadra. Le cartelle vanno in squadre/.archivio, non si cancella niente. */
  async togli(squadra: string, membro?: string): Promise<string> {
    const id = this.trovaSquadra(squadra);
    const s = this.squadre.get(id)!;
    const via = membro ? [this.trovaMembro(id, membro)] : this.diSquadra(id);
    for (const m of via) {
      for (const c of m.coda) c.fatto?.(false, `${m.nome} è stato tolto dalla squadra.`);
      m.coda = [];
      await m.agente?.chiudi().catch(() => {});
      this.o.chiudiFinestra(m.id);
      this.membri.delete(m.id);
      this.perToken.delete(m.token);
    }
    // dimentica anche le sessioni: un membro nuovo con lo stesso nome parte da zero
    const sessioni = this.leggiSessioni();
    for (const m of via) delete sessioni[m.id];
    if (existsSync(this.o.fileSessioni)) writeFileSync(this.o.fileSessioni, JSON.stringify(sessioni, null, 2));
    const quando = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const archivio = join(this.base, ".archivio");
    mkdirSync(archivio, { recursive: true });
    if (membro) {
      const m = via[0]!;
      s.membri = s.membri.filter((x) => slug(x.nome) !== slug(m.nome));
      writeFileSync(join(this.base, id, "squadra.json"), JSON.stringify(s, null, 2));
      renameSync(m.cartella, join(archivio, `${id}-${slug(m.nome)}-${quando}`));
    } else {
      this.squadre.delete(id);
      renameSync(join(this.base, id), join(archivio, `${id}-${quando}`));
    }
    this.aggiorna();
    return membro ? `${via[0]!.nome} tolto dalla squadra «${s.nome}» (cartella in squadre/.archivio).` : `Squadra «${s.nome}» tolta (cartelle in squadre/.archivio).`;
  }

  private trovaSquadra(nome: string) {
    const id = slug(nome);
    if (this.squadre.has(id)) return id;
    const simile = [...this.squadre.keys()].find((k) => k.includes(id) || id.includes(k));
    if (simile && id) return simile;
    throw new Error(`non c'è una squadra «${nome}». Squadre: ${[...this.squadre.values()].map((s) => s.nome).join(", ") || "nessuna"}`);
  }

  private trovaMembro(squadra: string, nome: string) {
    const m = this.membri.get(`${squadra}/${slug(nome)}`)
      ?? this.diSquadra(squadra).find((x) => slug(x.ruolo).includes(slug(nome)) || slug(x.nome).includes(slug(nome)));
    if (!m) throw new Error(`nella squadra non c'è «${nome}». Membri: ${this.diSquadra(squadra).map((x) => `${x.nome} (${x.ruolo})`).join(", ")}`);
    return m;
  }

  private diSquadra(squadra: string) { return [...this.membri.values()].filter((m) => m.squadra === squadra); }

  // ---------------- lavoro ----------------

  /** Il nome giusto di squadra e membro (per l'agenda); errore se non ci sono. */
  risolvi(squadra: string, membro: string): { squadra: string; membro: string } {
    const id = this.trovaSquadra(squadra);
    return { squadra: this.squadre.get(id)!.nome, membro: this.trovaMembro(id, membro).nome };
  }

  esiste(squadra: string, membro: string): boolean {
    try { this.risolvi(squadra, membro); return true; } catch { return false; }
  }

  /** Il membro non lavora e non ha niente in coda: un compito programmato può partire. */
  libero(squadra: string, membro: string): boolean {
    try {
      const m = this.trovaMembro(this.trovaSquadra(squadra), membro);
      return !m.agente && !m.coda.length;
    } catch { return false; }
  }

  /** Dal capo (o dall'agenda, `programmato`): un compito a un membro. */
  assegna(squadra: string, membro: string, compito: string, programmato = false): string {
    if (!compito.trim()) throw new Error("serve il compito");
    const m = this.trovaMembro(this.trovaSquadra(squadra), membro);
    m.coda.push({ testo: compito.trim(), da: "capo", programmato });
    const subito = this.avanza().includes(m);
    this.aggiorna();
    return subito
      ? `${m.nome} ci lavora. Il risultato verrà annunciato a voce quando finisce.`
      : `${m.nome} è occupato o ci sono già ${this.o.max()} agenti al lavoro: il compito è in coda (${m.coda.length}°) e partirà da solo.`;
  }

  /** Da un membro: un compito a un collega della stessa squadra; con `aspetta`, ne restituisce il risultato. */
  async passa(daId: string, collega: string, compito: string, aspetta: boolean): Promise<string> {
    const da = this.membri.get(daId);
    if (!da) throw new Error("membro sconosciuto");
    const a = this.trovaMembro(da.squadra, collega);
    if (a.id === da.id) throw new Error("questo sei tu");
    if (!compito.trim()) throw new Error("serve il compito");
    this.ev.attivita(`${da.nome} → ${a.nome}`, compito.slice(0, 80));
    if (!aspetta) {
      a.coda.push({ testo: compito.trim(), da: da.id });
      this.avanza();
      this.aggiorna();
      return `${a.nome} ci lavora; il suo risultato verrà annunciato all'utente.`;
    }
    if (a.stato === "aspetta") throw new Error(`${a.nome} sta già aspettando un collega: per non bloccarvi a vicenda, passagli il compito senza aspettare`);
    const prima = da.stato;
    da.stato = "aspetta"; // aspettare non consuma: libera il posto per il collega
    const risultato = new Promise<string>((ok) => {
      const timer = setTimeout(() => ok(`${a.nome} non ha ancora finito dopo 10 minuti: il suo risultato verrà annunciato all'utente.`), ATTESA_COLLEGA_MS);
      a.coda.push({ testo: compito.trim(), da: da.id, fatto: (riuscito, testo) => { clearTimeout(timer); ok(riuscito ? `Risultato di ${a.nome}:\n${testo}` : `${a.nome} si è fermato: ${testo}`); } });
    });
    this.avanza();
    this.aggiorna();
    try { return await risultato; } finally {
      if (da.stato === "aspetta") da.stato = prima;
      this.aggiorna();
    }
  }

  /** Quanti membri stanno consumando l'abbonamento adesso. */
  attivi() { return [...this.membri.values()].filter((m) => m.stato === "lavora" || m.stato === "permesso").length; }

  /** Fa partire i compiti in coda finché c'è posto. Restituisce chi è partito. */
  avanza(): Membro[] {
    const partiti: Membro[] = [];
    for (const m of this.membri.values()) {
      if (!m.coda.length || m.agente) continue;
      if (this.attivi() + this.o.altriAttivi() >= this.o.max()) { m.stato = "in_coda"; continue; }
      const c = m.coda.shift()!;
      partiti.push(m);
      void this.lavora(m, c);
    }
    return partiti;
  }

  private firma(m: Membro, istruzioni: string) {
    const h = createHash("sha256");
    h.update(istruzioni);
    h.update(JSON.stringify(this.o.strumenti));
    h.update(this.o.connettori?.() ?? "");
    return h.digest("hex").slice(0, 16);
  }

  private leggiSessioni(): Record<string, { sid: string; firma: string; cervello: string }> {
    try { return existsSync(this.o.fileSessioni) ? JSON.parse(readFileSync(this.o.fileSessioni, "utf8")) : {}; } catch { return {}; }
  }

  private async lavora(m: Membro, c: Compito) {
    const cervello = this.o.cervello();
    Object.assign(m, { stato: "lavora", fa: "ragiona", compito: c.testo, da: c.da, inizio: Date.now(), passi: [], nomiPassi: [], ultimo: undefined });
    this.aggiorna();
    const nomeDa = c.da === "capo" ? this.o.nomeCapo() : this.membri.get(c.da)?.nome ?? "un collega";
    this.ev.attivita(m.nome, `parte: ${c.testo.slice(0, 80)}`);
    let ok = false;
    let testo = "";
    const agente = new Agente({
      ...this.o.extra?.(`${m.nome} · ${this.squadre.get(m.squadra)?.nome ?? m.squadra}`),
      cervello,
      cartella: m.cartella,
      permesso: async (req) => {
        m.stato = "permesso"; this.aggiorna();
        try { return await this.ev.permesso(this.info1(m), this.squadre.get(m.squadra)?.nome ?? m.squadra, req); } finally {
          if (m.stato === "permesso") { m.stato = "lavora"; this.aggiorna(); }
        }
      },
    });
    m.agente = agente;
    try {
      await agente.avvia();
      const mcp = this.o.mcp(m.token, agente.mcpHttp);
      const istruzioni = istruzioniMembro(m, this.squadre.get(m.squadra)?.nome ?? m.squadra, this.o.nomeCapo(), this.o.lingua(), this.squadre.get(m.squadra)?.obiettivo);
      const firma = this.firma(m, istruzioni);
      const salvate = this.leggiSessioni();
      const s = salvate[m.id];
      let sid: string | null = null;
      if (s && s.firma === firma && s.cervello === cervello && (await agente.riprendiSessione(s.sid, m.cartella, mcp, istruzioni))) sid = s.sid;
      sid ??= await agente.nuovaSessione(m.cartella, mcp, istruzioni);
      writeFileSync(this.o.fileSessioni, JSON.stringify({ ...this.leggiSessioni(), [m.id]: { sid, firma, cervello } }, null, 2));
      m.sessione = sid;
      const colleghi = this.diSquadra(m.squadra).filter((x) => x.id !== m.id).map((x) => `- ${x.nome}: ${x.ruolo}`).join("\n");
      const ripete = c.programmato
        ? "\n\nÈ un compito programmato che si ripete: guarda solo quello che è cambiato dall'ultima volta (la tua memoria.md e questa conversazione lo dicono). Se non c'è niente di nuovo da dire all'utente, rispondi solo: NIENTE."
        : "";
      const messaggio = `${c.programmato ? "Compito programmato" : `Compito da ${nomeDa}`}:\n${c.testo}${ripete}${colleghi ? `\n\nI tuoi colleghi nella squadra:\n${colleghi}` : ""}`;
      const motivo = await agente.prompt(sid, messaggio, (u) => {
        switch (u.sessionUpdate) {
          case "agent_message_chunk":
            if (u.content.type === "text") testo += u.content.text;
            break;
          case "agent_thought_chunk":
            if (m.fa !== "ragiona") { m.fa = "ragiona"; this.aggiorna(); }
            break;
          case "plan":
            m.passi = u.entries.map((e) => (e.status === "completed" ? "fatto" : e.status === "in_progress" ? "in_corso" : "da_fare"));
            m.nomiPassi = u.entries.map((e) => e.content.slice(0, 80));
            this.aggiorna();
            break;
          case "tool_call":
            m.ultimo = u.title;
            m.fa = faDaStrumento(u.kind, u.title);
            testo = ""; // conta il testo dopo l'ultimo strumento: è il risultato
            this.ev.attivita(m.nome, u.title);
            this.aggiorna();
            break;
        }
      });
      ok = motivo === "end_turn";
    } catch (e) {
      testo = String(e instanceof Error ? e.message : e);
    } finally {
      await agente.chiudi().catch(() => {});
      m.agente = undefined;
    }
    testo = testo.trim();
    Object.assign(m, { stato: ok ? "fermo" : "errore", risultato: testo.slice(0, 400), compito: undefined });
    if (ok) m.passi = m.passi.map(() => "fatto");
    if (c.fatto) c.fatto(ok, testo);
    else if (c.programmato && ok && NIENTE.test(testo)) this.ev.attivita(m.nome, "niente di nuovo");
    else this.ev.finito(this.info1(m), this.squadre.get(m.squadra)?.nome ?? m.squadra, testo, ok);
    this.avanza();
    this.aggiorna();
  }

  // ---------------- stato ----------------

  /** Il capo ha cambiato nome: le istruzioni dei membri lo nominano. */
  rinomina() { for (const [id, s] of this.squadre) for (const m of s.membri) this.prepara(id, m); }

  /** Id del membro a cui appartiene il token MCP. */
  diToken(token: string) { return this.perToken.get(token); }

  guidatore(id: string) {
    const m = this.membri.get(id);
    return m ? { nome: m.nome, colore: m.colore } : null;
  }

  /** Per la memoria del membro (strumento ricorda). */
  cartellaDi(id: string) { return this.membri.get(id)?.cartella; }

  private info1(m: Membro): InfoMembro {
    return {
      id: m.id, nome: m.nome, ruolo: m.ruolo, stato: m.stato, colore: m.colore, coda: m.coda.length,
      compito: m.compito, ultimo: m.ultimo, fa: m.fa, risultato: m.risultato, inizio: m.inizio, passi: m.passi, nomiPassi: m.nomiPassi,
    };
  }

  info(): InfoSquadra[] {
    return [...this.squadre.entries()].map(([id, s]) => ({ id, nome: s.nome, obiettivo: s.obiettivo, membri: this.diSquadra(id).map((m) => this.info1(m)) }));
  }

  private aggiorna() { this.ev.aggiorna(this.info()); }

  stato(): string {
    if (!this.squadre.size) return "Nessuna squadra. Si crea con squadra_crea.";
    return this.info().map((s) => [`Squadra «${s.nome}» (squadre/${s.id})${s.obiettivo ? `, obiettivo: ${s.obiettivo}` : ""}:`, ...s.membri.map((m) =>
      `- ${m.nome}, ${m.ruolo}: ${m.stato}${m.compito ? `, su «${m.compito.slice(0, 80)}»` : ""}${m.coda ? `, ${m.coda} in coda` : ""}${m.risultato && !m.compito ? `. Ultimo risultato: ${m.risultato.slice(0, 160)}` : ""}`)].join("\n")).join("\n\n");
  }

  async fermaTutti() {
    await Promise.all([...this.membri.values()].map((m) => m.agente?.chiudi().catch(() => {})));
  }

  /** La modalità dei permessi nuova vale subito anche per i membri al lavoro. */
  async impostaModo(id: string) {
    await Promise.all([...this.membri.values()].map((m) => (m.agente && m.sessione ? m.agente.impostaModo(m.sessione, id).catch(() => false) : false)));
  }
}
