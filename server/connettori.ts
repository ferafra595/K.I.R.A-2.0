// Connettori: server MCP che l'utente aggiunge a Jarvis (GitHub, Notion, Home Assistant...).
// Valgono per ogni cervello: Jarvis li passa in session/new al capo, agli operai e alle squadre.
//
// Nella config (`connettori` in .jarvis/config.yaml) non ci sono mai segreti: un valore come
// "Bearer ${GITHUB_TOKEN}" prende la chiave dal .env nei dati dell'app (fuori dalla cartella di
// lavoro) solo quando la sessione parte. Le chiavi degli agenti non si possono mai usare.
import type { McpServer } from "./acp.ts";
import type { InfoConnettore, PresetConnettore } from "./protocollo.ts";

export interface Connettore {
  nome: string;
  attivo: boolean;
  /** stdio: il programma che l'agente avvia */
  comando?: string;
  argomenti?: string[];
  ambiente?: Record<string, string>;
  /** http: l'indirizzo del server MCP */
  url?: string;
  intestazioni?: Record<string, string>;
  /** id del catalogo da cui viene, se c'è */
  da?: string;
}

export interface Preset {
  id: string;
  nome: string;
  descrizione: string;
  /** dove si prende la chiave */
  come: string;
  connettore: Omit<Connettore, "nome" | "attivo" | "da">;
  /** il preset chiede un indirizzo (Home Assistant): `{URL}` nell'url si sostituisce */
  chiediUrl?: string;
}

/** Server MCP mantenuti dai loro autori, senza abbonamenti in più. */
export const CATALOGO: Preset[] = [
  {
    id: "github", nome: "GitHub", descrizione: "repository, issue e pull request",
    come: "un token da github.com/settings/tokens",
    connettore: { url: "https://api.githubcopilot.com/mcp/", intestazioni: { Authorization: "Bearer ${GITHUB_TOKEN}" } },
  },
  {
    id: "notion", nome: "Notion", descrizione: "pagine e database del tuo spazio",
    come: "il token di un'integrazione interna da notion.so/profile/integrations, con le pagine condivise con lei",
    connettore: { comando: "npx", argomenti: ["-y", "@notionhq/notion-mcp-server"], ambiente: { NOTION_TOKEN: "${NOTION_TOKEN}" } },
  },
  {
    id: "home-assistant", nome: "Home Assistant", descrizione: "luci, prese e sensori di casa",
    come: "un token di lunga durata dal tuo profilo, con l'integrazione Model Context Protocol Server attiva",
    chiediUrl: "indirizzo di Home Assistant, es. http://homeassistant.local:8123",
    connettore: { url: "{URL}/api/mcp", intestazioni: { Authorization: "Bearer ${HASS_TOKEN}" } },
  },
  {
    id: "brave", nome: "Brave Search", descrizione: "ricerche sul web",
    come: "una chiave gratuita da brave.com/search/api",
    connettore: { comando: "npx", argomenti: ["-y", "@brave/brave-search-mcp-server"], ambiente: { BRAVE_API_KEY: "${BRAVE_API_KEY}" } },
  },
  {
    id: "context7", nome: "Context7", descrizione: "documentazione aggiornata delle librerie di codice",
    come: "niente chiave",
    connettore: { comando: "npx", argomenti: ["-y", "@upstash/context7-mcp"] },
  },
];

/** Il catalogo per le Impostazioni, con le chiavi che ognuno chiede. */
export function catalogoVista(): PresetConnettore[] {
  return CATALOGO.map((p) => ({ id: p.id, nome: p.nome, descrizione: p.descrizione, come: p.come, chiediUrl: p.chiediUrl,
    chiavi: chiaviDi({ nome: p.id, attivo: true, ...p.connettore }) }));
}

/** Chiavi che un connettore non può mai chiedere: sono degli agenti, e userebbero le API a pagamento. */
const VIETATE = [/^ANTHROPIC_/, /^OPENAI_API_KEY$/, /^CODEX_API_KEY$/, /^XAI_API_KEY$/, /^CLAUDE_/];

export function chiaveVietata(nome: string) { return VIETATE.some((r) => r.test(nome)); }

const RIF = /\$\{([A-Z][A-Z0-9_]*)\}/g;

/** Le chiavi del .env che un connettore usa. */
export function chiaviDi(c: Connettore): string[] {
  const testi = [...Object.values(c.ambiente ?? {}), ...Object.values(c.intestazioni ?? {})];
  return [...new Set(testi.flatMap((t) => [...t.matchAll(RIF)].map((m) => m[1]!)))];
}

function risolvi(testo: string, chiave: (n: string) => string | undefined): string {
  return testo.replace(RIF, (_, n: string) => (chiaveVietata(n) ? "" : chiave(n) ?? ""));
}

export function nomeConnettore(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const n = v.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  // "jarvis" è il server MCP di Jarvis
  return n && n !== "jarvis" ? n : null;
}

const testi = (v: unknown, max: number) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max).map((x) => x.slice(0, 400)) : undefined;
function mappa(v: unknown): Record<string, string> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v).slice(0, 20)) if (/^[A-Za-z0-9_-]{1,60}$/.test(k) && typeof x === "string") out[k] = x.slice(0, 400);
  return out;
}

/** Ripulisce i connettori letti dal YAML o arrivati dalle Impostazioni. */
export function leggiConnettori(v: unknown): Connettore[] {
  if (!Array.isArray(v)) return [];
  const visti = new Set<string>();
  const out: Connettore[] = [];
  for (const x of v.slice(0, 30)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const nome = nomeConnettore(o.nome);
    if (!nome || visti.has(nome)) continue;
    const url = typeof o.url === "string" && /^https?:\/\//.test(o.url) ? o.url.slice(0, 400) : undefined;
    const comando = typeof o.comando === "string" && o.comando.trim() ? o.comando.trim().slice(0, 200) : undefined;
    if (!url && !comando) continue;
    visti.add(nome);
    const c: Connettore = { nome, attivo: o.attivo !== false && o.attivo !== "no" };
    if (url) { c.url = url; const h = mappa(o.intestazioni); if (h) c.intestazioni = h; }
    else {
      c.comando = comando;
      c.argomenti = testi(o.argomenti, 40) ?? [];
      const a = mappa(o.ambiente);
      if (a) c.ambiente = a;
    }
    if (typeof o.da === "string") c.da = o.da.slice(0, 30);
    out.push(c);
  }
  return out;
}

/** Un connettore nuovo dal catalogo. */
export function daCatalogo(id: string, url?: string): Connettore | null {
  const p = CATALOGO.find((x) => x.id === id);
  if (!p) return null;
  const c: Connettore = { nome: p.id, attivo: true, da: p.id, ...structuredClone(p.connettore) };
  if (p.chiediUrl) {
    const base = (url ?? "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s]+$/.test(base)) return null;
    c.url = c.url!.replace("{URL}", base);
  }
  return c;
}

export interface Esito { server: McpServer[]; saltati: { nome: string; perche: string }[] }

/**
 * I server da passare in session/new. Quelli HTTP solo se l'agente li accetta; quelli a cui
 * manca una chiave restano fuori (meglio che un server che fallisce a ogni avvio).
 */
export function serverConnettori(lista: Connettore[], chiave: (n: string) => string | undefined, http: boolean): Esito {
  const esito: Esito = { server: [], saltati: [] };
  for (const c of lista) {
    if (!c.attivo) continue;
    const vietate = chiaviDi(c).filter(chiaveVietata);
    if (vietate.length) { esito.saltati.push({ nome: c.nome, perche: `chiave non permessa: ${vietate.join(", ")}` }); continue; }
    const mancano = chiaviDi(c).filter((n) => !chiave(n));
    if (mancano.length) { esito.saltati.push({ nome: c.nome, perche: `manca ${mancano.join(", ")} nel .env` }); continue; }
    if (c.url) {
      if (!http) { esito.saltati.push({ nome: c.nome, perche: "questo agente non accetta connettori via HTTP" }); continue; }
      esito.server.push({ type: "http", name: c.nome, url: c.url,
        headers: Object.entries(c.intestazioni ?? {}).map(([name, v]) => ({ name, value: risolvi(v, chiave) })) });
    } else if (c.comando) {
      esito.server.push({ name: c.nome, command: c.comando, args: c.argomenti ?? [],
        env: Object.entries(c.ambiente ?? {}).map(([name, v]) => ({ name, value: risolvi(v, chiave) })) });
    }
  }
  return esito;
}

/** Impronta dei connettori per la firma delle sessioni (senza i valori delle chiavi). */
export function impronta(lista: Connettore[], chiave: (n: string) => string | undefined) {
  return JSON.stringify(lista.filter((c) => c.attivo).map((c) => ({ ...c, pronte: chiaviDi(c).map((n) => !!chiave(n)) })));
}

export function infoConnettori(lista: Connettore[], chiave: (n: string) => string | undefined): InfoConnettore[] {
  return lista.map((c) => ({
    nome: c.nome, attivo: c.attivo, da: c.da,
    tipo: c.url ? "http" : "programma",
    dove: c.url ?? [c.comando, ...(c.argomenti ?? [])].join(" "),
    chiavi: chiaviDi(c).map((n) => ({ nome: n, presente: !chiaveVietata(n) && !!chiave(n) })),
  }));
}

/** Divide una riga di comando come la shell, con le virgolette ("a b" o 'a b'), senza eseguire niente. */
export function dividiComando(riga: string): string[] {
  const out: string[] = [];
  let cur = "", q: string | null = null, dentro = false;
  for (const ch of riga.trim()) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; dentro = true; continue; }
    if (/\s/.test(ch)) { if (cur || dentro) out.push(cur); cur = ""; dentro = false; continue; }
    cur += ch;
  }
  if (cur || dentro) out.push(cur);
  return out;
}

export interface Nuovo { connettore: Connettore; /** valori da mettere nel .env, mai nella config */ chiavi: Record<string, string> }

const nomeVariabile = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "C_$1").slice(0, 50);

/**
 * Un connettore scritto a mano nelle Impostazioni. `dove` è un indirizzo (http o https), una riga di
 * comando, oppure la configurazione JSON che i server MCP danno di solito ({"mcpServers": {...}}).
 * `chiave` (facoltativa) va nel .env: per un indirizzo diventa l'intestazione Authorization
 * (con "Bearer " davanti se non ha già uno schema), per un comando la variabile `variabile`.
 * I valori segreti trovati nel JSON finiscono anche loro nel .env, e nella config resta `${NOME}`.
 */
export function nuovoConnettore(dati: { nome?: string; dove?: string; chiave?: string; variabile?: string }): Nuovo | string {
  const dove = (dati.dove ?? "").trim();
  if (!dove) return "Scrivi l'indirizzo, il comando o la configurazione JSON del server";
  let o: Record<string, unknown>;
  let nomeJson: string | undefined;
  if (dove.startsWith("{")) {
    let j: unknown;
    try { j = JSON.parse(dove); } catch { return "Il JSON non si legge: controlla virgole e parentesi"; }
    let x = j as Record<string, unknown>;
    if (x && typeof x === "object" && x.mcpServers && typeof x.mcpServers === "object") x = x.mcpServers as Record<string, unknown>;
    if (x && typeof x === "object" && !("url" in x) && !("command" in x)) {
      const voci = Object.entries(x).filter(([, v]) => v && typeof v === "object");
      if (voci.length !== 1) return "Nel JSON ci dev'essere un server solo";
      nomeJson = voci[0]![0];
      x = voci[0]![1] as Record<string, unknown>;
    }
    o = { url: x.url, intestazioni: x.headers, comando: x.command, argomenti: x.args, ambiente: x.env };
  } else if (/^https?:\/\//i.test(dove)) {
    o = { url: dove };
  } else {
    const parti = dividiComando(dove);
    if (!parti.length) return "Comando vuoto";
    o = { comando: parti[0], argomenti: parti.slice(1) };
  }
  const nome = nomeConnettore(dati.nome || nomeJson || (typeof o.url === "string" ? new URL(o.url).hostname.split(".").slice(-2, -1)[0] : String(o.comando ?? "")));
  if (!nome) return "Dai un nome al connettore";
  const [c] = leggiConnettori([{ nome, attivo: true, ...o }]);
  if (!c) return typeof o.url === "string" ? "L'indirizzo deve iniziare con http:// o https://" : "Manca il comando";
  const chiavi: Record<string, string> = {};
  const base = nomeVariabile(nome);
  // segreti scritti in chiaro nel JSON: nel .env, e nella config il riferimento
  const sposta = (m: Record<string, string> | undefined, pref: string) => {
    for (const [k, v] of Object.entries(m ?? {})) {
      if (!v || /^\$\{[A-Z][A-Z0-9_]*\}$/.test(v)) continue;
      const n = pref ? `${base}_${nomeVariabile(k)}` : nomeVariabile(k);
      if (chiaveVietata(n)) return `${n}: è una chiave di un agente, non si può usare`;
      chiavi[n] = v;
      m![k] = `\${${n}}`;
    }
    return null;
  };
  const err = sposta(c.intestazioni, "h") ?? sposta(c.ambiente, "");
  if (err) return err;
  const segreto = (dati.chiave ?? "").trim();
  if (segreto) {
    if (c.url) {
      const n = `${base}_TOKEN`;
      chiavi[n] = /^\S+\s+\S/.test(segreto) ? segreto : `Bearer ${segreto}`;
      c.intestazioni = { ...c.intestazioni, Authorization: `\${${n}}` };
    } else {
      const n = nomeVariabile(dati.variabile ?? "");
      if (!n) return "Scrivi il nome della variabile in cui il programma si aspetta la chiave (per esempio API_KEY)";
      if (chiaveVietata(n)) return `${n}: è una chiave di un agente, non si può usare`;
      chiavi[n] = segreto;
      c.ambiente = { ...c.ambiente, [n]: `\${${n}}` };
    }
  }
  for (const [n, v] of Object.entries(chiavi)) if (/["\n\r]/.test(v)) return `${n}: la chiave non può contenere virgolette o a capo`;
  return { connettore: c, chiavi };
}
