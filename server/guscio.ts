// Canale con il guscio Tauri, solo locale tra i due processi:
//   guscio -> server: righe JSON sullo stdin del sidecar
//   server -> guscio: righe "@@jarvis {json}" sullo stdout
import { eventi } from "./eventi.ts";

export type ComandoGuscio =
  | { t: "mic"; acceso: boolean }
  | { t: "scorciatoia" }
  | { t: "vista"; overlay: boolean; schermo: boolean }
  /** area utile (in punti) del monitor dove Jarvis si fa vedere: il browser va lì */
  | { t: "area"; x: number; y: number; w: number; h: number }
  /** i monitor collegati, da sinistra a destra (misure in punti) */
  | { t: "schermi"; elenco: Schermo[] };

export interface Schermo { id: string; nome: string; x: number; y: number; w: number; h: number; principale: boolean }

export type VersoGuscio =
  /** overlay-via: nasconde l'overlay solo se lo schermo intero non è aperto */
  | { t: "mostra"; vista: "overlay" | "schermo" | "nessuna" | "overlay-via" | "impostazioni" | "benvenuto" | "benvenuto-via" }
  | { t: "mic"; acceso: boolean }
  /** lo schermo di Jarvis scelto nelle Impostazioni; vuoto = quello del puntatore */
  | { t: "schermo"; id: string }
  | { t: "chiedi-schermi" }
  /** porta davanti un'app per pid (il Chrome di Jarvis sopra lo schermo intero; solo macOS) */
  | { t: "attiva"; pid: number };

/**
 * Durante la configurazione guidata l'utente guarda quella finestra: overlay e schermo intero
 * restano chiusi e la risposta si vede lì (la pagina riceve gli stessi messaggi dell'HUD).
 */
let benvenutoAperto = false;
export function inBenvenuto(aperto: boolean) { benvenutoAperto = aperto; }

export function guscio(m: VersoGuscio) {
  if (benvenutoAperto && m.t === "mostra" && ["overlay", "schermo", "nessuna", "overlay-via"].includes(m.vista)) return;
  process.stdout.write(`@@jarvis ${JSON.stringify(m)}\n`);
}

export function ascoltaGuscio(chiuso: () => void) {
  if (process.env.JARVIS_SIDECAR !== "1") return;
  (async () => {
    for await (const riga of console) {
      let c: ComandoGuscio;
      try { c = JSON.parse(riga); } catch { continue; }
      eventi.emit("guscio", c);
    }
    // stdin chiuso: il guscio è morto, usciamo anche noi (chiudendo gli agenti).
    chiuso();
  })();
}
