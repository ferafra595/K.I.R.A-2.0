// Il nome nel testo trascritto: confronto approssimativo, così "Giarvis" o "Jervis" valgono "Jarvis".

export function normalizza(t: string) {
  return t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
}

/** Chiave fonetica grossolana: come suona, non come Whisper lo scrive. */
export function suono(p: string) {
  return normalizza(p)
    .replace(/'/g, "")
    .replace(/gi(?=[aou])/g, "g")
    .replace(/j/g, "g")
    .replace(/y/g, "i")
    .replace(/w/g, "v")
    .replace(/ph/g, "f")
    .replace(/(ck|k|q)/g, "c")
    .replace(/h/g, "")
    .replace(/(.)\1+/g, "$1");
}

function distanza(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      // due lettere scambiate contano un errore solo ("Giavris" per "Jarvis")
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  return d[a.length]![b.length]!;
}

export interface Trovato { trovato: boolean; comando: string }

/** Cerca il nome in qualsiasi punto. Il comando è il resto della frase. */
const SALUTI = new Set(["ehi", "ei", "e", "i", "hey", "hei", "ehy", "oh", "o", "ok", "okay", "ciao", "allora", "senti", "scusa"]);

export function trovaNome(testo: string, nome: string): Trovato {
  const parole = normalizza(testo).split(" ").filter(Boolean);
  const nomeParole = normalizza(nome).split(" ").filter(Boolean);
  const chiave = suono(nome);
  const tolleranza = chiave.length >= 5 ? 1 : 0;
  const n = nomeParole.length;
  for (let i = 0; i + n <= parole.length; i++) {
    const pezzo = parole.slice(i, i + n).join(" ");
    if (distanza(suono(pezzo), chiave) <= tolleranza) {
      // prima del nome solo saluti ("ehi Jarvis", che Whisper scrive anche "e i Jarvis"):
      // il comando è il testo originale (maiuscole e punteggiatura) dopo il nome
      if (parole.slice(0, i).every((p) => SALUTI.has(p))) return { trovato: true, comando: dopoNome(testo, i + n) };
      return { trovato: true, comando: [...parole.slice(0, i), ...parole.slice(i + n)].join(" ") };
    }
  }
  // detto di corsa, Whisper attacca il nome alla parola dopo ("Jarvischiudi", "Jarvischio e sono"):
  // vale solo all'inizio (dopo i saluti), con un nome di una parola e il suono esatto, perché
  // con la tolleranza "gravissimo" sembrerebbe "Jarvis"
  const primo = parole.findIndex((p) => !SALUTI.has(p));
  if (n === 1 && chiave.length >= 4 && primo >= 0) {
    const p = parole[primo]!;
    const sp = suono(p);
    if (sp.length > chiave.length + 1 && sp.startsWith(chiave)) {
      const resto = attaccato(p, chiave);
      return { trovato: true, comando: [resto, ...dopoNome(testo, primo + 1).split(" ")].filter(Boolean).join(" ").trim() };
    }
  }
  return { trovato: false, comando: testo.trim() };
}

/** Le lettere della parola dopo il pezzo che suona come il nome ("jarvischiudi" -> "chiudi"). */
function attaccato(parola: string, chiave: string) {
  for (let k = 1; k <= parola.length; k++) if (suono(parola.slice(0, k)) === chiave) return parola.slice(k);
  return "";
}

/**
 * Una parola sola che somiglia al nome più di quanto basti a trovarlo ("Cervis" per "Jarvis"):
 * se all'inizio c'era il nome, quella parola è il nome sentito male, non un comando.
 */
export function quasiNome(parola: string, nome: string) {
  const p = normalizza(parola);
  if (!p || p.includes(" ")) return false;
  const chiave = suono(nome);
  return distanza(suono(p), chiave) <= Math.max(1, Math.floor(chiave.length / 3));
}

/** Testo originale dopo le prime k parole. */
function dopoNome(testo: string, k: number) {
  // le parole contate come in normalizza: anche "E.Jarvis" sono due
  const parole = [...testo.matchAll(/[\p{L}\p{M}\p{N}']+/gu)];
  if (k >= parole.length) return "";
  if (k === 0) return testo.trim();
  const fine = parole[k - 1]!;
  return testo.slice(fine.index! + fine[0].length).replace(/^[\s,.:;!?-]+/, "").trim();
}

/**
 * Whisper a volte ripete la stessa frase ("Riduciti. Riduciti. Riduciti."): ne resta una.
 * Solo frasi intere uguali di fila; le parole ripetute apposta ("no no no") restano.
 */
export function senzaRipetizioni(testo: string): string {
  const frasi = testo.match(/[^.!?]+[.!?]*/g);
  if (!frasi || frasi.length < 2) return testo.trim();
  const out: string[] = [];
  for (const f of frasi) {
    const n = normalizza(f);
    if (n && out.length && normalizza(out[out.length - 1]!) === n) continue;
    out.push(f.trim());
  }
  return out.join(" ").trim();
}

/** Frasi che Whisper inventa sul silenzio o sul rumore (soprattutto in italiano). */
const INVENTATE = [
  "sottotitoli", "amara org", "qtss", "grazie per la visione", "grazie per l'ascolto", "iscriviti", "alla prossima",
  "grazie a tutti", "buona visione", "musica", "applausi", "trascrizione", "sottotitolo",
];

export function inventata(testo: string) {
  const t = normalizza(testo);
  if (!/\p{L}/u.test(t)) return true;
  if (t.split(" ").length <= 4 && INVENTATE.some((f) => t.includes(f))) return true;
  return INVENTATE.slice(0, 5).some((f) => t.includes(f));
}

const SI = ["si", "certo", "vai", "procedi", "ok", "okay", "va bene", "confermo", "fallo", "sicuro", "yes"];
const NO = ["no", "non", "annulla", "lascia stare", "fermo", "negativo", "nope"];

/** "Sì, sempre": il permesso vale anche le prossime volte (se l'agente lo offre). */
export function sempre(testo: string): boolean {
  const t = ` ${normalizza(testo)} `;
  return siNo(testo) !== false && [" sempre ", " d'ora in poi ", " da ora in poi ", " ogni volta ", " always "].some((p) => t.includes(p));
}

/** Risposta a una richiesta di permesso: true, false o null se non si capisce. */
export function siNo(testo: string): boolean | null {
  const t = ` ${normalizza(testo)} `;
  const no = NO.some((p) => t.includes(` ${p} `));
  const si = SI.some((p) => t.includes(` ${p} `));
  if (no && !t.includes(" non so ")) return false;
  if (si) return true;
  return null;
}
