// La batteria dei comandi parlati: cosa si dice e cosa deve succedere.
// La usano il test a livello di testo (server/comandi.test.ts, con le frasi come le scrive
// Whisper quando sente male) e la prova con l'audio (server/prove/parlato.ts).
import type { Locale } from "../direttore.ts";

export interface Caso {
  frase: string;
  /** il nome deve essere riconosciuto */
  nome: boolean;
  /** il comando locale atteso, o null se va all'agente */
  locale: Locale | null;
  /** per i comandi all'agente: parole che devono restare nel comando */
  parole?: string[];
  /** va all'agente con i dati del punto della giornata (server/punto.ts) */
  punto?: boolean;
}

export const CASI: Caso[] = [
  { frase: "Jarvis, che tempo fa domani a Bologna?", nome: true, locale: null, parole: ["tempo", "bologna"] },
  { frase: "Ehi Jarvis, mettimi le vendite della settimana in un grafico.", nome: true, locale: null, parole: ["vendite", "grafico"] },
  { frase: "Jarvis, ricordami alle cinque di chiamare il dentista.", nome: true, locale: null, parole: ["ricordami", "dentista"] },
  { frase: "Jarvis, ricordati come si fa.", nome: true, locale: null, parole: ["ricordati"] },
  { frase: "Jarvis, cosa vedi sullo schermo?", nome: true, locale: null, parole: ["schermo"] },
  { frase: "Jarvis, ogni sera alle sette riassumimi la giornata.", nome: true, locale: null, parole: ["sera", "giornata"] },
  { frase: "Jarvis, crea un team vendite: uno controlla le ads, uno scrive i post.", nome: true, locale: null, parole: ["team", "vendite"] },
  { frase: "Jarvis, apri le impostazioni del Mac.", nome: true, locale: null, parole: ["impostazioni"] },
  { frase: "Jarvis, togli il sale dalla lista della spesa.", nome: true, locale: null, parole: ["sale"] },
  { frase: "Jarvis, schermo intero.", nome: true, locale: "schermo" },
  { frase: "Jarvis, riduciti.", nome: true, locale: "riduci" },
  { frase: "Jarvis, apri le impostazioni.", nome: true, locale: "impostazioni" },
  { frase: "Jarvis, spegni il microfono.", nome: true, locale: "microfono" },
  { frase: "Jarvis, chiudi il browser.", nome: true, locale: "browser" },
  { frase: "Jarvis, nuova conversazione.", nome: true, locale: "nuova" },
  { frase: "Jarvis, pulisci lo schermo.", nome: true, locale: "lavagna" },
  { frase: "Jarvis, chiuditi.", nome: true, locale: "congedo" },
  { frase: "Jarvis, aspetta.", nome: true, locale: "stop" },
  { frase: "Jarvis, fai il punto.", nome: true, locale: null, punto: true },
  { frase: "Jarvis, com'è andata oggi?", nome: true, locale: null, punto: true },
  { frase: "Jarvis, mostrami la memoria.", nome: true, locale: "memoria" },
  { frase: "Jarvis, mostrami le squadre.", nome: true, locale: "squadre" },
  { frase: "Basta.", nome: false, locale: "stop" },
  { frase: "Stop.", nome: false, locale: "stop" },
  { frase: "Ho parlato con Marco del preventivo.", nome: false, locale: null },
];

/** Frasi come le scrive Whisper quando sente male: devono valere lo stesso. */
export const SENTITE_MALE: Caso[] = [
  // Cohere Transcribe: l'imperativo in terza persona, l'apostrofo sciolto (prove del 9 dicembre 2026)
  { frase: "Jarvis apre le impostazioni.", nome: true, locale: "impostazioni" },
  { frase: "Jarvis pulisce lo schermo.", nome: true, locale: "lavagna" },
  { frase: "Jarvis chiude il brouser.", nome: true, locale: "browser" },
  { frase: "Jarvis, come è andata oggi?", nome: true, locale: null, punto: true },
  { frase: "Gervis, che ore sono?", nome: true, locale: null, parole: ["ore"] },
  { frase: "Jervis che ore sono", nome: true, locale: null, parole: ["ore"] },
  { frase: "E i Jarvis, che ore sono?", nome: true, locale: null, parole: ["ore"] },
  { frase: "Jarvis, schermi inter.", nome: true, locale: "schermo" },
  { frase: "Jarvis. Full screen.", nome: true, locale: "schermo" },
  { frase: "Chiodi ti.", nome: false, locale: "congedo" },
  { frase: "QDT", nome: false, locale: "congedo" },
  { frase: "Ok ok, puoi smettere.", nome: false, locale: "stop" },
  { frase: "Eto basta!", nome: false, locale: "stop" },
  { frase: "Jarvis, riducito.", nome: true, locale: "riduci" },
  { frase: "Jarvis, spendi il microfon.", nome: true, locale: "microfono" },
  { frase: "Jarvis, Qdil Browser", nome: true, locale: "browser" },
  { frase: "Jarvis, \"Tudil Browser\"", nome: true, locale: "browser" },
  { frase: "Jarvis, apri il browser.", nome: true, locale: null, parole: ["browser"] },
  { frase: "Jarvis, fa il punto.", nome: true, locale: null, punto: true },
  { frase: "Jarvis, come andate oggi?", nome: true, locale: null, punto: true },
  { frase: "Start", nome: false, locale: "stop" },
  { frase: "Jarvis Clubiti", nome: true, locale: "congedo" },
  { frase: "Jarvis Chubiti", nome: true, locale: "congedo" },
  { frase: "JARVIS, nuove conversazioni", nome: true, locale: "nuova" },
  { frase: "JARVIS, FAI PUNTO.", nome: true, locale: null, punto: true },
  { frase: "Jarvis, com'è andato oggi?", nome: true, locale: null, punto: true },
];
