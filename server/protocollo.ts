// Messaggi WebSocket tra server e HUD. Unica fonte: la pagina importa questi tipi.

export type Stato =
  | "riposo" | "ascolto" | "ragiona" | "cerca" | "terminale"
  | "file" | "web" | "permesso" | "parla" | "errore";

export const STATI: readonly Stato[] = [
  "riposo", "ascolto", "ragiona", "cerca", "terminale",
  "file", "web", "permesso", "parla", "errore",
];

/** Che cosa fa un agente, come la sfera di Jarvis: dal tipo di strumento ACP (i browser di Jarvis sono "web"). */
export type Fa = "ragiona" | "cerca" | "terminale" | "file" | "web";
const FA_DA_TIPO: Record<string, Fa> = {
  read: "file", edit: "file", delete: "file", move: "file", search: "cerca", execute: "terminale", think: "ragiona", fetch: "web",
};
export function faDaStrumento(tipo: string | undefined | null, titolo: string): Fa {
  return titolo.includes("browser_") ? "web" : FA_DA_TIPO[tipo ?? ""] ?? "ragiona";
}

export interface InfoModello { id: string; nome: string; descrizione: string; mb: number; installato: boolean; inCorso: boolean }
/** Un widget della lavagna (schermo intero). Misure in celle della griglia: 12 colonne, 4 righe. */
export interface Widget {
  id: string;
  tipo: "barre" | "linee" | "torta" | "numero" | "tabella" | "nota" | "compiti" | "cronologia" | "progresso" | "grafo" | "arena" | "immagine" | "video" | "galleria" | "file" | "html" | "browser";
  titolo: string;
  sottotitolo?: string;
  larghezza: number;
  altezza: number;
  /** in evidenza: al centro, davanti agli altri (da solo lo è sempre) */
  centro?: boolean;
  dati: Record<string, unknown>;
}

export interface InfoOperaio {
  id: number; nome: string; stato: "lavora" | "finito" | "errore" | "permesso";
  passi: ("fatto" | "in_corso" | "da_fare")[];
  /** il testo di ogni passo del piano, stesso ordine di passi */
  nomiPassi?: string[];
  ultimo?: string;
  /** cosa sta facendo adesso (la forma della sua sfera) */
  fa?: Fa;
  /** quando è partito (ms, epoch) */
  inizio?: number;
}

/** Un membro di una squadra (agente stabile con un ruolo). */
export interface InfoMembro {
  id: string; nome: string; ruolo: string; colore: string;
  /** fermo: niente da fare; aspetta: aspetta il risultato di un collega (non consuma) */
  stato: "fermo" | "lavora" | "permesso" | "aspetta" | "in_coda" | "errore";
  /** compiti in coda dopo quello in corso */
  coda: number;
  compito?: string; ultimo?: string; risultato?: string; inizio?: number;
  /** cosa sta facendo adesso (la forma della sua sfera) */
  fa?: Fa;
  passi: ("fatto" | "in_corso" | "da_fare")[];
  nomiPassi?: string[];
}
export interface InfoSquadra { id: string; nome: string; obiettivo?: string; membri: InfoMembro[] }

/** Consumi degli agenti e limiti dell'abbonamento del cervello attivo. */
export interface ContoConsumi { turni: number; token: number; costo: number }
export interface InfoConsumi {
  cervello: string;
  oggi: ContoConsumi;
  settimana: ContoConsumi;
  /** uso da 0 a 1 di ogni finestra dell'abbonamento; `azzera` e `quando` in ms */
  limiti: { finestra: string; uso: number; azzera?: number; quando: number }[];
  chi: ({ nome: string } & ContoConsumi)[];
  giorni: ({ data: string } & ContoConsumi)[];
}

/** Barra di stato dello schermo intero. */
export interface InfoSistema {
  cervello: string;
  eco: boolean;
  batteria?: { percento: number; carica: boolean };
  meteo?: { gradi: number; cielo: string; citta: string };
}

/** Aspetto dell'HUD scelto dall'utente (sezione hud della config). */
/** Forme a riposo dell'entità: la sfera, le altre facce, o il logo dell'utente. */
export type FormaRiposo = "sfera" | "cervello" | "reticolo" | "nastro" | "logo";
export const FORME_RIPOSO: FormaRiposo[] = ["sfera", "cervello", "reticolo", "nastro", "logo"];

export interface InfoAspetto {
  colori: Partial<Record<"riposo" | "ascolto" | "ragiona" | "azione" | "permesso" | "parla" | "errore", string>>;
  forma: FormaRiposo;
  /** indirizzo del logo servito dal server, solo con forma "logo" */
  logo?: string;
  pannelli: boolean;
  densita: "bassa" | "media" | "alta";
}

/** Configurazione guidata: il computer, i profili, gli agenti. */
export interface InfoMacchina {
  sistema: "Mac" | "Windows" | "Linux";
  processore: string;
  appleSilicon: boolean;
  memoriaGb: number;
  liberoGb?: number;
  ollama: boolean;
  /** c'è una scheda NVIDIA (nvidia-smi): Qwen va in tempo reale anche fuori dai Mac Apple Silicon */
  nvidia: boolean;
}
/** Un connettore (server MCP dell'utente) nelle Impostazioni: mai il valore delle chiavi, solo se ci sono. */
export interface InfoConnettore {
  nome: string;
  attivo: boolean;
  tipo: "http" | "programma";
  dove: string;
  da?: string;
  chiavi: { nome: string; presente: boolean }[];
}

/** Jarvis dal telefono (Telegram), per le Impostazioni: mai il token, solo se c'è. */
export interface InfoTelefono {
  token: boolean;
  stato: { t: "spento" } | { t: "errore"; testo: string } | { t: "attivo"; bot: string };
  /** il codice da mandare al bot, finché nessuna chat è collegata */
  codice: string;
  chi: string;
  annunci: boolean;
  vocale: boolean;
  ffmpeg: boolean;
}

/** Un connettore del catalogo, da aggiungere con un clic. */
export interface PresetConnettore { id: string; nome: string; descrizione: string; come: string; chiavi: string[]; chiediUrl?: string }

/** Una voce che si può scegliere nella configurazione guidata, con il modello da scaricare. */
/** Una voce da ascoltare nella configurazione guidata. `campione` è il file in /campioni (manca per la voce del sistema). */
export interface VoceDaAscoltare { id: string; nome: string; campione?: string; modello?: string }
/** Un motore di voce con le sue voci, per il passo "voce" della configurazione guidata. */
export interface InfoVoceBenvenuto { id: "sistema" | "kokoro" | "supertonic" | "qwen"; nome: string; frase: string; modello?: string; mb: number; disponibile: boolean; motivo?: string; voci: VoceDaAscoltare[] }
export interface InfoProfilo {
  id: "equilibrato" | "migliore" | "leggero" | "locale";
  nome: string;
  frase: string;
  whisper: "tiny" | "base" | "small" | "turbo" | "cohere-nano" | "cohere-2b";
  voce: "sistema" | "kokoro" | "supertonic" | "qwen" | "elevenlabs";
  cervello?: string;
  /** da 1 a 5 */
  misure: { capisce: number; voce: number; veloce: number };
  colore: string;
  /** mb -1: si installa a parte */
  pezzi: { nome: string; mb: number }[];
  servono: string[];
  mancano: string[];
  mb: number;
  disponibile: boolean;
  motivo?: string;
}
export interface StatoCervello {
  id: string;
  stato: "controllo" | "pronto" | "login" | "manca" | "errore";
  dettaglio?: string;
  /** I modelli che l'agente offre (dalla sessione di prova): quello predefinito e l'elenco. */
  modelli?: { corrente?: string; opzioni: { id: string; nome: string }[] };
}

/** server -> HUD */
export type Messaggio =
  | { t: "stato"; stato: Stato; etichetta?: string }
  | { t: "volume"; v: number }
  /** il VAD sente (o non sente più) la voce dell'utente: l'HUD mostra la forma d'onda */
  | { t: "utente"; parla: boolean }
  | { t: "mic"; acceso: boolean; motore?: string; errore?: string }
  | { t: "vista"; overlay: boolean; schermo: boolean }
  | { t: "demo"; attiva: boolean }
  | { t: "nome"; nome: string }
  | ({ t: "aspetto" } & InfoAspetto)
  /**
   * Tempi in millisecondi: `ritardo` da adesso all'inizio dell'audio, `t` di ogni parola dall'inizio della frase.
   * Voci in streaming: i pezzi dopo il primo hanno `segue` (allungano la frase); l'ultimo ripete le parole con i tempi giusti.
   */
  | { t: "frase"; testo: string; ritardo: number; durata: number; parole: { w: string; t: number }[]; analisi: { fps: number; v: number[]; b: [number, number, number][] }; segue?: boolean }
  | { t: "zitto" }
  | { t: "sentito"; testo: string; comando: boolean }
  | { t: "attivita"; ora: string; tipo: string; testo: string }
  | { t: "operai"; lista: InfoOperaio[] }
  | { t: "lavagna"; widget: Widget[] }
  | { t: "sistema" } & InfoSistema
  | { t: "squadre"; lista: InfoSquadra[] }
  | { t: "consumi" } & InfoConsumi
  | { t: "avviso"; testo: string }
  | { t: "modello"; id: string; stato: "scarico" | "estraggo" | "pronto" | "errore"; progresso?: number; errore?: string }
  | { t: "impostazioni"; config: unknown; modelli: InfoModello[]; vociKokoro: readonly string[]; vociSupertonic: readonly string[]; vociQwen: readonly string[]; vociCreateQwen: Record<string, string>; motoreQwen: "mlx" | "torch"; vociSistema: string[]; cervelli: { id: string; installato: boolean }[]; modelliCervello: { cervello: string; corrente?: string; valori: string[]; nomi: Record<string, string> } | null; modiCervello: { cervello: string; corrente?: string; predefinito?: string; disponibili: { id: string; name: string; description?: string | null }[] } | null; schermi: { id: string; nome: string; x: number; y: number; w: number; h: number; principale: boolean }[]; personalita: { id: string; nome: string; descrizione: string }[]; elevenlabs: boolean; cartella: string; voceAttiva: string; connettori: InfoConnettore[]; catalogo: PresetConnettore[]; telefono: InfoTelefono }
  | { t: "benvenuto"; macchina: InfoMacchina; profili: InfoProfilo[]; consigliato: InfoProfilo["id"]; voci: InfoVoceBenvenuto[]; cervelli: StatoCervello[]; modelli: InfoModello[];
      aiuto: Record<string, { nota: string; serve: string; installa: string; login: string; dove: string; guida: string; serveNode?: boolean }>; config: { cervello: string; modello: string; whisper: string; voce: string; dettaglioVoce: string; nome: string } }
  | ({ t: "cervello-provato" } & StatoCervello)
  /** solo in sviluppo: la pagina apre un'altra pagina */
  | { t: "vai"; dove: "/benvenuto" | "/impostazioni" }
  | { t: "pong" };

/** HUD -> server */
export type Comando =
  | { t: "imposta-stato"; stato: Stato; etichetta?: string }
  | { t: "demo" }
  | { t: "apri-guida"; sezione: string } // la guida per collegare un agente, su GitHub
  | { t: "browser-usa"; tipo: "clic" | "rotella" | "tasto" | "testo"; x?: number; y?: number; dx?: number; dy?: number; tasto?: string; testo?: string } // la pagina dal vivo sulla lavagna
  | { t: "lavagna-demo"; quale: "una" | "tante" | "vuota" | "operai" | "testo" | "squadre" | "notizie" | "vivi" | "media" } // solo nella pagina di sviluppo
  | { t: "log"; testo: string }
  | { t: "ping" }
  | { t: "microfono"; acceso: boolean } // il pulsante dello schermo intero
  | { t: "impostazioni" }
  | { t: "salva"; modifiche: Record<string, unknown> }
  | { t: "scarica"; id: string }
  /** connettori: dal catalogo (con l'indirizzo se serve), acceso o spento, tolto; una chiave va nel .env dei dati dell'app */
  | { t: "connettore-aggiungi"; id: string; url?: string }
  /** connettore scritto a mano: indirizzo, comando o JSON di mcpServers; la chiave va nel .env */
  | { t: "connettore-nuovo"; nome?: string; dove: string; chiave?: string; variabile?: string }
  | { t: "connettore-attivo"; nome: string; attivo: boolean }
  /** telefono: token del bot (nel .env), scollega la chat, permessi e annunci anche lì */
  | { t: "telefono-token"; valore: string }
  | { t: "telefono-scollega" }
  | { t: "telefono-annunci"; attivo: boolean }
  | { t: "telefono-vocale"; attivo: boolean }
  | { t: "connettore-togli"; nome: string }
  | { t: "chiave"; nome: string; valore: string }
  | { t: "prova-voce"; testo?: string }
  | { t: "scrivi"; testo: string }
  /** configurazione guidata: dati iniziali, ricontrolla gli agenti, chiedi il nome a voce, fine */
  | { t: "benvenuto" }
  | { t: "benvenuto-prova" }
  | { t: "benvenuto-nome" }
  | { t: "benvenuto-fine"; impostazioni?: boolean }
  | { t: "apri-benvenuto" }; // comando scritto al posto della voce (Impostazioni / sviluppo)
