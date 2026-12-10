// Il testo come va detto. Gli agenti scrivono "alle 10:30", "12,5%", "€1.250", "4°C", "ecc.",
// "README.md": i motori della voce li leggono male (Qwen dice "12 bir colpine" per 12,5%).
// Qui diventano parole: "alle dieci e trenta", "dodici virgola cinque per cento",
// "milleduecentocinquanta euro". Solo per la voce: i sottotitoli mostrano il testo com'era.
// Per ora le regole sono per l'italiano; le altre lingue passano com'erano.

const UNITA = ["zero", "uno", "due", "tre", "quattro", "cinque", "sei", "sette", "otto", "nove", "dieci",
  "undici", "dodici", "tredici", "quattordici", "quindici", "sedici", "diciassette", "diciotto", "diciannove"];
const DECINE = ["", "", "venti", "trenta", "quaranta", "cinquanta", "sessanta", "settanta", "ottanta", "novanta"];
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

function sotto100(n: number): string {
  if (n < 20) return UNITA[n]!;
  const d = DECINE[Math.floor(n / 10)]!, u = n % 10;
  if (u === 0) return d;
  // ventuno, ventotto; ventitré
  const base = u === 1 || u === 8 ? d.slice(0, -1) : d;
  return base + (u === 3 ? "tré" : UNITA[u]!);
}

function sotto1000(n: number): string {
  const c = Math.floor(n / 100), r = n % 100;
  const cento = c === 0 ? "" : c === 1 ? "cento" : `${UNITA[c]}cento`;
  if (!r) return cento;
  const resto = sotto100(r);
  // centotto, centottanta
  return cento && resto.startsWith("ott") ? cento.slice(0, -1) + resto : cento + resto;
}

/** Un intero in parole (fino a 999 miliardi): 1250 -> "milleduecentocinquanta". */
export function inParole(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (n < 0) return `meno ${inParole(-n)}`;
  n = Math.floor(n);
  if (n === 0) return "zero";
  const parti: string[] = [];
  const miliardi = Math.floor(n / 1e9), milioni = Math.floor((n % 1e9) / 1e6), migliaia = Math.floor((n % 1e6) / 1000), resto = n % 1000;
  if (miliardi) parti.push(miliardi === 1 ? "un miliardo" : `${inParole(miliardi)} miliardi`);
  if (milioni) parti.push(milioni === 1 ? "un milione" : `${sotto1000(milioni)} milioni`);
  if (migliaia) parti.push(migliaia === 1 ? "mille" : `${sotto1000(migliaia)}mila`);
  if (resto) parti.push(sotto1000(resto));
  // "un milione duecentomila", ma "milleduecento" tutto attaccato
  const testo = parti.join(" ").replace(/(mille|mila) (?=\S)/, "$1");
  return testo.replace(/tre$/, "tré").replace(/^tré$/, "tre");
}

/** "1.250" -> 1250, "12,5" -> "dodici virgola cinque". */
function numero(t: string): string {
  const [intero, decimali] = t.replace(/\./g, "").split(",");
  const n = Number(intero);
  if (!Number.isFinite(n)) return t;
  const base = inParole(n);
  if (!decimali) return base;
  // "12,50" -> "dodici virgola cinquanta"; i decimali lunghi cifra per cifra
  const d = decimali.length <= 2 ? inParole(Number(decimali)) : [...decimali].map((c) => UNITA[Number(c)]).join(" ");
  return `${base} virgola ${decimali.length === 2 && decimali.startsWith("0") ? `zero ${UNITA[Number(decimali[1])]}` : d}`;
}

const ABBREVIAZIONI: [RegExp, string][] = [
  [/\becc\.(?=\s|$)/gi, "eccetera"],
  [/\bp\.\s?es\./gi, "per esempio"],
  [/\bes\.(?=\s)/gi, "per esempio"],
  [/\bsig\.ra\b/gi, "signora"],
  [/\bsig\.(?=\s)/gi, "signor"],
  [/\bdott\.ssa\b/gi, "dottoressa"],
  [/\bdott\.(?=\s)/gi, "dottor"],
  [/\bavv\.(?=\s)/gi, "avvocato"],
  [/\bing\.(?=\s)/gi, "ingegner"],
  [/\btel\.(?=\s)/gi, "telefono"],
  [/\bpag\.(?=\s)/gi, "pagina"],
  [/\bn\.(?=\s?\d)/gi, "numero"],
  [/\bvs\.?(?=\s)/gi, "contro"],
  [/\bc\.a\.(?=\s|$)/gi, "circa"],
  [/\bca\.(?=\s?\d)/gi, "circa"],
];

const UNITA_MISURA: [string, string][] = [
  ["km/h", "chilometri orari"], ["°C", "gradi"], ["°", "gradi"], ["km", "chilometri"], ["kg", "chili"],
  ["GB", "giga"], ["MB", "mega"], ["TB", "tera"], ["kB", "kilobyte"], ["min", "minuti"], ["ms", "millisecondi"],
  ["cm", "centimetri"], ["mm", "millimetri"], ["m", "metri"], ["g", "grammi"], ["h", "ore"], ["s", "secondi"],
];
const ESTENSIONI = "md|html?|css|js|mjs|ts|tsx|jsx|json|ya?ml|py|rs|go|java|swift|txt|csv|pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|svg|webp|mp3|mp4|mov|wav|zip|sh|toml|sql|env|log";

/** Estensioni che si dicono lettera per lettera, come le dice una persona. */
const SILLABATE: Record<string, string> = {
  md: "emme di", html: "acca ti emme elle", htm: "acca ti emme", css: "ci esse esse", js: "gei esse", mjs: "emme gei esse",
  ts: "ti esse", tsx: "ti esse ics", jsx: "gei esse ics", json: "gei son", yml: "iamel", yaml: "iamel", py: "pi ipsilon",
  rs: "erre esse", txt: "ti ics ti", csv: "ci esse vu", pdf: "pi di effe", doc: "doc", docx: "doc ics", xlsx: "excel",
  png: "pi enne gi", jpg: "gei peg", jpeg: "gei peg", svg: "esse vu gi", mp3: "emme pi tre", mp4: "emme pi quattro",
  mov: "mov", wav: "wav", zip: "zip", sh: "esse acca", sql: "esse cu elle", env: "env", log: "log", gif: "gif", go: "go",
};

/** Il testo di una frase come lo deve dire la voce. */
export function perLaVoce(testo: string, lingua = "it"): string {
  if (!lingua.toLowerCase().startsWith("it")) return testo;
  let t = ` ${testo} `;
  for (const [re, s] of ABBREVIAZIONI) t = t.replace(re, s);
  // file: "README.md" -> "README punto md"
  t = t.replace(new RegExp(`\\b([\\w-]+)\\.(${ESTENSIONI})\\b`, "gi"), (_x, nome: string, est: string) => `${nome} punto ${SILLABATE[est.toLowerCase()] ?? est}`);
  // date: 09/12/2026, 9/12
  t = t.replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g, (x, g: string, m: string, a?: string) => {
    const gi = Number(g), me = Number(m);
    if (gi < 1 || gi > 31 || me < 1 || me > 12) return x;
    const anno = a ? ` ${inParole(Number(a.length === 2 ? `20${a}` : a))}` : "";
    return `${gi === 1 ? "primo" : inParole(gi)} ${MESI[me - 1]}${anno}`;
  });
  // ore: 10:30, 15:00, e "alle 7.45"
  const ora = (h: string, m: string) => {
    const hh = Number(h), mm = Number(m);
    if (hh > 24 || mm > 59) return null;
    const ore = hh === 1 ? "una" : inParole(hh);
    return mm === 0 ? ore : `${ore} e ${mm < 10 ? `zero ${inParole(mm)}` : inParole(mm)}`;
  };
  t = t.replace(/\b(\d{1,2}):(\d{2})\b/g, (x, h: string, m: string) => ora(h, m) ?? x);
  t = t.replace(/\b(alle|dalle|delle|entro le|verso le|ore|le)\s+(\d{1,2})\.(\d{2})\b/gi, (x, p: string, h: string, m: string) => {
    const o = ora(h, m);
    return o ? `${p} ${o}` : x;
  });
  // versioni e indirizzi: 1.2.3 -> "1 punto 2 punto 3" (prima dei numeri con le migliaia)
  t = t.replace(/\b(\d+(?:\.\d+){2,})\b/g, (x) => (/^\d{1,3}(\.\d{3})+$/.test(x) ? x : x.split(".").map((p) => inParole(Number(p))).join(" punto ")));
  // soldi: €1.250, 1.250 €, $30, 30 euro
  const NUM = "\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:,\\d+)?";
  const valute: [string, string][] = [["€", "euro"], ["\\$", "dollari"], ["£", "sterline"]];
  for (const [s, nome] of valute) {
    t = t.replace(new RegExp(`${s}\\s?(${NUM})`, "g"), (_x, n: string) => `${numero(n)} ${nome}`);
    t = t.replace(new RegExp(`(${NUM})\\s?${s}`, "g"), (_x, n: string) => `${numero(n)} ${nome}`);
  }
  // percentuali
  t = t.replace(new RegExp(`(${NUM})\\s?%`, "g"), (_x, n: string) => `${numero(n)} per cento`);
  // unità di misura dopo un numero
  for (const [u, nome] of UNITA_MISURA) {
    const e = u.replace(/[/°]/g, (c) => `\\${c}`);
    t = t.replace(new RegExp(`(${NUM})\\s?${e}(?![\\p{L}\\d])`, "gu"), (_x, n: string) => `${numero(n)} ${nome}`);
  }
  // simboli tra le parole
  t = t.replace(/\s&\s/g, " e ").replace(/(?<![\p{L}\d/])(\p{L}{1,5})\/(\p{L}{1,5})(?![\p{L}\d/])/gu, "$1 o $2");
  // percorsi: "progetti/report punto md" -> "progetti, report punto md"
  t = t.replace(/(?<=[\p{L}\d])\/(?=[\p{L}\d])/gu, ", ").replace(/(?<=[\p{L}])[-_](?=[\p{L}])/gu, " ");
  t = t.replace(/\s\+\s/g, " più ").replace(/\s=\s/g, " uguale ").replace(/\s->\s|→/g, " poi ");
  // i numeri rimasti: codici con lo zero davanti cifra per cifra, il resto in parole
  t = t.replace(new RegExp(`(?<![\\p{L}\\d])(${NUM})(?![\\p{L}\\d])`, "gu"), (x: string) => {
    if (/^0\d/.test(x) || x.replace(/\D/g, "").length > 12) return [...x.replace(/\D/g, "")].map((c) => UNITA[Number(c)]).join(" ");
    return numero(x);
  });
  return t.replace(/\s+/g, " ").trim();
}
