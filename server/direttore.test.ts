import { expect, test } from "bun:test";
import type { RequestPermissionRequest } from "./acp.ts";
import { DEFAULT, type Config } from "./config.ts";
import { congedoSentitoMale, Direttore, strumentoDiJarvis } from "./direttore.ts";
import type { Voce } from "./voce/index.ts";

function prova() {
  const dette: string[] = [];
  const voce = { dette, dici: async (t: string) => { dette.push(t); }, streaming: () => ({ aggiungi() {}, fine: async () => {} }), interrompi() {} } as unknown as Voce;
  const config = structuredClone(DEFAULT) as Config;
  const d = new Direttore({
    config: () => config, voce: () => voce, cartella: "/tmp", fileSessioni: "/tmp/jarvis-test-sessioni.json",
    mcp: () => [], microfono: () => {}, svuotaOrecchie: () => {},
  });
  return { d, dette, config };
}

const richiesta = {
  sessionId: "s",
  toolCall: { toolCallId: "t1", title: "Esegui `curl -sI https://example.com`" },
  options: [
    { optionId: "si", name: "Consenti", kind: "allow_once" },
    { optionId: "no", name: "Rifiuta", kind: "reject_once" },
  ],
} as unknown as RequestPermissionRequest;

test("permesso: la domanda si fa a voce e un sì scritto sceglie allow_once", async () => {
  const { d, dette } = prova();
  const r = d.permesso(richiesta, "");
  await Bun.sleep(10);
  expect(dette.at(-1)).toContain("posso esegui curl -sI https://example.com? Sì o no?");
  d.scritto("sì, vai pure");
  expect(await r).toEqual({ outcome: { outcome: "selected", optionId: "si" } });
  expect(dette.at(-1)).toBe("Procedo.");
});

test("permesso: un no sceglie reject_once, una frase vaga non risponde", async () => {
  const { d } = prova();
  const r = d.permesso(richiesta, "l'operaio su saluto");
  await Bun.sleep(10);
  d.scritto("che tempo fa?");
  d.scritto("no, lascia stare");
  expect(await r).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
});

test("permessi in coda: uno alla volta", async () => {
  const { d, dette } = prova();
  const a = d.permesso(richiesta, "primo");
  const b = d.permesso(richiesta, "secondo");
  await Bun.sleep(10);
  expect(dette.filter((t) => t.includes("Sì o no")).length).toBe(1);
  d.scritto("sì");
  await a;
  await Bun.sleep(10);
  expect(dette.filter((t) => t.includes("Sì o no")).length).toBe(2);
  d.scritto("no");
  expect(await b).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
});

test("capo che non parte: niente loop sul proprio messaggio d'errore", async () => {
  const { d, dette } = prova();
  const path = process.env.PATH;
  process.env.PATH = "/nessuna-cartella"; // npx introvabile, come un'app aperta dal Finder senza PATH
  try {
    await d.esegui("che ore sono?");
    const errori = () => dette.filter((t) => t.includes("non risponde")).length;
    expect(errori()).toBe(1);
    // Jarvis sente il proprio messaggio dal microfono: è eco, e comunque senza nome non passa
    d.sentito({ testo: "Signore, Claude non risponde. Controlli di aver fatto il login.", durata: 3, ms: 300 });
    d.sentito({ testo: "aver fatto il login", durata: 1, ms: 200 });
    await Bun.sleep(50);
    expect(errori()).toBe(1);
    // un secondo comando che fallisce subito dopo: l'errore non si ripete a voce
    await d.esegui("e adesso?");
    expect(errori()).toBe(1);
  } finally {
    process.env.PATH = path;
  }
});

test("nome, pausa, comando: niente \"Sì, signore?\" se si riprende a parlare", async () => {
  const { d, dette } = prova();
  const comandi: string[] = [];
  (d as unknown as { esegui: (c: string) => Promise<void> }).esegui = async (c) => { comandi.push(c); };
  d.sentito({ testo: "Jarvis.", durata: 0.7, ms: 300 });
  await Bun.sleep(300);
  d.voceUtente(true); // riprende a parlare
  await Bun.sleep(600);
  expect(dette).not.toContain("Sì, signore?");
  d.sentito({ testo: "Apri la posta.", durata: 1.3, ms: 350 });
  expect(comandi).toEqual(["Apri la posta."]);
});

test("solo il nome e poi silenzio: la prima volta il saluto dell'ora, poi \"Sì, signore?\"", async () => {
  const { d, dette } = prova();
  d.sentito({ testo: "Ehi Jarvis", durata: 0.7, ms: 300 });
  expect(dette).toHaveLength(0);
  await Bun.sleep(800);
  expect(dette.at(-1)).toMatch(/^(Buongiorno|Buon pomeriggio|Buonasera), signore\.|^Ancora in piedi/);
  d.sentito({ testo: "Ehi Jarvis", durata: 0.7, ms: 300 });
  await Bun.sleep(800);
  expect(dette.at(-1)).toBe("Sì, signore?");
});

function conComandi() {
  const x = prova();
  const comandi: string[] = [];
  const ag = x.d as unknown as { esegui: (c: string) => Promise<void>; locale: (c: string) => boolean };
  const locale = ag.locale.bind(x.d);
  const locali: string[] = [];
  ag.esegui = async (c) => { if (locale(c)) locali.push(c); else comandi.push(c); };
  return { ...x, comandi, locali };
}

test("HUD visibile: si conversa senza dire il nome", () => {
  const { d, comandi } = conComandi();
  d.sentito({ testo: "Sì, intendo le tue.", durata: 1, ms: 300 });
  expect(comandi).toEqual([]); // HUD nascosto e nessuna finestra: non era per Jarvis
  d.vista(true, false);
  d.sentito({ testo: "Sì, intendo le tue.", durata: 1, ms: 300 });
  expect(comandi).toEqual(["Sì, intendo le tue."]);
  d.vista(false, false);
  d.sentito({ testo: "ho comprato il pane", durata: 1, ms: 300 });
  expect(comandi).toEqual(["Sì, intendo le tue."]);
});

test("impostazioni: le frasi comuni restano a Jarvis, quelle del Mac vanno all'agente", () => {
  const { d, comandi, locali } = conComandi();
  d.vista(false, true);
  for (const t of ["Puoi aprire le impostazioni?", "Apri le impostazioni", "Mostrami le impostazioni", "impostazioni"]) d.sentito({ testo: t, durata: 1, ms: 1 });
  d.sentito({ testo: "Apri le impostazioni del Mac", durata: 1, ms: 1 });
  expect(locali.length).toBe(4);
  expect(comandi).toEqual(["Apri le impostazioni del Mac"]);
});

test("eco: parole in comune con Jarvis contano solo se la frase cade sopra la sua voce", async () => {
  const { registraSuonato } = await import("./voce/altoparlante.ts");
  const { d, comandi } = conComandi();
  const voce = (d as unknown as { d: { voce(): { dette: unknown } } }).d.voce();
  voce.dette = [{ testo: "Non vedo gli ads nella pagina, vedi tu?", quando: Date.now() }];
  d.vista(true, false);
  const ora = performance.now() - 40000; // lontano dagli intervalli degli altri test
  registraSuonato(ora - 5000, ora - 3000); // Jarvis ha parlato e ha finito
  // registrata mentre parlava: è eco
  d.sentito({ testo: "non vedo gli ads nella pagina", durata: 1, ms: 300, inizio: ora - 4500, fine: ora - 3500 });
  expect(comandi).toEqual([]);
  // registrata dopo: è l'utente, anche con le stesse parole
  d.sentito({ testo: "perché tu non vedi gli ads, io li vedo", durata: 1, ms: 300, inizio: ora - 1500, fine: ora - 200 });
  expect(comandi).toEqual(["perché tu non vedi gli ads, io li vedo"]);
});

test("stop sopra la voce di Jarvis anche senza nome; le altre frasi no", async () => {
  const { registraSuonato } = await import("./voce/altoparlante.ts");
  const { d, comandi } = conComandi();
  let interrotto = 0;
  (d as unknown as { interrompi: () => void }).interrompi = () => { interrotto++; };
  d.vista(true, false);
  const ora = performance.now() - 30000;
  registraSuonato(ora - 5000, ora);
  d.sentito({ testo: "Ok ok puoi smettere", durata: 1, ms: 300, inizio: ora - 3000, fine: ora - 2000 });
  expect(interrotto).toBe(1);
  d.sentito({ testo: "e poi dimmi il meteo", durata: 1, ms: 300, inizio: ora - 3000, fine: ora - 2000 });
  expect(comandi).toEqual([]);
});

test("dopo un'interruzione la frase sopra la voce vale come comando", async () => {
  const { registraSuonato } = await import("./voce/altoparlante.ts");
  const { d, comandi } = conComandi();
  const ora = performance.now() - 20000;
  registraSuonato(ora - 5000, ora);
  (d as unknown as { interrottoFino: number }).interrottoFino = Date.now() + 15000;
  d.sentito({ testo: "non serve che mi dici tutto", durata: 1, ms: 300, inizio: ora - 3000, fine: ora - 2000 });
  expect(comandi).toEqual(["non serve che mi dici tutto"]);
});

test("comandi di stop locali", () => {
  const { d } = prova();
  const loc = (d as unknown as { locale: (c: string) => boolean });
  for (const t of ["Ok ok puoi smettere", "basta così", "aspetta", "fermo"]) expect(loc.locale.call(d, t)).toBe(true);
});

test("congedo e stop chiudono la conversazione: poi serve il nome", () => {
  const { d, comandi, locali } = conComandi();
  d.vista(false, false);
  const x = d as unknown as { finestraFino: number };
  x.finestraFino = Date.now() + 8000;
  d.sentito({ testo: "hanno ferma, chiuditi, chiud", durata: 1, ms: 1 });
  expect(locali).toEqual(["hanno ferma, chiuditi, chiud"]);
  expect(x.finestraFino).toBe(0);
  d.sentito({ testo: "Cosa ti ha", durata: 1, ms: 1 });
  expect(comandi).toEqual([]);
  x.finestraFino = Date.now() + 8000;
  d.sentito({ testo: "Eto basta!", durata: 1, ms: 1 });
  expect(locali.length).toBe(2);
  d.sentito({ testo: "Così questo", durata: 1, ms: 1 });
  expect(comandi).toEqual([]);
});

test("finestra di 3 s: conta quando la frase comincia, non quando arriva la trascrizione", () => {
  const { d, comandi } = conComandi();
  const x = d as unknown as { finestraFino: number };
  x.finestraFino = Date.now() - 1000; // finestra chiusa da un secondo
  const ora = performance.now();
  // cominciata 2 s fa, quando la finestra era aperta: vale
  d.sentito({ testo: "e domani che tempo fa", durata: 1.5, ms: 500, inizio: ora - 2000, fine: ora - 500 });
  expect(comandi).toEqual(["e domani che tempo fa"]);
  // cominciata dopo: non vale
  d.sentito({ testo: "parlavo con mia sorella", durata: 1, ms: 500, inizio: ora - 500, fine: ora - 100 });
  expect(comandi).toEqual(["e domani che tempo fa"]);
});

test("dopo il nome da solo: 5 secondi per il comando, anche dopo \"Sì, signore?\"", () => {
  const { d, comandi } = conComandi();
  d.sentito({ testo: "Jarvis", durata: 0.5, ms: 1 });
  const x = d as unknown as { finestraFino: number; riposo: (ms?: number) => void; aspettaComando: boolean };
  expect(x.aspettaComando).toBe(true);
  x.riposo(5000); // come alla fine di "Sì, signore?"
  expect(x.finestraFino - Date.now()).toBeGreaterThan(4500);
  d.sentito({ testo: "che ore sono", durata: 1, ms: 1 });
  expect(comandi).toEqual(["che ore sono"]);
  expect(x.aspettaComando).toBe(false);
});

test("configurazione finita con il nome scritto: il prossimo \"Jarvis\" è una chiamata, non un nome", async () => {
  const { d, dette } = prova();
  d.chiediNome();
  d.smettiDiChiedereNome();
  d.sentito({ testo: "Jarvis", durata: 0.6, ms: 300 });
  await Bun.sleep(800);
  expect(dette.some((t) => t.includes("mi chiamo") || t.includes("resto"))).toBe(false);
  expect(dette.at(-1)).toMatch(/signore|Ancora in piedi/);
});

test("schermo intero anche sentito male; \"esci dallo schermo intero\" esce", () => {
  const { d } = prova();
  const locale = (d as unknown as { locale: (c: string) => boolean }).locale.bind(d);
  const righe: string[] = [];
  const scrivi = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((x: string) => { righe.push(String(x)); return true; }) as typeof process.stdout.write;
  try {
    expect(locale("ok vai a schermi inter")).toBe(true);
    expect(righe.at(-1)).toContain('"schermo"');
    expect(locale("esci dallo schermo intero")).toBe(true);
    expect(righe.at(-1)).toContain('"overlay"');
  } finally { process.stdout.write = scrivi; }
});

test("alla domanda sul nome, il nome di adesso sentito male non lo cambia", async () => {
  const { d, dette } = prova();
  d.chiediNome();
  d.sentito({ testo: "Gervis", durata: 0.6, ms: 300 });
  await Bun.sleep(50);
  expect(dette.at(-1)).toContain("Allora resto Jarvis");
});

test("chiuditi sentito male, da solo, è un congedo", () => {
  const n = (x: string) => x.toLowerCase().replace(/[^a-zàèéìòù ]/g, " ").replace(/\s+/g, " ").trim();
  for (const x of ["Chiodi ti", "Chi o dette?", "Chiude ti", "Chiudeti.", "Chiudesi", "Ciuditi.", "Chioditi", "Chiudetti", "Cudity", "QDT", "Ceudit", "C'è udite", "Chi ho detti?", "Ciodati", "Chubiti", "Clubiti", "ok chiuditi", "Chiudi.", "esci"])
    expect(congedoSentitoMale(n(x))).toBe(true);
  for (const x of ["chiudi il browser", "chi ha detto che", "cosa ti ha", "ciao", "chiudi la porta di casa", "esci dallo schermo intero", "dici", "chiedi", "colpiti", "club", "cubetti di ghiaccio"])
    expect(congedoSentitoMale(n(x))).toBe(false);
});

test("modalità bypass: sì da solo, ma prima di pagare chiede", async () => {
  const { d, dette, config } = prova();
  config.modo = "bypassPermissions";
  expect(await d.permesso(richiesta, "")).toEqual({ outcome: { outcome: "selected", optionId: "si" } });
  expect(dette).toEqual([]);
  const paga = { ...richiesta, toolCall: { toolCallId: "t2", title: "Paga 30 euro su negozio.it" } } as unknown as RequestPermissionRequest;
  const r = d.permesso(paga, "");
  await Bun.sleep(10);
  expect(dette.at(-1)).toContain("posso paga 30 euro su negozio.it?");
  d.scritto("no");
  expect(await r).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
});

test("fine della configurazione mentre si presenta: la presentazione si ferma", () => {
  const { d } = prova();
  const voce = (d as unknown as { d: { voce: () => { interrompi: () => void } } }).d.voce();
  let fermata = 0;
  voce.interrompi = () => { fermata++; };
  d.chiediNome();
  d.smettiDiChiedereNome();
  expect(fermata).toBe(1);
  d.smettiDiChiedereNome(); // già finita: niente da fermare
  expect(fermata).toBe(1);
});

test("telefono: la domanda di permesso arriva anche lì e la risposta scritta vale", async () => {
  const dette: string[] = [];
  const scritte: string[] = [];
  const voce = { dici: async (t: string) => { dette.push(t); }, streaming: () => ({ aggiungi() {}, fine: async () => {} }), interrompi() {} } as unknown as Voce;
  const config = structuredClone(DEFAULT) as Config;
  const d = new Direttore({
    config: () => config, voce: () => voce, cartella: "/tmp", fileSessioni: "/tmp/jarvis-test-sessioni.json",
    mcp: () => [], microfono: () => {}, svuotaOrecchie: () => {},
    lontano: { attivo: () => true, annunci: () => true, scrivi: (t) => scritte.push(t) },
  });
  const r = d.permesso(richiesta, "");
  await Bun.sleep(10);
  expect(scritte.at(-1)).toContain("posso esegui curl");
  expect(scritte.at(-1)).toContain("Rispondi sì");
  d.scritto("no");
  expect(await r).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
  d.annunciaFine("sito", "Fatto il sito. Tre pagine.", true);
  expect(scritte.at(-1)).toContain("sito");
});

test("telefono: un comando dal telefono risponde per iscritto, non a voce", async () => {
  const { d, dette } = prova();
  const risposte: string[] = [];
  const path = process.env.PATH;
  process.env.PATH = "/nessuna-cartella";
  try {
    await d.esegui("che ore sono?", false, { nome: "telefono", rispondi: (t) => risposte.push(t) });
    expect(risposte).toHaveLength(1);
    expect(risposte[0]).toContain("non risponde");
    expect(dette.filter((t) => t.includes("non risponde"))).toHaveLength(0);
  } finally {
    process.env.PATH = path;
  }
});

test("nome perso: le orecchie lo cercano solo quando senza nome la frase andrebbe persa", () => {
  const { d } = conComandi();
  expect(d.serveNome()).toBe(true); // HUD nascosto, niente conversazione
  d.vista(true, false);
  expect(d.serveNome()).toBe(false); // HUD visibile: si parla anche senza nome
  d.vista(false, false);
  (d as unknown as { finestraFino: number }).finestraFino = Date.now() + 3000;
  expect(d.serveNome()).toBe(false); // conversazione aperta
  (d as unknown as { finestraFino: number }).finestraFino = 0;
  expect(d.serveNome()).toBe(true);
});

/** Un direttore con la voce che registra pause e riprese, già interrotto dall'utente. */
function inPausa() {
  const x = conComandi();
  const fatti: string[] = [];
  const voce = (x.d as unknown as { d: { voce: () => Record<string, unknown> } }).d.voce();
  voce.sospendi = () => { fatti.push("sospendi"); return true; };
  voce.riprendi = async () => { fatti.push("riprendi"); };
  voce.lasciaSospese = () => { fatti.push("lascia"); };
  let fermato = 0;
  (x.d as unknown as { interrompi: () => void }).interrompi = () => { fermato++; };
  (x.d as unknown as { interrottoDallUtente: () => void }).interrottoDallUtente();
  return { ...x, fatti, fermato: () => fermato };
}

test("interrotto: si mette in pausa invece di buttare la risposta", () => {
  const { d, fatti } = inPausa();
  expect(fatti).toEqual(["sospendi"]);
  expect(d.serveNome()).toBe(false); // la frase che arriva è per lui, anche senza nome
});

test("interrotto e poi \"continua\" o un riempitivo: riprende", () => {
  for (const t of ["Continua.", "Ok.", "Scusa, vai avanti.", "Mh."]) {
    const { d, fatti, comandi } = inPausa();
    d.sentito({ testo: t, durata: 0.5, ms: 200 });
    expect(fatti).toEqual(["sospendi", "riprendi"]);
    expect(comandi).toEqual([]);
  }
});

test("interrotto e poi una domanda: la risposta vecchia va via, la domanda è il comando", () => {
  const { d, fatti, comandi } = inPausa();
  d.sentito({ testo: "No, intendevo quello di ieri.", durata: 1.5, ms: 300 });
  expect(fatti).toEqual(["sospendi", "lascia"]);
  expect(comandi).toEqual(["No, intendevo quello di ieri."]);
});

test("interrotto e poi \"basta\": si ferma", () => {
  const { d, fatti, fermato, comandi } = inPausa();
  d.sentito({ testo: "Basta così.", durata: 0.8, ms: 200 });
  expect(fatti).toEqual(["sospendi", "lascia"]);
  expect(fermato()).toBe(1);
  expect(comandi).toEqual([]);
});

test("\"aspetta\": resta zitto, ignora le frasi per altri, riprende con \"continua\"", () => {
  const { d, fatti, comandi } = inPausa();
  d.sentito({ testo: "Aspetta un attimo.", durata: 0.8, ms: 200 });
  d.sentito({ testo: "Marco, mi passi il caffè?", durata: 1.5, ms: 300 });
  expect(comandi).toEqual([]);
  expect(fatti).toEqual(["sospendi"]);
  d.sentito({ testo: "Ecco, continua.", durata: 0.8, ms: 200 });
  expect(fatti).toEqual(["sospendi", "riprendi"]);
});

test("\"aspetta\" e poi una frase con il nome: è un comando", () => {
  const { d, fatti, comandi } = inPausa();
  d.sentito({ testo: "Aspetta.", durata: 0.5, ms: 200 });
  d.sentito({ testo: "Jarvis, che ore sono?", durata: 1.2, ms: 300 });
  expect(fatti).toEqual(["sospendi", "lascia"]);
  expect(comandi).toEqual(["che ore sono?"]);
});

test("gli strumenti di Jarvis non chiedono permesso; gli altri sì", () => {
  for (const t of ["jarvis: browser_guarda", "mcp__jarvis__lavagna_metti", "Jarvis: browser_apri", "browser_foto (jarvis MCP)"]) expect(strumentoDiJarvis(t)).toBe(true);
  for (const t of ["rm -rf progetti", "Write index.html", "github: create_issue", "mcp__github__create_issue", "Bash: jarvis: x"]) expect(strumentoDiJarvis(t)).toBe(false);
});
