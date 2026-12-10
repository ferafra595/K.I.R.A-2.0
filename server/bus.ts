// Messaggi verso l'HUD. Tutti i client WebSocket sono iscritti al canale "hud".
import type { Server } from "bun";

import type { Messaggio, Stato } from "./protocollo.ts";
export { STATI, type Messaggio, type Stato } from "./protocollo.ts";

let server: Server<unknown> | null = null;
let ultimoStato: Messaggio = { t: "stato", stato: "riposo" };
let ultimoMic: Messaggio = { t: "mic", acceso: false };
let ultimaLavagna: Messaggio = { t: "lavagna", widget: [] };
let ultimoSistema: Messaggio | null = null;

export function collega(s: Server<unknown>) { server = s; }

export function invia(m: Messaggio) {
  if (m.t === "stato") ultimoStato = m;
  if (m.t === "mic") ultimoMic = m;
  if (m.t === "lavagna") ultimaLavagna = m;
  if (m.t === "sistema") ultimoSistema = m;
  server?.publish("hud", JSON.stringify(m));
}

export function statoAttuale(): Stato { return (ultimoStato as { stato: Stato }).stato; }

/** Quello che un client appena connesso deve sapere subito. */
export function istantanea(): Messaggio[] { return ultimoSistema ? [ultimoStato, ultimoMic, ultimaLavagna, ultimoSistema] : [ultimoStato, ultimoMic, ultimaLavagna]; }
