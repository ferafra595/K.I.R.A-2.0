// Configurazione guidata al primo avvio: cosa c'è sul computer, quali agenti rispondono,
// i profili già pronti (ascolto + voce) e quello consigliato.
import { trova } from "./percorso.ts";
import { statfsSync } from "node:fs";
import { cpus, platform, totalmem } from "node:os";
import { Agente } from "./acp.ts";
import { CERVELLI, installato, type Cervello } from "./agenti.ts";
import type { Config } from "./config.ts";
import { CATALOGO, idAscolto, installato as modelloInstallato, mbDi, nomeAscolto, type IdModello } from "./modelli.ts";
import type { InfoMacchina, InfoProfilo, InfoVoceBenvenuto, StatoCervello } from "./protocollo.ts";
import { VOCI_CREATE_QWEN, VOCI_QWEN } from "./voce/qwen.ts";

/** Il computer: processore, memoria, spazio libero dove finiscono i modelli. */
export function macchina(cartella: string): InfoMacchina {
  const cpu = cpus()[0]?.model?.trim() ?? "";
  const appleSilicon = platform() === "darwin" && process.arch === "arm64";
  let liberoGb: number | undefined;
  try {
    const s = statfsSync(cartella);
    liberoGb = Math.round((Number(s.bavail) * Number(s.bsize)) / 1e9);
  } catch { /* non tutti i sistemi lo dicono */ }
  return {
    sistema: platform() === "darwin" ? "Mac" : platform() === "win32" ? "Windows" : "Linux",
    processore: cpu.replace(/\(R\)|\(TM\)|CPU|@.*$/g, "").replace(/\s+/g, " ").trim() || process.arch,
    appleSilicon,
    memoriaGb: Math.round(totalmem() / 2 ** 30),
    liberoGb,
    ollama: !!trova("ollama"),
    nvidia: !!trova("nvidia-smi"),
  };
}

/** Qwen va in tempo reale solo su un Mac Apple Silicon (MLX) o con una scheda NVIDIA. */
export const qwenVeloce = (m: InfoMacchina) => m.appleSilicon || m.nvidia;

/** Il modello che serve a ogni voce. Qwen nella configurazione guidata parte con il maggiordomo (voci create). */
const MODELLO_VOCE: Partial<Record<Config["voce"], IdModello>> = { kokoro: "kokoro", supertonic: "supertonic", qwen: "qwen-create" };
const NOME_VOCE: Partial<Record<Config["voce"], string>> = { sistema: "Voce del sistema", kokoro: "Voce Kokoro", supertonic: "Voce Supertonic", qwen: "Voce Qwen" };

/**
 * Le voci della configurazione guidata: solo quelle scelte a orecchio tra i campioni (le altre restano
 * nelle Impostazioni). Supertonic ha una voce sola, Donna 2; di Qwen le due descritte e cinque pronte.
 */
const SCELTE_QWEN = ["Aiden", "Dylan", "Eric", "Serena", "Uncle_Fu"] as const satisfies readonly (typeof VOCI_QWEN)[number][];

/** I motori di voce con le voci da ascoltare (i campioni stanno in web/campioni). Qwen solo dove va veloce. */
export function vociBenvenuto(m: InfoMacchina): InfoVoceBenvenuto[] {
  const veloce = qwenVeloce(m);
  return [
    { id: "kokoro", nome: "Kokoro", frase: "Naturale e veloce.", modello: "kokoro", mb: mbDi("kokoro"), disponibile: true,
      voci: [{ id: "im_nicola", nome: "Nicola", campione: "kokoro-im_nicola.mp3", modello: "kokoro" }] },
    { id: "supertonic", nome: "Supertonic", frase: "Leggera e rapidissima, anche su computer meno recenti.", modello: "supertonic", mb: mbDi("supertonic"), disponibile: true,
      voci: [{ id: "F2", nome: "Donna", campione: "supertonic-F2.mp3", modello: "supertonic" }] },
    { id: "qwen", nome: "Qwen", frase: "La più espressiva. Pesa di più e installa un suo Python.", modello: "qwen-create", mb: mbDi("qwen-create"),
      disponibile: veloce, motivo: veloce ? undefined : "serve una scheda NVIDIA",
      voci: [
        ...Object.entries(VOCI_CREATE_QWEN).map(([id, nome]) => ({ id, nome, campione: `qwen-${id}.mp3`, modello: "qwen-create" })),
        ...SCELTE_QWEN.map((v) => ({ id: v, nome: v.replace("_", " "), campione: `qwen-${v}.mp3`, modello: "qwen-voci" })),
      ] },
  ];
}

interface DefProfilo {
  id: InfoProfilo["id"];
  nome: string;
  frase: string;
  whisper: Config["whisper"];
  /** la voce, o una funzione del computer (Qwen dove va veloce) */
  voce: Config["voce"] | ((m: InfoMacchina) => Config["voce"]);
  cervello?: Cervello;
  misure: InfoProfilo["misure"];
  colore: string;
}

// L'ascolto: Cohere Transcribe Nano capisce l'italiano meglio di Whisper turbo, anche con il rumore e
// detto di corsa, in un quinto del tempo (prove del 9 dicembre 2026). Il Leggero resta su Whisper base,
// il download più piccolo per i computer con poca memoria.
const PROFILI: DefProfilo[] = [
  { id: "equilibrato", nome: "Equilibrato", frase: "Capisce bene l'italiano. Tutto in locale, risponde svelto.",
    whisper: "cohere-nano", voce: "kokoro", misure: { capisce: 5, voce: 5, veloce: 5 }, colore: "#5EEAD4" },
  { id: "migliore", nome: "Il migliore", frase: "L'ascolto grande e la voce più naturale. Pesa di più.",
    whisper: "cohere-2b", voce: (m) => (qwenVeloce(m) ? "qwen" : "kokoro"), misure: { capisce: 5, voce: 5, veloce: 3 }, colore: "#A78BFA" },
  { id: "leggero", nome: "Leggero", frase: "Per computer meno recenti. Ascolto più leggero, voce leggera.",
    whisper: "base", voce: "supertonic", misure: { capisce: 3, voce: 4, veloce: 5 }, colore: "#60A5FA" },
  { id: "locale", nome: "Tutto in locale", frase: "Niente esce dal computer, nemmeno il cervello. Più lento e meno bravo.",
    whisper: "cohere-nano", voce: "kokoro", cervello: "opencode", misure: { capisce: 5, voce: 5, veloce: 2 }, colore: "#E2E8F0" },
];

/** I modelli che servono per un ascolto e una voce, e quelli ancora da scaricare. */
export function modelliPer(whisper: Config["whisper"], voce: Config["voce"]) {
  const v = MODELLO_VOCE[voce];
  const servono: IdModello[] = ["vad", idAscolto(whisper), ...(v ? [v] : [])];
  const mancano = servono.filter((id) => !modelloInstallato(id));
  const mb = mancano.reduce((s, id) => s + mbDi(id), 0);
  return { servono, mancano, mb };
}

export function profili(m: InfoMacchina): InfoProfilo[] {
  return PROFILI.map((def) => {
    const p = { ...def, voce: typeof def.voce === "function" ? def.voce(m) : def.voce };
    const { servono, mancano, mb } = modelliPer(p.whisper, p.voce);
    const mv = MODELLO_VOCE[p.voce];
    const pezzi = [
      { nome: `Ascolto ${nomeAscolto(p.whisper)}`, mb: CATALOGO.find((x) => x.id === idAscolto(p.whisper))!.mb },
      { nome: NOME_VOCE[p.voce] ?? p.voce, mb: mv ? mbDi(mv) : 0 },
    ];
    if (p.cervello === "opencode") pezzi.unshift({ nome: "OpenCode + Ollama", mb: -1 });
    const disponibile = p.id !== "locale" || (m.ollama && installato("opencode"));
    return {
      id: p.id, nome: p.nome, frase: p.frase, whisper: p.whisper, voce: p.voce, cervello: p.cervello,
      misure: p.misure, colore: p.colore, pezzi, servono, mancano, mb, disponibile,
      motivo: disponibile ? undefined : p.id === "locale" ? (m.ollama ? "serve OpenCode" : "serve Ollama") : undefined,
    };
  });
}

/** Il profilo adatto al computer: Leggero sulle macchine piccole, altrimenti Equilibrato. */
export function consigliato(m: InfoMacchina): InfoProfilo["id"] {
  if (m.memoriaGb < 8) return "leggero";
  if (m.sistema === "Mac" && !m.appleSilicon) return "leggero";
  return "equilibrato";
}

/** La guida passo passo per collegare un agente, nel README su GitHub (in italiano o in inglese). */
export const GUIDA = "https://github.com/castedev-oss/jarvis/blob/main/";
export const SEZIONI_GUIDA = ["collegare-un-agente", "claude-code", "codex", "opencode", "grok"] as const;
export function indirizzoGuida(sezione: string, lingua: string): string | null {
  if (!(SEZIONI_GUIDA as readonly string[]).includes(sezione)) return null;
  // le intestazioni del README inglese hanno lo stesso nome per gli agenti, non per la sezione
  const ancora = lingua === "it" ? sezione : sezione === "collegare-un-agente" ? "connecting-an-agent" : sezione;
  return `${GUIDA}${lingua === "it" ? "README.md" : "README.en.md"}#${ancora}`;
}

export interface AiutoAgente {
  /** sotto il nome, nella scheda */
  nota: string;
  /** cosa serve per usarlo, in parole semplici */
  serve: string;
  /** il comando ufficiale per installarlo su questo sistema */
  installa: string;
  /** il comando per fare il login (si apre il browser) */
  login: string;
  /** dove si scrivono i comandi su questo sistema */
  dove: string;
  /** la sezione della guida */
  guida: (typeof SEZIONI_GUIDA)[number];
  /** manca Node.js, che serve all'adattatore ACP (Claude, Codex) */
  serveNode?: boolean;
}

/**
 * Cosa fare quando manca un agente o il login: i comandi ufficiali di ognuno per il sistema su cui
 * gira Jarvis. Jarvis non li lancia mai da solo: l'utente li copia nel Terminale (o in PowerShell).
 */
export function aiutoAgenti(piattaforma: string = process.platform): Record<Cervello, AiutoAgente> {
  const win = piattaforma === "win32";
  const dove = win ? "in PowerShell" : "nel Terminale";
  const senzaNode = trova("npx") === null;
  return {
    claude: {
      nota: "Claude Code · abbonamento Pro o Max · il più provato", guida: "claude-code", dove,
      serve: "Serve un abbonamento Claude Pro o Max.",
      installa: win ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash",
      login: "claude", serveNode: senzaNode,
    },
    codex: {
      nota: "ChatGPT Plus o Pro · lavora in un recinto sicuro", guida: "codex", dove,
      serve: "Serve un abbonamento ChatGPT (Plus, Pro o Team).",
      installa: "npm install -g @openai/codex",
      login: "codex login", serveNode: senzaNode,
    },
    opencode: {
      nota: "modelli gratuiti di OpenCode Zen, o Ollama in locale", guida: "opencode", dove,
      serve: "Non serve un abbonamento: ha modelli gratuiti, o usa i tuoi in locale con Ollama.",
      installa: win ? "npm install -g opencode-ai" : "curl -fsSL https://opencode.ai/install | bash",
      login: "opencode auth login",
    },
    grok: {
      nota: "SuperGrok · in beta, serve il CLI grok di xAI", guida: "grok", dove,
      serve: "Serve un abbonamento SuperGrok.",
      installa: win ? "irm https://x.ai/cli/install.ps1 | iex" : "curl -fsSL https://x.ai/cli/install.sh | bash",
      login: "grok login",
    },
  };
}

/**
 * Un agente risponde? Lo avvia come farebbe Jarvis (CLI ufficiale, ambiente ripulito) e apre una
 * sessione senza mandare messaggi: niente token consumati. Se chiede l'autenticazione, manca il login.
 * Non legge mai file di credenziali.
 */
export async function provaCervello(cervello: Cervello, cartella: string, attesa = 90_000): Promise<StatoCervello> {
  if (!installato(cervello)) return { id: cervello, stato: "manca" };
  const log: string[] = [];
  const agente = new Agente({ cervello, cartella, permesso: async () => ({ outcome: { outcome: "cancelled" } }), log: (r) => { log.push(r); if (log.length > 30) log.shift(); } });
  const tempo = new Promise<never>((_, no) => setTimeout(() => no(new Error("non risponde")), attesa));
  try {
    await Promise.race([(async () => { await agente.avvia(); await agente.nuovaSessione(cartella); })(), tempo]);
    const m = agente.modelli;
    return {
      id: cervello, stato: "pronto",
      modelli: m?.valori.length ? { corrente: m.corrente, opzioni: m.valori.map((id) => ({ id, nome: m.nomi[id] ?? id })) } : undefined,
    };
  } catch (e) {
    const testo = `${e instanceof Error ? e.message : String(e)} ${JSON.stringify((e as { data?: unknown })?.data ?? "")} ${log.join(" ")}`;
    const codice = (e as { code?: number })?.code;
    if (codice === -32000 || /auth|login|log in|credential|api key|unauthor|not logged/i.test(testo)) return { id: cervello, stato: "login" };
    if (/ENOENT|not found|command not found|executable/i.test(testo)) return { id: cervello, stato: "manca" };
    return { id: cervello, stato: "errore", dettaglio: (e instanceof Error ? e.message : String(e)).slice(0, 160) };
  } finally {
    await agente.chiudi().catch(() => {});
  }
}

export const tuttiICervelli = () => [...CERVELLI];
