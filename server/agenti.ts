// Cervelli supportati: quale CLI ufficiale lanciare in modalità ACP e con quale ambiente.
// Jarvis non legge né tocca credenziali: lancia solo il CLI, che usa il login già fatto dall'utente.
import { trova } from "./percorso.ts";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export const CERVELLI = ["claude", "codex", "grok", "opencode"] as const;
export type Cervello = (typeof CERVELLI)[number];

export const COMANDI: Record<Cervello, string[]> = {
  claude: ["npx", "-y", "@agentclientprotocol/claude-agent-acp"],
  codex: ["npx", "-y", "@agentclientprotocol/codex-acp"],
  // Grok Build (SuperGrok / X Premium+): login con `grok login`
  grok: ["grok", "agent", "stdio"],
  // OpenCode: ChatGPT, SuperGrok, OpenCode Zen o modelli locali di Ollama (`ollama/...`).
  // Mai l'abbonamento Claude: le regole di Anthropic non lo permettono fuori da Claude Code.
  opencode: ["opencode", "acp"],
};

/** Il file di istruzioni che legge ogni agente (Claude Code legge CLAUDE.md, gli altri AGENTS.md). */
export const FILE_ISTRUZIONI: Record<Cervello, string> = { claude: "CLAUDE.md", codex: "AGENTS.md", grok: "AGENTS.md", opencode: "AGENTS.md" };

/**
 * Comandi nel terminale che chiedono sempre il permesso a voce: cancellare, sovrascrivere, cambiare
 * permessi, pubblicare, installare, scaricare ed eseguire. Tutto il resto (leggere, cercare, `date`,
 * `ls`, `git status`, i test) parte da solo, come con Claude e Codex.
 */
export const COMANDI_RISCHIOSI = [
  "rm *", "rmdir *", "mv *", "dd *", "truncate *", "shred *", "chmod *", "chown *", "sudo *", "su *",
  "kill *", "killall *", "pkill *", "shutdown *", "reboot *", "launchctl *", "defaults write *",
  "git push*", "git reset --hard*", "git clean*", "git checkout -- *", "git rebase*", "git branch -D*",
  "npm publish*", "npm install -g*", "bun add -g*", "pip install*", "brew *", "curl *", "wget *",
  "* | sh*", "* | bash*", "* | zsh*", "ssh *", "scp *", "rsync *", "osascript *", "crontab *", "find * -delete*", "find * -exec*",
];

/**
 * Ambiente in più per agente. OpenCode di default fa tutto senza chiedere: con Jarvis chiede a voce
 * per i comandi rischiosi e per tutto quello che sta fuori dalla cartella di lavoro. In OpenCode vince
 * l'ultima regola che corrisponde, quindi "*" va per primo. "Sì, sempre" vale per il resto della sessione.
 */
/**
 * OpenCode non ha modalità ACP: Jarvis ne offre due sue, che cambiano la config passata
 * all'avvio (cambiarle riavvia l'agente).
 */
export const MODI_OPENCODE: Modo[] = [
  { id: "chiedi", name: "Chiedi i comandi rischiosi", description: "Cancellare, installare, scaricare e tutto fuori dalla cartella di lavoro passano dal permesso a voce." },
  { id: "liberi", name: "Tutto permesso", description: "Fa tutto senza chiedere." },
];

export interface Modo { id: string; name: string; description?: string | null }

export function ambienteExtra(c: Cervello, liberi: boolean, ollama: string[] = []): Record<string, string> {
  if (c !== "opencode") return {};
  return {
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      permission: liberi
        ? { bash: "allow", edit: "allow", webfetch: "allow", external_directory: "allow" }
        : { bash: { "*": "allow", ...Object.fromEntries(COMANDI_RISCHIOSI.map((x) => [x, "ask"])) }, edit: "allow", webfetch: "allow", external_directory: "ask" },
      // OpenCode vede i modelli di Ollama solo se gli si dice dove sono (come nella sua guida)
      ...(ollama.length ? {
        provider: {
          ollama: {
            npm: "@ai-sdk/openai-compatible",
            name: "Ollama",
            options: { baseURL: `${OLLAMA}/v1` },
            models: Object.fromEntries(ollama.map((n) => [n, { name: n }])),
          },
        },
      } : {}),
    }),
  };
}

const OLLAMA = "http://127.0.0.1:11434";

/** I modelli già scaricati in Ollama, dalla sua API locale; vuoto se Ollama non c'è o non gira. */
export async function modelliOllama(url = OLLAMA): Promise<string[]> {
  try {
    const r = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(1000) });
    if (!r.ok) return [];
    const j = (await r.json()) as { models?: { name?: unknown }[] };
    return (j.models ?? []).map((m) => (typeof m.name === "string" ? m.name : "")).filter((n) => /^[\w.:\/-]{1,120}$/.test(n)).slice(0, 50);
  } catch {
    return [];
  }
}

/** Anche con i permessi liberi Jarvis chiede prima di spendere soldi. */
export const PAGAMENTO = /\b(paga|pagare|pagamento|paghi|pay|payment|acquista|acquisto|compra|buy|checkout|bonifico|trasferisci|transfer|abbonati)\b/i;

/**
 * Una modalità in cui l'agente fa tutto senza chiedere (Claude bypassPermissions, Codex accesso
 * completo, OpenCode "liberi"): allora anche Jarvis non chiede per il browser e lo schermo.
 */
export function modoLibero(id: string | undefined): boolean {
  return !!id && /bypass|full.?access|yolo|dangerous|^liberi$/i.test(id);
}

/** Il CLI c'è? (Claude e Codex passano da npx, che scarica l'adattatore ACP ufficiale.) */
export function installato(c: Cervello): boolean {
  const cmd = COMANDI[c][0]!;
  // Claude e Codex passano da un adattatore ACP che gira con npx: senza Node.js non partono
  return trova(cmd) !== null;
}

/**
 * Variabili che farebbero usare le API a pagamento invece dell'abbonamento.
 * Le togliamo tutte per ogni agente: a nessuno servono quelle degli altri.
 */
const DA_TOGLIERE = [/^ANTHROPIC_/, /^OPENAI_API_KEY$/, /^CODEX_API_KEY$/, /^XAI_API_KEY$/,
  // e ogni altra chiave di API nell'ambiente (Gemini, DashScope, OpenRouter...): OpenCode le userebbe
  // in silenzio, a pagamento. Chi vuole un provider a chiave fa `opencode auth login`.
  /_API_KEY$/, /^GOOGLE_GENERATIVE_AI_/, /^DASHSCOPE_/, /^OPENROUTER_/, /^GROQ_/, /^MISTRAL_/, /^DEEPSEEK_/];

/**
 * Marcatori di una sessione Claude Code in corso (se Jarvis viene avviato da un terminale
 * dentro Claude Code durante lo sviluppo). Non sono credenziali, ma confondono il figlio.
 */
const MARCATORI_SESSIONE = [/^CLAUDECODE$/, /^CLAUDE_CODE_/, /^CLAUDE_PID$/, /^CLAUDE_EFFORT$/];

// Gli agenti lavorano nella loro cartella e non devono aprire niente sullo schermo dell'utente
// (browser, TextEdit, app). Le istruzioni lo dicono, ma un agente può ignorarle: davanti al PATH
// del figlio mettiamo un "open" (e "xdg-open") che rifiuta e spiega perché.
const RIFIUTO = "Jarvis: aprire file, link o app sul computer dell'utente non è permesso. Rispondi a voce con quello che serve.";
let cartellaBlocchi: string | null = null;
function blocchi() {
  if (process.platform === "win32") return null;
  if (cartellaBlocchi && existsSync(cartellaBlocchi)) return cartellaBlocchi;
  const d = mkdtempSync(join(tmpdir(), "jarvis-blocchi-"));
  for (const nome of ["open", "xdg-open"]) {
    const f = join(d, nome);
    writeFileSync(f, `#!/bin/sh\necho "${RIFIUTO}" >&2\nexit 1\n`);
    chmodSync(f, 0o755);
  }
  process.on("exit", () => rmSync(d, { recursive: true, force: true }));
  return (cartellaBlocchi = d);
}

export function ambientePulito(base: Record<string, string | undefined> = process.env) {
  const env: Record<string, string> = {};
  const tolte: string[] = [];
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (DA_TOGLIERE.some((r) => r.test(k)) || MARCATORI_SESSIONE.some((r) => r.test(k))) { tolte.push(k); continue; }
    env[k] = v;
  }
  const b = blocchi();
  if (b) env.PATH = `${b}${delimiter}${env.PATH ?? ""}`;
  return { env, tolte };
}
