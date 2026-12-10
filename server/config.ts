// Configurazione: dove sta la cartella di lavoro e cosa c'è in .jarvis/config.yaml.
//
// La cartella di lavoro si trova così, in ordine:
//   1. variabile JARVIS_CARTELLA
//   2. file "cartella" nei dati dell'app (una riga con il percorso)
//   3. ~/jarvis-workspace
// I dati dell'app (puntatore, eventuale .env con chiavi di Jarvis come ElevenLabs) stanno
// FUORI dalla cartella di lavoro: gli agenti non devono poterli leggere.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, statSync, chmodSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";
import { $ } from "bun";
import type { Cervello } from "./agenti.ts";
import { siNo } from "./aspetto.ts";
import type { FormaRiposo } from "./protocollo.ts";
import { chiaveVietata, leggiConnettori, type Connettore } from "./connettori.ts";

export type Voce = "kokoro" | "supertonic" | "qwen" | "elevenlabs" | "sistema";

export interface Config {
  nome: string;
  lingua: string;               // codice Whisper e voce, es. "it"
  attivazione: "trascrizione";  // "parola" arriva nella v2
  /** chi trascrive: una taglia di Whisper o Cohere Transcribe (nome storico della chiave) */
  whisper: "tiny" | "base" | "small" | "turbo" | "cohere-nano" | "cohere-2b";
  aspetto: "overlay" | "schermo_intero";
  /** lo schermo dove compare Jarvis (id dal guscio); vuoto = quello dove sta il puntatore */
  schermo: string;
  /** il browser di Jarvis: dietro le quinte (si mostra quando serve l'utente) o sempre davanti */
  browser: "dietro" | "davanti";
  cervello: Cervello;
  modello: string;
  operai_max: number;
  /** modalità dei permessi tra quelle che l'agente offre (Claude: default, acceptEdits, plan, auto, bypassPermissions); vuoto = quella predefinita dell'agente */
  modo: string;
  voce: Voce;
  /** velocità della voce per tutti i motori: 1 = normale, da 0.7 a 1.5 */
  velocita: number;
  /** secondi di silenzio che chiudono una frase: più lunga = puoi fare pause, risponde un po' dopo */
  pausa: number;
  kokoro: { voce: string };
  supertonic: { voce: string };
  /** voce pronta (Aiden, Serena...) o creata per Jarvis (maggiordomo, assistente) */
  qwen: { voce: string };
  sistema: { voce: string };
  elevenlabs: { voce: string; modello: string };
  cortesia: string[];
  hud: {
    densita: "bassa" | "media" | "alta";
    /** colori "#RRGGBB" per stato (riposo, ascolto, ragiona, azione, permesso, parla, errore); quelli che mancano restano i default */
    colori: Partial<Record<"riposo" | "ascolto" | "ragiona" | "azione" | "permesso" | "parla" | "errore", string>>;
    /** forma a riposo: la sfera, o il logo (SVG o PNG nella cartella di lavoro) fatto di punti */
    forma_riposo: FormaRiposo;
    logo: string;
    /** pannelli di squadre, operai, conversazione e attività a schermo intero */
    pannelli: boolean;
  };
  /** come parla Jarvis (server/personalita.ts); "personalizzata" usa personalita_testo */
  personalita: string;
  personalita_testo: string;
  /** città per il meteo nella barra di stato dello schermo intero; vuota = niente meteo (nessuna richiesta in rete) */
  meteo: string;
  /** server MCP aggiunti dall'utente, per ogni cervello; i segreti sono "${NOME}" dal .env dei dati dell'app */
  connettori: Connettore[];
  /** Jarvis dal telefono con un bot Telegram dell'utente (token nel .env come TELEGRAM_BOT_TOKEN) */
  telegram: {
    /** la chat collegata col codice delle Impostazioni (0 = nessuna) */
    chat: number;
    /** chi l'ha collegata, per le Impostazioni */
    chi: string;
    /** anche permessi e annunci sul telefono, oltre alle risposte */
    annunci: boolean;
    /** a un vocale si risponde anche con un vocale (serve ffmpeg) */
    vocale: boolean;
  };
}

export const DEFAULT: Config = {
  nome: "Jarvis",
  lingua: "it",
  attivazione: "trascrizione",
  whisper: "cohere-nano",
  aspetto: "overlay",
  browser: "dietro",
  schermo: "",
  cervello: "claude",
  modello: "",
  operai_max: 2,
  modo: "",
  // "sistema": la voce del sistema operativo, funziona senza scaricare niente.
  // Kokoro ed ElevenLabs si scelgono dalle Impostazioni (Kokoro va scaricato con un clic).
  voce: "sistema",
  // La voce deve essere della lingua di Jarvis (una britannica sul testo italiano suona male).
  velocita: 1.2,
  pausa: 1.2,
  kokoro: { voce: "im_nicola" },
  supertonic: { voce: "F2" },
  qwen: { voce: "maggiordomo" },
  sistema: { voce: "" },
  // George (libreria pubblica di ElevenLabs): i modelli multilingue parlano la lingua del testo
  elevenlabs: { voce: "JBFqnCBsd6RMkjVDRZzb", modello: "eleven_flash_v2_5" },
  cortesia: ["Subito, signore.", "Certo, signore.", "Ci penso io, signore."],
  hud: { densita: "media", colori: {}, forma_riposo: "sfera", logo: "", pannelli: true },
  meteo: "",
  personalita: "maggiordomo",
  personalita_testo: "",
  connettori: [],
  telegram: { chat: 0, chi: "", annunci: true, vocale: true },
};

export function limitaPausa(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(3, Math.max(0.5, n)) : DEFAULT.pausa;
}

export function limitaVelocita(v: unknown) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1.5, Math.max(0.7, n)) : DEFAULT.velocita;
}

export function datiApp() {
  const casa = homedir();
  if (platform() === "darwin") return join(casa, "Library", "Application Support", "jarvis");
  if (platform() === "win32") return join(process.env.APPDATA ?? join(casa, "AppData", "Roaming"), "jarvis");
  return join(process.env.XDG_CONFIG_HOME ?? join(casa, ".config"), "jarvis");
}

export function trovaCartella() {
  if (process.env.JARVIS_CARTELLA) return resolve(process.env.JARVIS_CARTELLA);
  const puntatore = join(datiApp(), "cartella");
  if (existsSync(puntatore)) {
    const p = readFileSync(puntatore, "utf8").trim();
    if (p) return resolve(p);
  }
  return join(homedir(), "jarvis-workspace");
}

/** Chiavi di Jarvis (non degli agenti): dall'ambiente o dal .env nei dati dell'app. */
export function chiave(nome: string): string | undefined {
  if (process.env[nome]) return process.env[nome];
  const f = join(datiApp(), ".env");
  if (!existsSync(f)) return undefined;
  for (const riga of readFileSync(f, "utf8").split("\n")) {
    const m = riga.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
    if (m && m[1] === nome) return m[2];
  }
  return undefined;
}

/**
 * Salva una chiave nel .env dei dati dell'app (permessi 600), la sostituisce se c'è già.
 * Vuota = la toglie. Mai le chiavi degli agenti.
 */
export function salvaChiave(nome: string, valore: string) {
  if (!/^[A-Z][A-Z0-9_]{1,60}$/.test(nome) || chiaveVietata(nome)) throw new Error("nome di chiave non valido");
  const v = valore.trim();
  if (/["\n\r]/.test(v)) throw new Error("la chiave non può contenere virgolette o a capo");
  mkdirSync(datiApp(), { recursive: true });
  const f = join(datiApp(), ".env");
  const righe = existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((r) => !new RegExp(`^\\s*${nome}\\s*=`).test(r)) : [];
  while (righe.length && !righe[righe.length - 1]!.trim()) righe.pop();
  if (v) righe.push(`${nome}="${v}"`);
  writeFileSync(f, righe.length ? righe.join("\n") + "\n" : "", { mode: 0o600 });
  chmodSync(f, 0o600);
}

function unisci<T>(base: T, sopra: unknown): T {
  if (typeof base !== "object" || base === null || Array.isArray(base) || typeof sopra !== "object" || sopra === null) {
    return (sopra === undefined || sopra === null ? base : sopra) as T;
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(sopra as Record<string, unknown>)) out[k] = unisci(out[k], v);
  return out as T;
}

export function percorsi(cartella: string) {
  const jarvis = join(cartella, ".jarvis");
  return {
    cartella,
    jarvis,
    config: join(jarvis, "config.yaml"),
    sessioni: join(jarvis, "sessioni.json"),
    modelli: join(jarvis, "modelli"),
    log: join(jarvis, "log"),
    memoria: join(cartella, "memoria"),
    progetti: join(cartella, "progetti"),
  };
}

const CONFIG_INIZIALE = (c: Config) => `# Configurazione di ${c.nome}. Dettagli nel README del progetto.
nome: ${c.nome}
lingua: ${c.lingua}
attivazione: trascrizione   # trascrizione (parola: in arrivo)
whisper: ${c.whisper}              # tiny | base | small | turbo (Whisper), cohere-nano | cohere-2b
aspetto: ${c.aspetto}            # overlay | schermo_intero
browser: ${c.browser}             # dietro (senza finestra finché non serve) | davanti
schermo: ""                 # dalle Impostazioni; vuoto = quello dove sta il puntatore
cervello: ${c.cervello}            # claude | codex | grok | opencode
modello: ""
operai_max: ${c.operai_max}
modo: ""                    # permessi dell'agente, dalle Impostazioni; vuoto = predefinita (Claude: auto)
voce: ${c.voce}               # sistema | kokoro | supertonic | qwen | elevenlabs
velocita: ${c.velocita}               # velocità della voce, da 0.7 a 1.5 (1 = normale)
pausa: ${c.pausa}                # secondi di silenzio prima di rispondere, da 0.5 a 3
kokoro:
  voce: ${c.kokoro.voce}         # della stessa lingua: italiano im_nicola, if_sara
supertonic:
  voce: ${c.supertonic.voce}                  # F1..F5 femminili, M1..M5 maschili
qwen:
  voce: ${c.qwen.voce}           # maggiordomo, assistente, o una pronta: Aiden, Dylan, Eric, Serena, Uncle_Fu...
sistema:
  voce: ""                  # vuoto = voce di sistema per la lingua
elevenlabs:                 # chiave ELEVENLABS_API_KEY nel .env dei dati dell'app
  voce: ${c.elevenlabs.voce}
  modello: ${c.elevenlabs.modello}
hud:
  densita: media            # bassa | media | alta
  colori: {}                # per stato, es. { ascolto: "#5EEAD4", ragiona: "#A78BFA" }
  forma_riposo: sfera       # sfera | cervello | reticolo | nastro | logo
  logo: ""                  # SVG o PNG nella cartella di lavoro, es. logo.svg
  pannelli: si              # si | no: squadre, operai e attività a schermo intero
meteo: ""                   # città per il meteo a schermo intero (es. Bologna); vuoto = niente meteo
personalita: maggiordomo    # maggiordomo | breve | spiega | cavernicolo | amico | personalizzata
personalita_testo: ""       # con personalizzata: come deve parlare
connettori: []              # server MCP per ogni cervello, dalle Impostazioni o a mano, es.
#  - nome: notion
#    comando: npx
#    argomenti: [-y, "@notionhq/notion-mcp-server"]
#    ambiente: { NOTION_TOKEN: "\${NOTION_TOKEN}" }   # la chiave sta nel .env dei dati dell'app
#  - nome: casa
#    url: http://homeassistant.local:8123/api/mcp
#    intestazioni: { Authorization: "Bearer \${HASS_TOKEN}" }
`;

/** Un nome valido: lettere (anche accentate), spazi, apostrofi; da 2 a 30 caratteri. */
export function nomeValido(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const n = v.replace(/\s+/g, " ").trim();
  // parole di sole lettere, unite al massimo da un apostrofo o un trattino (Jean-Luc, D'Artagnan)
  if (n.length < 2 || n.length > 30 || !/^\p{L}+(?:['-]\p{L}+)*(?: \p{L}+(?:['-]\p{L}+)*)*$/u.test(n)) return null;
  return n.split(" ").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
}

/** Cambia nome anche nelle istruzioni della cartella di lavoro (CLAUDE.md e AGENTS.md). */
export function rinominaIstruzioni(cartella: string, vecchio: string, nuovo: string) {
  if (!vecchio || vecchio === nuovo) return;
  const re = new RegExp(`\\b${vecchio.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
  for (const f of ["CLAUDE.md", "AGENTS.md"]) {
    const p = join(cartella, f);
    if (!existsSync(p)) continue;
    const t = readFileSync(p, "utf8");
    if (re.test(t)) writeFileSync(p, t.replace(re, nuovo));
  }
}

/** Copia il modello di cartella (senza sovrascrivere) e sostituisce il nome. */
function copiaModello(da: string, a: string, nome: string) {
  for (const voce of readdirSync(da)) {
    const sorgente = join(da, voce), dest = join(a, voce);
    if (statSync(sorgente).isDirectory()) {
      mkdirSync(dest, { recursive: true });
      copiaModello(sorgente, dest, nome);
    } else if (!existsSync(dest)) {
      if (voce.endsWith(".md")) writeFileSync(dest, readFileSync(sorgente, "utf8").replaceAll("Jarvis", nome));
      else copyFileSync(sorgente, dest);
    }
  }
}

function cartellaModello() {
  const candidati = [
    process.env.JARVIS_MODELLO_WORKSPACE,
    join(import.meta.dir, "..", "modello-workspace"),
  ].filter(Boolean) as string[];
  return candidati.find((p) => existsSync(p));
}

/** Prepara la cartella di lavoro alla prima esecuzione e legge la config. */
export async function caricaConfig(): Promise<{ config: Config; p: ReturnType<typeof percorsi>; nuova: boolean }> {
  const cartella = trovaCartella();
  if (cartella === resolve(homedir())) throw new Error("la cartella di lavoro non può essere la home");
  const p = percorsi(cartella);
  for (const d of [p.cartella, p.jarvis, p.modelli, p.log, p.memoria, p.progetti]) mkdirSync(d, { recursive: true });

  let config = DEFAULT;
  const nuova = !existsSync(p.config);
  if (!nuova) {
    config = unisci(DEFAULT, Bun.YAML.parse(readFileSync(p.config, "utf8")));
    // "pannelli: si" nel YAML è una stringa
    config.hud.pannelli = siNo(config.hud.pannelli, true);
  } else {
    writeFileSync(p.config, CONFIG_INIZIALE(DEFAULT));
  }

  const modello = cartellaModello();
  if (modello) copiaModello(modello, cartella, config.nome);
  else if (!existsSync(join(cartella, "CLAUDE.md"))) {
    writeFileSync(join(cartella, "CLAUDE.md"), `# ${config.nome}\n\nTi chiami ${config.nome}. Risposte brevi, da leggere ad alta voce.\n`);
    copyFileSync(join(cartella, "CLAUDE.md"), join(cartella, "AGENTS.md"));
  }

  // Codex vuole una cartella git; .jarvis/ (modelli, config) resta fuori da git.
  if (!existsSync(join(cartella, ".git"))) await $`git init -q`.cwd(cartella).nothrow();
  const gi = join(cartella, ".gitignore");
  const attuale = existsSync(gi) ? readFileSync(gi, "utf8") : "";
  if (!attuale.split("\n").includes(".jarvis/")) writeFileSync(gi, attuale + (attuale && !attuale.endsWith("\n") ? "\n" : "") + ".jarvis/\n");

  // la vecchia voce "descritta" (inventata a ogni frase) ora è una delle voci create
  const q = config.qwen as { voce: string; descrizione?: string };
  if (q.voce === "descritta") config.qwen = { voce: /femminile/i.test(q.descrizione ?? "") ? "assistente" : "maggiordomo" };
  config.connettori = leggiConnettori(config.connettori);
  const tg = (config.telegram ?? {}) as Partial<Config["telegram"]>;
  config.telegram = { chat: Number.isSafeInteger(tg.chat) ? tg.chat! : 0, chi: typeof tg.chi === "string" ? tg.chi.slice(0, 80) : "", annunci: tg.annunci !== false, vocale: tg.vocale !== false };
  config.velocita = limitaVelocita(config.velocita);
  config.pausa = limitaPausa(config.pausa);
  return { config, p, nuova };
}
