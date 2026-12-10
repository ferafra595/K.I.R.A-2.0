// L'utente parla sopra Jarvis: Jarvis si mette in pausa e ascolta. Cosa vuol dire quello che ha detto?
// Funzione pura (testo già normalizzato, senza il nome), provata in interruzione.test.ts.

/** Cosa fare dopo l'interruzione. */
export type DopoInterruzione = "riprendi" | "aspetta" | "stop" | "comando";

// "continua", "ok", "scusa", "mh": voleva solo dire qualcosa, o era un rumore. Jarvis riprende.
const RIEMPITIVI = new Set([
  "continua", "continui", "continuate", "prosegui", "prosegua", "vai", "va", "avanti", "pure", "dimmi", "dica",
  "scusa", "scusi", "scusate", "niente", "nulla", "ok", "okay", "bene", "si", "certo", "esatto", "giusto", "capito",
  "perfetto", "ah", "eh", "oh", "mh", "mhm", "mm", "uh", "ehm", "allora", "dai", "prego", "sisi", "ecco",
]);
/** Parole che da sole non dicono niente ma possono stare in mezzo ai riempitivi ("vai pure avanti", "no no niente"). */
const LEGANTI = new Set(["e", "pure", "tranquillo", "tranquilla", "no"]);
const ASPETTA = /^(aspetta|aspetti|un attimo|un momento|attimo|momento|aspetta un (attimo|momento|secondo)|un secondo|fammi pensare|aspetta aspetta)$/;
const STOP = /\b(stop|basta|zitto|zitta|fermati|fermo|ferma|silenzio|smetti|smettila|smettere|chiuditi|lascia stare|lascia perdere)\b/;

export function dopoInterruzione(frase: string): DopoInterruzione {
  const f = frase.trim();
  if (!f) return "riprendi";
  if (STOP.test(f)) return "stop";
  if (ASPETTA.test(f)) return "aspetta";
  const parole = f.split(" ");
  // "no" da solo può voler dire "no, hai sbagliato": riprende solo se c'è anche un riempitivo ("no niente")
  if (parole.every((p) => RIEMPITIVI.has(p) || LEGANTI.has(p)) && parole.some((p) => RIEMPITIVI.has(p))) return "riprendi";
  return "comando";
}
