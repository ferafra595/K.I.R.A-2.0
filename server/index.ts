// Server Jarvis: HUD, WebSocket, orecchie, voce, capo e operai. Solo su 127.0.0.1.
import "./registro.ts"; // per primo: registra anche l'avvio
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import hud from "../web/index.html";
import impostazioniHtml from "../web/impostazioni.html";
import { collega, invia, istantanea, STATI } from "./bus.ts";
import { caricaConfig, chiave, datiApp, limitaPausa, limitaVelocita, nomeValido, rinominaIstruzioni, salvaChiave, type Config } from "./config.ts";
import { salvaProcedura, togliProcedura } from "./procedure.ts";
import { Diario, richiamo } from "./memoria.ts";
import { adesso, Agenda } from "./agenda.ts";
import { CHIEDE_APPUNTI, CHIEDE_SCHERMO, fotoSchermo, leggiAppunti } from "./vedere.ts";
import { catalogoVista, chiaviDi, daCatalogo, impronta, infoConnettori, nuovoConnettore, serverConnettori } from "./connettori.ts";
import { avviaDemo, demoAttiva, fermaDemo } from "./demo.ts";
import { Direttore, type Canale } from "./direttore.ts";
import { Telegram, type Messaggio as MessaggioTelefono, type StatoTelegram } from "./telegram.ts";
import { sempre, siNo, trovaNome } from "./orecchie/nome.ts";
import { eventi } from "./eventi.ts";
import { ascoltaGuscio, guscio, inBenvenuto, type Schermo } from "./guscio.ts";
import { gestisciMcp, salvaRicordo, serverMcp, STRUMENTI_MEMBRO } from "./mcp-jarvis.ts";
import { ASCOLTI, elenco, impostaCartellaModelli, nomeAscolto, scarica, type IdModello } from "./modelli.ts";
import { VOCI_SUPERTONIC, vociKokoroPer } from "./nativo/sherpa.ts";
import { motoreQwen, VOCI_CREATE_QWEN, VOCI_QWEN } from "./voce/qwen.ts";
import { chiOperaio, Operai } from "./operai.ts";
import { cortesiaDi, frasiDi, PERSONALITA } from "./personalita.ts";
import { Orecchie } from "./orecchie/index.ts";
import { microfono } from "./orecchie/microfono.ts";
import type { Comando, InfoOperaio, InfoSquadra } from "./protocollo.ts";
import { Voce } from "./voce/index.ts";
import { vociSistema } from "./voce/motori.ts";
import { completaPath, trova } from "./percorso.ts";
import { Browser, CAPO } from "./browser/index.ts";
import { Squadre } from "./squadre.ts";
import { ID_DAL_VIVO, Lavagna } from "./lavagna.ts";
import { vistaMemoria, vistaSquadre } from "./viste.ts";
import { Sistema } from "./sistema.ts";
import { Consumi } from "./consumi.ts";
import type { ExtraAgente } from "./acp.ts";
import { CERVELLI, installato, modoLibero } from "./agenti.ts";
import { apri } from "./apri.ts";
import { applicaHud, fileLogo, infoAspetto } from "./aspetto.ts";
import { aiutoAgenti, consigliato, indirizzoGuida, macchina, profili, provaCervello, vociBenvenuto } from "./benvenuto.ts";
import type { StatoCervello } from "./protocollo.ts";
import benvenutoHtml from "../web/benvenuto.html";
import { voceIO } from "./nativo/voceio.ts";

const HOST = "127.0.0.1";
// JARVIS_PORTA solo per le prove accanto a un Jarvis già acceso; il guscio usa sempre 7777
const PORTA = Number(process.env.JARVIS_PORTA) || 7777;
const sviluppo = process.env.NODE_ENV !== "production";

// ---------------- config e cartella di lavoro ----------------

const avvio = performance.now();
completaPath(); // prima di lanciare npx, git, say: dal Finder il PATH è quasi vuoto
const { config: iniziale, p, nuova: primoAvvio } = await caricaConfig();
let nomeDaChiedere = primoAvvio || process.env.JARVIS_CHIEDI_NOME === "1";
let config: Config = iniziale;
impostaCartellaModelli(p.modelli);
console.log(`jarvis: cartella di lavoro ${p.cartella}`);
console.log(`jarvis: avvio ${process.env.JARVIS_SIDECAR === "1" ? "desktop" : "manuale"}; cwd=${process.cwd()}; risorse=${process.env.JARVIS_RISORSE ?? "automatiche"}`);

// ---------------- HTTP + WebSocket ----------------

// Un sito qualsiasi aperto nel browser può aprire un WebSocket verso 127.0.0.1:
// accettiamo solo l'HUD servito da qui (o client locali senza Origin, come i test).
const ORIGINI_OK = new Set([`http://${HOST}:${PORTA}`, `http://localhost:${PORTA}`]);
const originOk = (req: Request) => { const o = req.headers.get("origin"); return o === null || ORIGINI_OK.has(o); };

/** Campioni delle voci: dalle risorse dell'app o da web/campioni in sviluppo. */
function campione(nome: string) {
  if (!/^[A-Za-z0-9_-]+\.mp3$/.test(nome)) return null;
  const dirs = [process.env.JARVIS_RISORSE && join(process.env.JARVIS_RISORSE, "campioni"), join(import.meta.dir, "..", "web", "campioni")];
  for (const d of dirs) if (d && existsSync(join(d, nome))) return Bun.file(join(d, nome));
  return null;
}

// Il server ascolta subito, ma WebSocket e MCP aspettano che voce, direttore e operai esistano:
// un HUD che si riconnette durante l'avvio non deve trovarli a metà.
const { promise: pronto, resolve: siamoPronti } = Promise.withResolvers<void>();

/** Pagine della configurazione guidata aperte: finché ce n'è una, niente overlay. */
const pagineBenvenuto = new Set<object>();
const server = Bun.serve({
  hostname: HOST,
  port: PORTA,
  development: sviluppo,
  routes: {
    "/": hud,
    "/overlay": hud,
    "/schermo": hud,
    "/impostazioni": impostazioniHtml,
    "/benvenuto": benvenutoHtml,
    "/salute": () => Response.json({ ok: true, pid: process.pid }),
    "/campioni/:nome": (req) => {
      const f = campione(req.params.nome);
      return f ? new Response(f, { headers: { "content-type": "audio/mpeg" } }) : new Response("non trovato", { status: 404 });
    },
    "/hud/logo": () => {
      const f = config.hud.forma_riposo === "logo" ? fileLogo(p.cartella, config.hud.logo) : null;
      // l'HUD lo carica come immagine: niente script, e comunque una CSP che non permette niente
      return f
        ? new Response(Bun.file(f.percorso), { headers: { "content-type": f.tipo, "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "x-content-type-options": "nosniff" } })
        : new Response("non trovato", { status: 404 });
    },
    "/lavagna/media/:id/:n": (req) => {
      const f = lavagna.file(req.params.id, Number(req.params.n) || 0);
      return f ? conIntervallo(req, f.percorso, f.tipo) : new Response("non trovato", { status: 404 });
    },
    // un sito della cartella di lavoro sulla lavagna: solo i file della sua cartella, e con una CSP
    // "sandbox" anche se qualcuno apre l'indirizzo da solo (mai l'origine dell'HUD, mai la rete)
    "/lavagna/sito/:id/:v/*": (req) => {
      const { id } = req.params as { id: string; v: string };
      const pezzi = new URL(req.url).pathname.split("/");
      const f = lavagna.fileSito(id, pezzi.slice(5).join("/"));
      if (!f) return new Response("non trovato", { status: 404 });
      const r = conIntervallo(req, f.percorso, f.tipo);
      const qui = `${new URL(req.url).origin}/lavagna/sito/${id}/`;
      r.headers.set("content-security-policy", `sandbox allow-scripts; default-src 'none'; script-src ${qui} 'unsafe-inline'; style-src ${qui} 'unsafe-inline'; img-src ${qui} data:; media-src ${qui}; font-src ${qui} data:; connect-src 'none'; form-action 'none'; base-uri 'none'`);
      r.headers.set("x-content-type-options", "nosniff");
      return r;
    },
    // la vista dal vivo del browser del capo: solo finché il suo widget è sulla lavagna
    "/lavagna/dal-vivo": async () => {
      const f = lavagna.elenco().some((w) => w.id === ID_DAL_VIVO) ? await browser.dalVivo(CAPO) : null;
      return f
        ? new Response(new Uint8Array(f.img), { headers: { "content-type": "image/jpeg", "cache-control": "no-store", "x-indirizzo": encodeURIComponent(f.url), "x-titolo": encodeURIComponent(f.titolo.slice(0, 200)) } })
        : new Response("niente", { status: 404 });
    },
    "/mcp": async (req) => (await pronto, gestisciMcp(req, {
      membro: (token) => squadre.diToken(token) ?? operai.diToken(token),
      consumi: () => consumi.testo(),
      vista: (quale) => { mettiVista(quale); guscio({ t: "mostra", vista: "schermo" }); return "Sullo schermo intero."; },
      squadra: async (azione, a) => {
        if (azione === "crea") return squadre.crea(String(a.squadra ?? ""), Array.isArray(a.membri) ? a.membri : [], typeof a.obiettivo === "string" ? a.obiettivo : undefined);
        if (azione === "assegna") return squadre.assegna(String(a.squadra ?? ""), String(a.membro ?? ""), String(a.compito ?? ""));
        if (azione === "togli") {
          const r = await squadre.togli(String(a.squadra ?? ""), a.membro ? String(a.membro) : undefined);
          const via = agenda.pulisci((s, m) => squadre.esiste(s, m));
          return via.length ? `${r} Tolti anche dall'agenda: ${via.length} compiti programmati.` : r;
        }
        return squadre.stato();
      },
      passa: (chi, collega, compito, aspetta) => squadre.passa(chi, collega, compito, aspetta),
      lavagna: (azione, a, chi) => {
        if (azione === "metti") {
          const id = lavagna.metti(a);
          // la lavagna si vede solo a schermo intero; un membro non porta via lo schermo all'utente
          if (chi === CAPO) guscio({ t: "mostra", vista: "schermo" });
          direttore.attivita("lavagna", String(a.titolo ?? ""));
          return `Sulla lavagna (id ${id}).`;
        }
        if (azione === "togli") return lavagna.togli(String(a.id ?? "")) ? "Tolto." : "Non c'era.";
        return lavagna.pulisci() ? "Lavagna pulita." : "Era già vuota.";
      },
      apri: (percorso, modo) => {
        const r = apri(p.cartella, percorso, modo);
        // a schermo intero il Finder starebbe sotto: Jarvis passa all'overlay
        guscio({ t: "mostra", vista: "nessuna" });
        guscio({ t: "mostra", vista: "overlay" });
        direttore.attivita("file", r);
        return r;
      },
      lanciaTask: (c, i) => operai.lancia(c, i),
      statoTask: () => operai.stato(),
      ricorda: (chi, f) => {
        if (chi !== CAPO) {
          const dir = squadre.cartellaDi(chi);
          if (!dir) throw new Error("membro sconosciuto");
          appendFileSync(join(dir, "memoria.md"), `- ${f.trim().replace(/\n+/g, " ")}\n`);
          return "Aggiunto a memoria.md.";
        }
        const r = salvaRicordo(p.memoria, f); direttore.attivita("ricorda", f); return r;
      },
      diario: (g) => diario.testo(g),
      schermo: async () => {
        if (!modoLibero(config.modo) && !CHIEDE_SCHERMO.test(direttore.ultimoComando) && !(await direttore.chiediPermesso("Posso guardare il suo schermo?"))) throw new Error("l'utente non vuole che guardi lo schermo");
        const f = await fotoSchermo();
        direttore.attivita("schermo", "foto dello schermo");
        return f;
      },
      appunti: async () => {
        if (!modoLibero(config.modo) && !CHIEDE_APPUNTI.test(direttore.ultimoComando) && !(await direttore.chiediPermesso("Posso leggere quello che ha copiato?"))) throw new Error("l'utente non vuole che legga gli appunti");
        direttore.attivita("appunti", "legge il testo copiato");
        return leggiAppunti();
      },
      agenda: (azione, a) => {
        // a un membro: i nomi giusti, e solo se c'è
        const chi = azione === "aggiungi" && typeof a.membro === "string" && a.membro.trim() ? squadre.risolvi(String(a.squadra ?? ""), a.membro) : null;
        const r = azione === "aggiungi" ? agenda.aggiungi(chi ? { ...a, ...chi } : a) : azione === "togli" ? agenda.togli(String(a.id ?? "")) : agenda.testoElenco();
        if (azione !== "elenco") direttore.attivita("agenda", r);
        return r;
      },
      procedura: (azione, a) => {
        const r = azione === "salva"
          ? salvaProcedura(p.cartella, { titolo: String(a.titolo ?? ""), quando: String(a.quando ?? ""), passi: String(a.passi ?? "") })
          : togliProcedura(p.cartella, String(a.nome ?? ""));
        direttore.attivita("procedura", r);
        return r;
      },
      interfaccia: (azione) => {
        const vista = ({ impostazioni: "impostazioni", schermo_intero: "schermo", overlay: "overlay", nascondi: "nessuna" } as const)[azione as "overlay"];
        if (!vista) throw new Error(`azione sconosciuta: ${azione}`);
        if (vista === "overlay") guscio({ t: "mostra", vista: "nessuna" });
        guscio({ t: "mostra", vista });
        return "Fatto.";
      },
      browser: async (chi, strumento, a) => {
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
        // il ref: "e12"; il vecchio "elemento" numerico vale ancora
        const ref = typeof a.ref === "string" || typeof a.ref === "number" ? a.ref : typeof a.elemento === "number" || typeof a.elemento === "string" ? a.elemento : undefined;
        const b = { ref, testo: typeof a.testo === "string" ? a.testo : undefined, x: num(a.x), y: num(a.y) };
        switch (strumento) {
          case "apri": return browser.apri(chi, String(a.indirizzo ?? ""));
          case "foto": {
            const f = await browser.foto(chi, { ref, testo: b.testo, intera: a.intera === true });
            const nome = String(a.nome ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "pagina";
            const rel = `lavagna/foto/${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}-${nome}.jpg`;
            mkdirSync(join(p.cartella, "lavagna", "foto"), { recursive: true });
            writeFileSync(join(p.cartella, rel), f.img);
            return `Foto salvata in ${rel} (da ${f.url}${f.titolo ? `, «${f.titolo}»` : ""}). Per mostrarla: lavagna_metti con tipo immagine o galleria, percorso "${rel}", link "${f.url}".`;
          }
          case "leggi": return browser.leggi(chi, a.parte === "interattivi" ? "interattivi" : "tutto", a.testo === true);
          case "guarda": return browser.guarda(chi);
          case "clicca": return browser.clicca(chi, { ...b, modo: typeof a.modo === "string" ? a.modo : undefined });
          case "scrivi": return browser.scrivi(chi, { ref, x: b.x, y: b.y, scrivi: String(a.testo ?? ""), invio: a.invio === true });
          case "tasto": return browser.tasto(chi, String(a.tasti ?? ""), num(a.volte));
          case "scorri": return browser.scorri(chi, { ...b, direzione: typeof a.direzione === "string" ? a.direzione : undefined, quanto: num(a.quanto) });
          case "scegli": return browser.scegli(chi, { ref, valori: (Array.isArray(a.valori) ? a.valori : [a.valori]).filter((v): v is string => typeof v === "string") });
          case "naviga": return browser.naviga(chi, String(a.verso ?? "indietro"));
          case "mostra": return mostraBrowser(chi);
          case "schede": return browser.gestisciSchede(chi, String(a.azione ?? "elenco"), num(a.numero), typeof a.indirizzo === "string" ? a.indirizzo : undefined);
          case "attendi": return browser.attendi(chi, typeof a.testo === "string" && a.testo ? a.testo : undefined, num(a.secondi));
          case "scarica": return browser.scarica(chi, b);
          case "chiudi": await browser.chiudi(chi); return chi === CAPO ? "Finestra chiusa." : "La tua finestra è chiusa.";
          default: throw new Error(`strumento sconosciuto: browser_${strumento}`);
        }
      },
    })),
    "/ws": (req, srv) => {
      if (!originOk(req)) return new Response("origine non ammessa", { status: 403 });
      return srv.upgrade(req) ? undefined : new Response("serve un WebSocket", { status: 400 });
    },
  },
  fetch: () => new Response("non trovato", { status: 404 }),
  websocket: {
    close(ws) {
      // la finestra della configurazione chiusa con il pulsante rosso: l'overlay torna normale
      if (pagineBenvenuto.delete(ws) && !pagineBenvenuto.size) inBenvenuto(false);
    },
    async open(ws) {
      await pronto;
      ws.subscribe("hud");
      for (const m of istantanea()) ws.send(JSON.stringify(m));
      ws.send(JSON.stringify({ t: "nome", nome: config.nome }));
      ws.send(JSON.stringify({ t: "aspetto", ...infoAspetto(config, p.cartella) }));
      ws.send(JSON.stringify({ t: "operai", lista: operai.info() }));
      ws.send(JSON.stringify({ t: "squadre", lista: squadre.info() }));
      ws.send(JSON.stringify({ t: "consumi", ...consumi.info() }));
    },
    async message(ws, dati) {
      let c: Comando;
      try { c = JSON.parse(String(dati)); } catch { return; }
      await pronto;
      if (c.t === "benvenuto") { pagineBenvenuto.add(ws); inBenvenuto(true); }
      if (c.t === "benvenuto-fine") { pagineBenvenuto.clear(); inBenvenuto(false); }
      void comando(c, (m) => ws.send(JSON.stringify(m)));
    },
  },
});
collega(server);
console.log(`jarvis: in ascolto su http://${server.hostname}:${server.port}`);

// ---------------- voce, orecchie, capo, operai ----------------

const voce = await Voce.crea(config, p.modelli);
console.log(`voce: ${voce.nome}${voce.avviso ? ` (${voce.avviso})` : ""}`);
if (voce.avviso) invia({ t: "avviso", testo: voce.avviso });
/** Le frasi da avere pronte: cortesia e risposte brevi della personalità. */
function daPreparare() {
  const f = frasiDi(config.personalita);
  return [...config.cortesia, f.si, f.procedo, f.nonLoFaccio];
}
void voce.prepara(daPreparare()).catch(() => {});

let orecchie = new Orecchie(config.whisper, config.lingua, config.pausa);

// consumi degli agenti: token, costo ai prezzi delle API, limiti dell'abbonamento
const consumi = new Consumi(join(p.jarvis, "consumi.json"), (i) => invia({ t: "consumi", ...i }), () => config.cervello);
/** I connettori dell'utente per una sessione; quelli saltati (chiave mancante...) si dicono una volta nel registro. */
const saltatiDetti = new Set<string>();
function connettoriPer(http: boolean, chi = "") {
  const { server, saltati } = serverConnettori(config.connettori, chiave, http);
  for (const s of saltati) {
    const k = `${s.nome}:${s.perche}`;
    if (saltatiDetti.has(k)) continue;
    saltatiDetti.add(k);
    console.log(`connettore ${s.nome} saltato${chi ? ` (${chi})` : ""}: ${s.perche}`);
  }
  return server;
}
const extra: ExtraAgente = (chi) => ({ modello: () => config.modello, consumo: consumi.per(chi), modo: () => config.modo });

const diario = new Diario(join(p.jarvis, "diario"));
const agenda = new Agenda(join(p.jarvis, "agenda.json"));
const direttore = new Direttore({
  contesto: (comando, extra = []) => richiamo(p.cartella, comando, [`adesso: ${adesso()}`, ...extra]),
  diario,
  extra,
  rinomina: (nome) => {
    const prima = config.nome;
    config = { ...config, nome };
    scriviConfig(config);
    cambiaNome(prima);
    direttore.cambiaCervello().catch(() => {});
  },
  config: () => config,
  voce: () => voce,
  cartella: p.cartella,
  fileSessioni: p.sessioni,
  mcp: (http) => [...(http ? [serverMcp(`http://${HOST}:${PORTA}/mcp`)] : []), ...connettoriPer(http, "capo")],
  connettori: () => impronta(config.connettori, chiave),
  microfono: (acceso) => { microfono(acceso); guscio({ t: "mic", acceso }); },
  svuotaOrecchie: () => orecchie.svuota(),
  chiudiApp: () => void browser.chiudi(),
  // solo la finestra del capo tiene Jarvis piccolo: quelle dei membri lavorano per conto loro
  appAperta: (): boolean => browser.visibile() && browser.finestre().includes(CAPO),
  fineTurno: () => fineTurnoBrowser(),
  pulisciLavagna: () => lavagna.pulisci(),
  eco: () => voceIO() !== null,
  prossimo: () => agenda.prossimo(),
  punto: () => ({ diario: diario.testo("oggi", 6000), domani: agenda.domani(), squadre: squadre.stato() }),
  vista: (quale) => mettiVista(quale),
  lontano: {
    attivo: () => telegram.attivo && !!config.telegram.chat,
    annunci: () => telegram.attivo && !!config.telegram.chat && config.telegram.annunci,
    scrivi: (testo) => void telegram.scrivi(testo),
  },
});

// ---------------- telefono (Telegram) ----------------

/** Il codice per collegare la chat: nuovo a ogni avvio, solo in memoria. */
const codiceTelefono = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900000));
let statoTelefono: StatoTelegram = { t: "spento" };
const telegram = new Telegram({
  token: () => chiave("TELEGRAM_BOT_TOKEN"),
  chat: () => config.telegram.chat,
  codice: () => codiceTelefono,
  collega: (chat, chi) => {
    config = { ...config, telegram: { ...config.telegram, chat, chi } };
    scriviConfig(config);
    console.log(`telegram: collegata la chat di ${chi}`);
    invia(infoImpostazioni());
  },
  messaggio: (m) => void dalTelefono(m),
  stato: (s) => { statoTelefono = s; invia(infoImpostazioni()); },
});

/** Legge un audio qualsiasi (l'OGG dei vocali) come 16 kHz mono, con ffmpeg se c'è. */
async function audioDa(dati: Uint8Array): Promise<Float32Array> {
  const ff = trova("ffmpeg");
  if (!ff) throw new Error("per i vocali serve ffmpeg installato (per esempio con brew install ffmpeg); intanto scrivimi");
  const proc = Bun.spawn([ff, "-loglevel", "error", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", "16000", "pipe:1"], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  proc.stdin.write(dati);
  await proc.stdin.end();
  const pcm = new Int16Array(await new Response(proc.stdout).arrayBuffer());
  await proc.exited;
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i]! / 32768;
  return out;
}

/** Una risposta come vocale: la voce di Jarvis, in OGG Opus con ffmpeg. Le risposte lunghe restano solo scritte. */
async function rispondiAVoce(testo: string) {
  const ff = trova("ffmpeg");
  const t = testo.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();
  if (!ff || !t || t.length > 900) return;
  try {
    const clip = await voce.clip(t);
    const proc = Bun.spawn([ff, "-loglevel", "error", "-f", "f32le", "-ar", String(clip.rate), "-ac", "1", "-i", "pipe:0", "-c:a", "libopus", "-b:a", "32k", "-f", "ogg", "pipe:1"], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    proc.stdin.write(new Uint8Array(clip.samples.buffer, clip.samples.byteOffset, clip.samples.byteLength));
    await proc.stdin.end();
    const ogg = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
    if ((await proc.exited) === 0 && ogg.length) await telegram.vocale(ogg);
  } catch (e) { console.error("telegram: vocale:", e instanceof Error ? e.message : e); }
}

function canaleTelefono(vocale: boolean): Canale {
  return {
    nome: "telefono",
    // prima il testo (arriva subito), poi il vocale se il messaggio era un vocale
    rispondi: (testo) => { void telegram.scrivi(testo).then(() => (vocale && config.telegram.vocale ? rispondiAVoce(testo) : undefined)); },
    scrivendo: () => void telegram.scrivendo(),
  };
}

async function dalTelefono(m: MessaggioTelefono) {
  const parti: string[] = [];
  try {
    if (m.vocale) {
      if (m.vocale.durata > 600) { void telegram.scrivi("Il vocale è troppo lungo: al massimo dieci minuti."); return; }
      void telegram.scrivendo();
      const { dati } = await telegram.scarica(m.vocale.file);
      const testo = await orecchie.trascriviAudio(await audioDa(dati));
      if (!testo) { void telegram.scrivi("Non ho capito il vocale, me lo riscrivi?"); return; }
      parti.push(testo);
    }
    if (m.testo) parti.push(m.testo);
    if (m.foto) parti.push(`(l'utente ha mandato una foto dal telefono, salvata in ${await telegram.salva(m.foto.file, p.cartella, "foto.jpg")})`);
    if (m.documento) parti.push(`(l'utente ha mandato un file dal telefono, salvato in ${await telegram.salva(m.documento.file, p.cartella, m.documento.nome)})`);
    if (m.posizione) parti.push(`(posizione dell'utente adesso: latitudine ${m.posizione.lat}, longitudine ${m.posizione.lon})`);
  } catch (e) {
    void telegram.scrivi(`Non riesco a leggere il messaggio: ${e instanceof Error ? e.message : e}`);
    return;
  }
  const testo = parti.join("\n").trim();
  if (!testo) return;
  console.log(`telegram: ${testo.slice(0, 120)}`);
  invia({ t: "attivita", ora: new Date().toTimeString().slice(0, 8), tipo: "telefono", testo: testo.slice(0, 200) });
  // una domanda di permesso in sospeso: "sì", "no", "sempre" valgono come risposta
  if (direttore.aspettaRisposta && (sempre(testo) || siNo(testo) !== null)) { direttore.scritto(testo); return; }
  if (/^\/(stop|ferma)\b/i.test(testo)) { direttore.interrompi(); void telegram.scrivi("Fermo."); return; }
  if (/^\/start\b/i.test(testo)) { void telegram.scrivi("Ci sono. Scrivimi o mandami un vocale."); return; }
  void direttore.esegui(
    `${testo}\n\n(Messaggio dal telefono: l'utente non è al computer e leggerà la risposta per iscritto, quindi puoi usare elenchi brevi e link; non mostrare niente sullo schermo a meno che lo chieda.)`,
    false, canaleTelefono(!!m.vocale));
}

const operai: Operai = new Operai(p.progetti, () => config.cervello, () => config.operai_max, {
  aggiorna: (lista) => {
    invia({ t: "operai", lista });
    // il quartier generale aperto segue anche gli operai
    if (lavagna.elenco().some((w) => w.id === "squadre-arena")) for (const x of vistaSquadre(squadre.info(), config.nome, lista)) lavagna.metti(x);
  },
  finito: (o, riassunto, ok) => {
    direttore.annunciaFine(o.nome, riassunto, ok);
    squadre.avanza();
    // la sua finestra di Chrome: dietro le quinte non serve più; visibile, la chiude l'utente
    if (!browser.visibile()) void browser.chiudi(chiOperaio(o.id));
  },
  permesso: (o, req) => direttore.permesso(req, `l'operaio su ${o.nome}`),
  attivita: (tipo, testo) => direttore.attivita(tipo, testo),
}, () => squadre.attivi(), extra, (http, token) => [...(http ? [serverMcp(`http://${HOST}:${PORTA}/mcp`, token)] : []), ...connettoriPer(http)]);
const squadre: Squadre = new Squadre({
  cartella: p.cartella,
  fileSessioni: join(p.jarvis, "squadre.json"),
  cervello: () => config.cervello,
  max: () => config.operai_max,
  altriAttivi: () => operai.attivi().length,
  mcp: (token, http) => [...(http ? [serverMcp(`http://${HOST}:${PORTA}/mcp`, token)] : []), ...connettoriPer(http)],
  connettori: () => impronta(config.connettori, chiave),
  strumenti: STRUMENTI_MEMBRO,
  nomeCapo: () => config.nome,
  lingua: () => config.lingua,
  chiudiFinestra: (id) => void browser.chiudi(id),
  extra,
}, {
  aggiorna: (lista) => {
    invia({ t: "squadre", lista });
    // la vista delle squadre è aperta: segue i membri dal vivo
    if (lavagna.elenco().some((w) => w.id === "squadre-arena")) for (const x of vistaSquadre(lista, config.nome, operai.info())) lavagna.metti(x);
  },
  finito: (m, squadra, riassunto, ok) => direttore.annunciaMembro(m.nome, squadra, riassunto, ok),
  permesso: (m, squadra, req) => direttore.permesso(req, `${m.nome} della squadra ${squadra}`),
  attivita: (tipo, testo) => direttore.attivita(tipo, testo),
});
// Browser di Jarvis: profilo nei dati dell'app, fuori dalla cartella di lavoro (gli agenti
// non devono leggerne cookie e accessi); i download vanno in download/ nella cartella di lavoro.
const lavagna = new Lavagna(p.cartella, (widget) => {
  // l'utente (o l'agente) ha tolto la vista dal vivo: non torna finché il browser non si chiude
  if (!togliendoDalVivo && !widget.some((w) => w.id === ID_DAL_VIVO) && conDalVivo) dalVivoTolta = true;
  conDalVivo = widget.some((w) => w.id === ID_DAL_VIVO);
  invia({ t: "lavagna", widget });
});

// Vista dal vivo: quando il browser del capo lavora dietro le quinte, la lavagna mostra la sua
// pagina (con il cursore di Jarvis) e l'azione di adesso, così a schermo intero l'utente vede cosa
// fa, e con un clic sulla carta la usa lui (clic, rotella, tasti: `browser-usa`). Con la finestra
// vera davanti non serve.
let conDalVivo = false, dalVivoTolta = false, togliendoDalVivo = false;
/** Lo schermo intero è davanti; in sviluppo (senza guscio) la pagina di prova fa da schermo intero. */
const aSchermoIntero = () => direttore.aSchermoIntero() || process.env.JARVIS_SIDECAR !== "1";
function vistaDalVivo(azione: string) {
  if (dalVivoTolta || !browser.dietroLeQuinte()) return;
  lavagna.metti({ id: ID_DAL_VIVO, tipo: "browser", titolo: `Il browser di ${config.nome}`, sottotitolo: "dal vivo", larghezza: 8, altezza: 4, dati: { azione } });
}
function togliDalVivo() {
  togliendoDalVivo = true;
  try { lavagna.togli(ID_DAL_VIVO); } finally { togliendoDalVivo = false; }
}

/** Un file con le richieste a pezzi (Range): i video si possono far partire e scorrere. */
function conIntervallo(req: Request, percorso: string, tipo: string): Response {
  const f = Bun.file(percorso);
  const intestazioni = { "content-type": tipo, "cache-control": "no-store", "accept-ranges": "bytes" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (!m || (!m[1] && !m[2])) return new Response(f, { headers: intestazioni });
  const tot = f.size;
  const da = m[1] ? Number(m[1]) : Math.max(0, tot - Number(m[2]));
  const a = m[1] && m[2] ? Math.min(Number(m[2]), tot - 1) : tot - 1;
  if (da >= tot || da > a) return new Response(null, { status: 416, headers: { "content-range": `bytes */${tot}` } });
  return new Response(f.slice(da, a + 1), { status: 206, headers: { ...intestazioni, "content-range": `bytes ${da}-${a}/${tot}`, "content-length": String(a - da + 1) } });
}
const sistema = new Sistema(
  () => ({ cervello: config.modello ? `${config.cervello} · ${config.modello}` : config.cervello, eco: voceIO() !== null, citta: config.meteo, lingua: config.lingua }),
  (i) => invia({ t: "sistema", ...i }),
);
sistema.avvia();
/** Una vista pronta sulla lavagna, al posto di quello che c'era: la memoria, o squadre e operai al lavoro. */
function mettiVista(quale: "memoria" | "squadre") {
  lavagna.pulisci();
  const w = quale === "memoria" ? vistaMemoria(p.cartella, join(p.jarvis, "diario")) : vistaSquadre(squadre.info(), config.nome, operai.info());
  for (const x of w) lavagna.metti(x);
}

/** Il browser del capo si è aperto mentre Jarvis era a schermo intero: Jarvis è passato al widget in alto a destra, e a fine turno ci torna. */
let browserSopra = false;
/** L'utente deve guardare o fare qualcosa nella pagina (mostra, verifica, password): resta aperta. */
let tieniBrowser = false;

/** Fine del turno: il browser aperto dallo schermo intero solo per lavorare si chiude, e Jarvis torna a schermo intero. */
function fineTurnoBrowser() {
  if (!browserSopra || tieniBrowser || !browser.visibile() || !browser.finestre().includes(CAPO)) return;
  void browser.chiudi(CAPO).then(() => {
    // il browser resta acceso per i membri: Jarvis torna a schermo intero lo stesso
    if (browserSopra) { browserSopra = false; guscio({ t: "mostra", vista: "schermo" }); }
  });
}

/** La pagina davanti all'utente: la finestra vera; dietro le quinte a schermo intero, sulla lavagna (vista dal vivo, usabile). */
function mostraBrowser(chi: string, perche = "aspetta te"): Promise<string> {
  if (chi === CAPO) tieniBrowser = true;
  if (chi === CAPO && browser.dietroLeQuinte() && aSchermoIntero()) {
    dalVivoTolta = false;
    vistaDalVivo(perche);
    return Promise.resolve("La pagina è sulla lavagna, a schermo intero: l'utente la vede e la può usare (clic, scorrere, scrivere). Se deve fare un accesso con la password o non ci riesce da lì, la finestra vera si apre quando scrivi in un campo password.");
  }
  return browser.inVista(chi);
}

const browser: Browser = new Browser(process.env.JARVIS_BROWSER ?? join(datiApp(), "browser"), join(p.cartella, "download"),
  (chi) => (chi === CAPO ? { nome: config.nome, colore: "#3B82F6" }
    : chi.startsWith("operaio/") ? { nome: `Operaio #${chi.slice(8)}`, colore: "#F59E0B" }
    : squadre.guidatore(chi) ?? { nome: chi, colore: "#9AA0AA" }), {
  // il capo si vede nell'HUD; i membri finiscono nelle attività (lo fa già squadre)
  azione: (chi, t) => { if (chi === CAPO) { direttore.azioneBrowser(t); vistaDalVivo(t); } },
  chiuso: (): void => {
    dalVivoTolta = false; togliDalVivo(); direttore.appChiusa();
    tieniBrowser = false;
    // era partito dallo schermo intero: Jarvis ci torna
    if (browserSopra) { browserSopra = false; guscio({ t: "mostra", vista: "schermo" }); }
  },
  // mentre Jarvis usa il browser resta sempre in vista: piccolo in alto a destra, con la finestra accanto
  mostra: () => {
    togliDalVivo();
    if (aSchermoIntero()) browserSopra = true;
    guscio({ t: "mostra", vista: "nessuna" }); guscio({ t: "mostra", vista: "overlay" });
  },
  // su macOS solo l'app attiva cede il primo piano: il guscio porta davanti il nostro Chrome
  davanti: (pid) => guscio({ t: "attiva", pid }),
  serveUtente: (chi) => { if (chi === CAPO) tieniBrowser = true; },
  permesso: (titolo) => direttore.chiediPermesso(titolo),
  liberi: () => modoLibero(config.modo),
  // se l'utente è al computer il capo apre la sua finestra (Jarvis passa al widget in alto a destra);
  // dal telefono o dall'agenda dietro le quinte, e la pagina va sulla lavagna; membri e operai sempre dietro
  dietro: (chi) => config.browser !== "davanti" && (chi !== CAPO || !direttore.dalComputer()),
  // membri e operai non hanno lo schermo: lo dicono all'agente, che lo passa al capo
  verifica: (chi) => chi === CAPO ? mostraBrowser(chi, "verifica anti-robot: tocca a te") : Promise.resolve("Sei dietro le quinte: di' a chi ti ha dato il compito che serve la verifica dell'utente."),
});


// Gli agenti si provano una volta (in parallelo); "ricontrolla" ricomincia.
// Dichiarati prima di siamoPronti: una pagina che si collega durante l'avvio li legge subito.
let provati: StatoCervello[] | null = null;
let provando: Promise<void> | null = null;

let schermi: Schermo[] = [];
let chiudendo = false;
siamoPronti();

async function avviaOrecchie() {
  orecchie.removeAllListeners();
  orecchie.breve = () => direttore.aspettaRisposta;
  orecchie.serveNome = (testo) => !trovaNome(testo, config.nome).trovato && direttore.serveNome();
  orecchie.nomeIn = (testa) => (trovaNome(testa, config.nome).trovato ? config.nome : null);
  orecchie.on("sentito", (x) => {
    if (process.env.JARVIS_DEBUG) console.log(`orecchie: "${x.testo}" (trascritto in ${x.ms} ms)`);
    direttore.sentito(x);
  });
  orecchie.on("voce", (v) => { direttore.voceUtente(v); invia({ t: "utente", parla: v }); });
  let pronta = false;
  try { pronta = await orecchie.avvia(); }
  catch (e) {
    orecchie.ferma();
    const errore = e instanceof Error ? e.message : String(e);
    console.error("orecchie: inizializzazione fallita:", errore);
    invia({ t: "avviso", testo: `Ascolto non disponibile: ${errore}. I comandi scritti restano disponibili.` });
    return false;
  }
  if (pronta) {
    console.log(`orecchie: ${nomeAscolto(config.whisper)} pronto`);
    // primo avvio: appena può sentire, Jarvis chiede come chiamarlo (una volta sola)
    if (nomeDaChiedere && process.env.JARVIS_MIC !== "0") { nomeDaChiedere = false; setTimeout(() => direttore.chiediNome(), 1500); }
    return true;
  }
  const mancano = orecchie.mancanti();
  console.log(`orecchie: mancano i modelli ${mancano.join(", ")}`);
  invia({ t: "avviso", testo: "Per sentirti servono i modelli di ascolto: scaricali dalle Impostazioni." });
  return false;
}

// Microfono acceso all'avvio (JARVIS_MIC=0 per lasciarlo spento); il menu lo spegne.
const orecchiePronte = await avviaOrecchie();
// Il microfono parte solo quando il trascrittore è pronto: evita frame durante il caricamento nativo.
microfono(orecchiePronte && process.env.JARVIS_MIC !== "0");
// Prima volta (o mancano i modelli): la configurazione guidata, che non scarica niente da sola.
// Il nome lo chiede lei, all'ultimo passo.
if (!orecchiePronte || primoAvvio) { nomeDaChiedere = false; guscio({ t: "mostra", vista: "benvenuto" }); }

// il capo parte subito: il primo comando non aspetta l'avvio a freddo
// abitudini e promemoria: partono da soli, ma aspettano che Jarvis abbia finito di parlare o lavorare
agenda.avvia((i) => (i.membro ? squadre.libero(i.squadra!, i.membro) : !direttore.occupato), (i) => {
  console.log(`agenda: ${i.tipo} "${i.testo.slice(0, 60)}"${i.membro ? ` a ${i.membro}` : ""}`);
  if (!i.membro) return direttore.proattivo(i);
  try {
    squadre.assegna(i.squadra!, i.membro, i.testo, true);
  } catch (e) {
    // il membro non c'è più: il compito programmato se ne va con lui
    console.error("agenda:", e instanceof Error ? e.message : e);
    agenda.pulisci((s, m) => squadre.esiste(s, m));
  }
});

direttore.avviaCapo().catch((e) => {
  console.error("capo:", e instanceof Error ? e.message : e);
  invia({ t: "avviso", testo: `${config.cervello}: non riesco ad avviarlo. Hai fatto il login?` });
});
console.log(`jarvis: pronto in ${((performance.now() - avvio) / 1000).toFixed(1)} s`);

// ---------------- guscio ----------------

ascoltaGuscio(() => void esci());
// lo schermo scelto vale da subito; l'elenco dei monitor (schermi, dichiarato prima di siamoPronti) serve alle Impostazioni
guscio({ t: "schermo", id: config.schermo });
guscio({ t: "chiedi-schermi" });
if (process.env.JARVIS_DEMO === "1") avviaDemo();
eventi.on("guscio", (c) => {
  if (c.t === "mic") { microfono(c.acceso); if (!c.acceso) orecchie.svuota(); }
  if (c.t === "vista") { invia({ t: "vista", overlay: c.overlay, schermo: c.schermo }); direttore.vista(c.overlay, c.schermo); }
  if (c.t === "area") browser.impostaArea({ x: c.x, y: c.y, w: c.w, h: c.h });
  if (c.t === "schermi" && Array.isArray(c.elenco)) {
    const prima = JSON.stringify(schermi);
    schermi = c.elenco.slice(0, 12);
    if (JSON.stringify(schermi) !== prima) invia(infoImpostazioni());
  }
  if (c.t === "scorciatoia") { console.log("guscio: scorciatoia ricevuta"); if (demoAttiva()) fermaDemo(); direttore.scorciatoia(); }
});

// ---------------- comandi dall'HUD e dalle Impostazioni ----------------

function infoImpostazioni() {
  return {
    t: "impostazioni" as const,
    config,
    modelli: elenco(),
    vociKokoro: vociKokoroPer(config.lingua),
    vociSupertonic: VOCI_SUPERTONIC,
    vociQwen: VOCI_QWEN,
    vociCreateQwen: VOCI_CREATE_QWEN,
    motoreQwen: motoreQwen(),
    vociSistema: [] as string[],
    cervelli: CERVELLI.map((c) => ({ id: c, installato: installato(c) })),
    modelliCervello: direttore.modelli(),
    modiCervello: direttore.modi(),
    personalita: PERSONALITA.map(({ id, nome, descrizione }) => ({ id, nome, descrizione })),
    schermi,
    elevenlabs: !!chiave("ELEVENLABS_API_KEY"),
    cartella: p.cartella,
    voceAttiva: voce.nome,
    connettori: infoConnettori(config.connettori, chiave),
    catalogo: catalogoVista(),
    telefono: {
      token: !!chiave("TELEGRAM_BOT_TOKEN"),
      stato: statoTelefono,
      codice: config.telegram.chat ? "" : codiceTelefono,
      chi: config.telegram.chi,
      annunci: config.telegram.annunci,
      vocale: config.telegram.vocale,
      ffmpeg: !!trova("ffmpeg"),
    },
  };
}

/** Salva solo le chiavi note, con i tipi giusti. */
function applica(mod: Record<string, unknown>): Config {
  const c: Config = structuredClone(config);
  const testo = (v: unknown, ok?: string[]) => typeof v === "string" && (!ok || ok.includes(v)) ? v : undefined;
  c.voce = (testo(mod.voce, ["sistema", "kokoro", "supertonic", "qwen", "elevenlabs"]) as Config["voce"]) ?? c.voce;
  if (mod.velocita !== undefined) c.velocita = limitaVelocita(mod.velocita);
  if (mod.pausa !== undefined) c.pausa = limitaPausa(mod.pausa);
  c.kokoro.voce = testo(mod.voceKokoro, vociKokoroPer(c.lingua)) ?? c.kokoro.voce;
  c.supertonic.voce = testo(mod.voceSupertonic, [...VOCI_SUPERTONIC]) ?? c.supertonic.voce;
  c.qwen.voce = testo(mod.voceQwen, [...VOCI_QWEN, ...Object.keys(VOCI_CREATE_QWEN)]) ?? c.qwen.voce;
  c.sistema.voce = typeof mod.voceSistema === "string" ? mod.voceSistema : c.sistema.voce;
  c.elevenlabs.voce = testo(mod.voceElevenlabs) ?? c.elevenlabs.voce;
  c.whisper = (testo(mod.whisper, ASCOLTI) as Config["whisper"]) ?? c.whisper;
  c.cervello = (testo(mod.cervello, [...CERVELLI]) as Config["cervello"]) ?? c.cervello;
  if (typeof mod.modello === "string") c.modello = mod.modello.trim().slice(0, 120);
  c.aspetto = (testo(mod.aspetto, ["overlay", "schermo_intero"]) as Config["aspetto"]) ?? c.aspetto;
  c.browser = (testo(mod.browser, ["dietro", "davanti"]) as Config["browser"]) ?? c.browser;
  if (typeof mod.schermo === "string") c.schermo = mod.schermo.slice(0, 200);
  const nome = nomeValido(mod.nome);
  if (nome) c.nome = nome;
  if (typeof mod.meteo === "string") c.meteo = mod.meteo.trim().slice(0, 60);
  if (typeof mod.personalita === "string" && PERSONALITA.some((x) => x.id === mod.personalita)) {
    if (mod.personalita !== c.personalita) c.cortesia = cortesiaDi(mod.personalita, c.cortesia);
    c.personalita = mod.personalita;
  }
  if (typeof mod.personalita_testo === "string") c.personalita_testo = mod.personalita_testo.replace(/\s+/g, " ").trim().slice(0, 600);
  if (mod.hud !== undefined) c.hud = applicaHud(c.hud, mod.hud);
  if (typeof mod.modo === "string") c.modo = mod.modo.trim().slice(0, 60);
  // un altro agente ha altre modalità: si riparte dalla sua predefinita
  if (c.cervello !== config.cervello && mod.modo === undefined) c.modo = "";
  if (typeof mod.operai_max === "number") c.operai_max = Math.max(0, Math.min(4, Math.round(mod.operai_max)));
  return c;
}

function scriviConfig(c: Config) {
  const testa = existsSync(p.config) ? readFileSync(p.config, "utf8").split("\n").filter((r) => r.startsWith("#")).join("\n") : "";
  writeFileSync(p.config, `${testa ? testa + "\n" : ""}${Bun.YAML.stringify(c, null, 2)}\n`);
}

async function comando(c: Comando, rispondi: (m: object) => void) {
  switch (c.t) {
    case "ping": rispondi({ t: "pong" }); break;
    case "log": console.log(`[hud] ${String(c.testo).slice(0, 500)}`); break;
    case "imposta-stato":
      if (STATI.includes(c.stato)) { if (demoAttiva()) fermaDemo(); invia({ t: "stato", stato: c.stato, etichetta: c.etichetta }); }
      break;
    case "demo": demoAttiva() ? fermaDemo() : avviaDemo(); break;
    case "apri-guida": {
      // solo le sezioni della guida su GitHub, nel browser predefinito dell'utente
      const url = indirizzoGuida(String(c.sezione ?? ""), config.lingua);
      if (url) Bun.spawn(process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["explorer", url] : ["xdg-open", url], { stdout: "ignore", stderr: "ignore" });
      break;
    }
    case "browser-usa":
      if (conDalVivo) void browser.usa(CAPO, c);
      break;
    case "lavagna-demo": {
      if (process.env.JARVIS_SIDECAR === "1") break; // solo in sviluppo
      if (c.quale === "operai") {
        const ora = Date.now();
        invia({ t: "operai", lista: [
          { id: 1, nome: "sito-pizzeria", stato: "lavora", inizio: ora - 4 * 60_000, ultimo: "index.html",
            passi: ["fatto", "fatto", "in_corso", "da_fare", "da_fare"], nomiPassi: ["Leggo il brief", "Creo il progetto", "Scrivo le pagine", "Aggiungo il menu", "Provo nel browser"] },
          { id: 2, nome: "ricerca-ads", stato: "permesso", inizio: ora - 70_000, ultimo: "note.md",
            passi: ["fatto", "in_corso", "da_fare"], nomiPassi: ["Apro la libreria", "Leggo le prime 6", "Riassumo"] },
        ] });
        invia({ t: "sentito", testo: "Quante impression fanno le prime sei?", comando: true });
        invia({ t: "frase", testo: "In tutto circa 412 mila, signore. La terza va molto meglio delle altre.", ritardo: 0, durata: 1200, parole: [], analisi: { fps: 30, v: [], b: [] } });
        break;
      }
      lavagna.pulisci();
      if (c.quale === "vuota") break;
      const ads = { tipo: "barre", titolo: "Impression delle prime 6 ads «flashcard»", sottotitolo: "migliaia",
        dati: { etichette: ["Studio A", "Studio B", "Studio C", "Studio D", "Studio E", "Studio F"], valori: [48, 31, 162, 57, 74, 40], unita: "k" } };
      if (c.quale === "squadre") {
        const ora = Date.now();
        const lista: InfoSquadra[] = [{ id: "vendite", nome: "Vendite", obiettivo: "più clienti dalle ads", membri: [
          { id: "vendite/ada", nome: "Ada", ruolo: "controlla le Meta Ads", colore: "#F472B6", stato: "lavora", fa: "web", coda: 0, inizio: ora - 95_000,
            compito: "Controlla le campagne di questa settimana e dimmi quale rende di più", passi: ["fatto", "in_corso", "da_fare"], nomiPassi: ["Apro Gestione inserzioni", "Leggo spesa e CPA", "Riassumo"] },
          { id: "vendite/bea", nome: "Bea", ruolo: "scrive post e testi delle ads", colore: "#34D399", stato: "aspetta", coda: 0, inizio: ora - 40_000,
            compito: "Tre testi nuovi per la campagna migliore", passi: [], ultimo: "aspetta i numeri di Ada" },
          { id: "vendite/carlo", nome: "Carlo", ruolo: "risponde ai commenti", colore: "#FBBF24", stato: "fermo", coda: 0, passi: [],
            risultato: "Ho risposto a 12 commenti, due chiedono i prezzi: te li ho segnati in memoria." },
        ] }, { id: "sviluppo", nome: "Sviluppo", membri: [
          { id: "sviluppo/dario", nome: "Dario", ruolo: "sistema il sito", colore: "#60A5FA", stato: "permesso", coda: 1, inizio: ora - 30_000,
            compito: "Pubblica la pagina prezzi nuova", passi: [] },
          { id: "sviluppo/elsa", nome: "Elsa", ruolo: "prova le pagine", colore: "#A78BFA", stato: "errore", coda: 0, passi: [],
            compito: "Prova il modulo delle prenotazioni" },
        ] }];
        const finti: InfoOperaio[] = [
          { id: 1, nome: "idraulico-milano", stato: "lavora", fa: "terminale", inizio: ora - 200_000, passi: ["fatto", "in_corso", "da_fare"], nomiPassi: ["Struttura", "Stile", "Contatti"] },
          { id: 2, nome: "menu-pizzeria", stato: "lavora", fa: "file", inizio: ora - 60_000, passi: ["in_corso", "da_fare"], nomiPassi: ["Leggo il menu", "Scrivo la pagina"] },
        ];
        invia({ t: "squadre", lista });
        invia({ t: "operai", lista: finti });
        for (const x of vistaSquadre(lista, config.nome, finti)) lavagna.metti(x);
        // le sfere cambiano forma: Ada passa da un lavoro all'altro
        const giro = ["cerca", "file", "terminale", "ragiona", "web"] as const;
        giro.forEach((fa, i) => setTimeout(() => {
          if (!lavagna.elenco().some((w) => w.id === "squadre-arena")) return;
          lista[0]!.membri[0]!.fa = fa;
          for (const x of vistaSquadre(lista, config.nome, finti)) lavagna.metti(x);
        }, 2500 * (i + 1)));
        break;
      }
      if (c.quale === "vivi") {
        const voci = (fatti: number) => ["Leggo il brief del cliente", "Scelgo i colori e il logo", "Scrivo la pagina del menu", "Metto il modulo delle prenotazioni", "Provo sul telefono"]
          .map((testo, i) => ({ testo, stato: i < fatti ? "fatto" : i === fatti ? "in_corso" : "da_fare", nota: i === 3 ? "aspetta gli orari dal cliente" : undefined }));
        lavagna.metti({ id: "sito", tipo: "compiti", titolo: "Sito della pizzeria", centro: true, larghezza: 5, dati: { voci: voci(2) } });
        lavagna.metti({ tipo: "cronologia", titolo: "La sua giornata", larghezza: 4, dati: { eventi: [
          { quando: "9:00", titolo: "Riunione con Marco", nota: "il preventivo del sito", stato: "fatto" },
          { quando: "11:30", titolo: "Registrare il video", stato: "adesso" },
          { quando: "15:00", titolo: "Dentista" },
          { quando: "19:00", titolo: "Riassunto della giornata", nota: "abitudine di ogni sera", stato: "poi" },
        ] } });
        lavagna.metti({ tipo: "progresso", titolo: "Pausa", sottotitolo: "timer", larghezza: 3, dati: { secondi: 95, nota: "poi si torna al video" } });
        lavagna.metti({ tipo: "progresso", titolo: "Spazio sul disco", larghezza: 3, dati: { valore: 312, totale: 500, unita: "GB" } });
        setTimeout(() => lavagna.metti({ id: "sito", tipo: "compiti", titolo: "Sito della pizzeria", centro: true, larghezza: 5, dati: { voci: voci(3) } }), 3500);
        break;
      }
      if (c.quale === "testo") {
        lavagna.metti({ tipo: "nota", titolo: "Dove si trova il file", dati: { testo: "**Cartella:**\nprogetti/demo\n\n**File:**\nidee.md" } });
        lavagna.metti({ tipo: "nota", titolo: "Idee", larghezza: 8, dati: { testo: "**1. Prima e dopo**\nStesso prompt, a sinistra senza e a destra con.\n\n**2. Un comando, un minuto**\nVideo di 15 secondi.\n\n**3. Il sito in un'ora**\nGancio per chi costruisce con l'AI." } });
        lavagna.metti({ tipo: "numero", titolo: "Idee scritte", dati: { valore: "4", nota: "nel file idee.md" } });
        break;
      }
      if (c.quale === "una") { lavagna.metti({ ...ads, larghezza: 8, altezza: 4 }); break; }
      if (c.quale === "media") {
        // ads finte disegnate al volo (svg) nella cartella di lavoro, come le foto di browser_foto
        const dir = join(p.cartella, ".jarvis", "prova-lavagna");
        mkdirSync(dir, { recursive: true });
        const colori = ["#F59E0B", "#5EEAD4", "#F472B6", "#60A5FA", "#A3E635", "#F87171"];
        const ads = ["Caricatura in 10 secondi", "Il tuo ritratto, versione cartoon", "Regala una caricatura", "Da selfie a fumetto", "Stile Pixar, una foto", "Caricature per le feste"];
        const elementi = ads.map((t, i) => {
          const f = `ad-${i + 1}.svg`;
          writeFileSync(join(dir, f), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#111318"/><circle cx="200" cy="200" r="${90 + i * 6}" fill="${colori[i]}" opacity=".85"/><circle cx="170" cy="185" r="12" fill="#111318"/><circle cx="230" cy="185" r="12" fill="#111318"/><path d="M160 240 q40 ${20 + i * 4} 80 0" stroke="#111318" stroke-width="8" fill="none"/><text x="200" y="420" fill="#E7E9EE" font-family="system-ui" font-size="26" text-anchor="middle">${t}</text></svg>`);
          return { percorso: `.jarvis/prova-lavagna/${f}`, didascalia: t, link: `https://www.facebook.com/ads/library/?id=${1000 + i}` };
        });
        lavagna.metti({ tipo: "galleria", titolo: "Ads attive: caricature con IA", sottotitolo: "Meta Ad Library, 6 di 41", centro: true, dati: { elementi } });
        lavagna.metti({ tipo: "html", titolo: "Cosa funziona", larghezza: 5, altezza: 2, dati: { media: { a: elementi[0]!.percorso, b: elementi[2]!.percorso }, html: '<div style="display:flex;gap:16px;height:100%;align-items:flex-start"><img src="media:a" style="height:100%;border-radius:8px"><div style="flex:1"><b style="color:var(--accento)">Prima del secondo 2</b><p style="margin:6px 0 14px;color:#C9CDD4">La faccia trasformata subito, senza logo.</p><img src="media:b" style="height:90px;border-radius:6px;opacity:.7"></div></div>' } });
        lavagna.metti({ tipo: "nota", titolo: "In breve", larghezza: 7, altezza: 2, dati: { testo: "**6 ads** su 41 girano da più di 30 giorni.\nTutte mostrano **il prima e il dopo** nel primo secondo." } });
        break;
      }
      if (c.quale === "notizie") {
        lavagna.metti({ tipo: "tabella", titolo: "Notizie di oggi, 8 dicembre", sottotitolo: "Fonti: Ansa, Sky TG24, Adnkronos, Euronews", larghezza: 6, altezza: 4, dati: {
          colonne: ["Ambito", "Notizia"], righe: [
            ["Politica", "Ad Atreju Marine Le Pen divide il centrodestra. Tajani prende le distanze, Meloni media."],
            ["Politica", "A Milano si discute delle comunali. Conte invita alla prudenza sulle alleanze."],
            ["Esteri", "Zelensky in Finlandia per un vertice sulla sicurezza. Da Washington nuove pressioni per un accordo."],
            ["Esteri", "Il Cremlino definisce atto ostile i dati forniti da Berlino a Kiev."],
            ["Esteri", "In Gambia vince Adama Barrow: festeggiamenti in strada."],
            ["Cronaca", "A Firenze riaperte le indagini sulla scomparsa di Kata. Un messaggio vocale riapre il caso."],
            ["Sport", "Champions: la Roma gioca stasera contro lo Sporting."],
          ] } });
        break;
      }
      lavagna.metti({ ...ads, centro: true, larghezza: 6, altezza: 3 });
      lavagna.metti({ tipo: "numero", titolo: "Impression totali", dati: { valore: "412", unita: "mila", variazione: "+18% sulla settimana", nota: "le prime 6 ads" } });
      lavagna.metti({ tipo: "nota", titolo: "In breve", dati: { testo: "La **terza** fa da sola il **39%** delle impression.\nUsa un video di 9 secondi." } });
      lavagna.metti({ tipo: "tabella", titolo: "Dettaglio", larghezza: 5, altezza: 1, dati: { colonne: ["Inserzionista", "Dal", "Impr."], righe: [["Studio C", "1 nov", "162k"], ["Studio E", "25 nov", "74k"]], evidenzia: 0 } });
      lavagna.metti({ tipo: "torta", titolo: "Formati", larghezza: 4, altezza: 1, dati: { etichette: ["video", "immagine", "carosello"], valori: [5, 3, 2] } });
      lavagna.metti({ tipo: "linee", titolo: "Impression al giorno", larghezza: 3, altezza: 1, dati: { etichette: ["lun", "mar", "mer", "gio", "ven", "sab", "dom"], serie: [{ nome: "questa settimana", valori: [40, 52, 61, 58, 70, 66, 65] }, { nome: "scorsa", valori: [38, 41, 45, 50, 49, 52, 55] }] } });
      break;
    }
    case "scrivi": if (c.testo?.trim()) direttore.scritto(c.testo.trim()); break;
    case "impostazioni": guscio({ t: "chiedi-schermi" }); rispondi({ ...infoImpostazioni(), vociSistema: await vociSistema(config) }); break;
    case "benvenuto": {
      const m = macchina(p.cartella);
      rispondi({
        t: "benvenuto", macchina: m, profili: profili(m), consigliato: consigliato(m), voci: vociBenvenuto(m), aiuto: aiutoAgenti(), modelli: elenco(),
        cervelli: (provati ?? CERVELLI.map((id) => ({ id, stato: "controllo" as const }))),
        config: {
          cervello: config.cervello, modello: config.modello, whisper: config.whisper, voce: config.voce, nome: config.nome,
          // la voce precisa del motore scelto, per accendere la carta giusta nel passo "voce"
          dettaglioVoce: config.voce === "kokoro" ? config.kokoro.voce : config.voce === "supertonic" ? config.supertonic.voce
            : config.voce === "qwen" ? config.qwen.voce : "",
        },
      });
      if (!provati) void provaCervelli();
      break;
    }
    // un agente appena installato: il suo comando sta in un PATH che l'app non aveva all'avvio
    case "benvenuto-prova": completaPath(); provati = null; void provaCervelli(); break;
    case "benvenuto-nome":
      if (orecchie.pronte) direttore.chiediNome();
      break;
    case "benvenuto-fine":
      // il nome l'ha scelto nella pagina: il prossimo "Jarvis" è una chiamata, non la risposta alla domanda
      direttore.smettiDiChiedereNome();
      guscio({ t: "mostra", vista: "benvenuto-via" });
      // "Apri le Impostazioni": nell'app le apre il guscio; in un browser normale la pagina ci va da sola
      if (c.impostazioni) {
        if (process.env.JARVIS_SIDECAR === "1") guscio({ t: "mostra", vista: "impostazioni" }); else rispondi({ t: "vai", dove: "/impostazioni" });
      }
      // le prove della configurazione ("che ore sono?") non restano nella memoria della conversazione
      void direttore.nuovaConversazione().catch((e) => console.error("benvenuto: nuova conversazione:", e));
      // con l'overlay, come gli altri annunci: la pagina della configurazione si sta chiudendo
      setTimeout(() => direttore.annuncia(frasiDi(config.personalita).pronto(config.nome)), 600);
      break;
    case "apri-benvenuto":
      // nell'app la apre il guscio; in sviluppo (browser normale) la pagina ci va da sola
      if (process.env.JARVIS_SIDECAR === "1") guscio({ t: "mostra", vista: "benvenuto" }); else rispondi({ t: "vai", dove: "/benvenuto" });
      break;
    case "microfono":
      // come dal menu della barra: anche il guscio lo sa (spunta del menu)
      microfono(!!c.acceso); guscio({ t: "mic", acceso: !!c.acceso });
      if (!c.acceso) orecchie.svuota();
      break;
    case "prova-voce": void voce.dici(c.testo?.slice(0, 200) || frasiDi(config.personalita).provaVoce); break;
    case "scarica":
      try {
        await scarica(c.id as IdModello);
        if (!orecchie.pronte && !orecchie.mancanti().length) await avviaOrecchie();
        const serveA = c.id === "qwen-voci" || c.id === "qwen-create" ? "qwen" : c.id;
        // il passo del download finisce quando la voce nuova è pronta: la prova dopo parla già con lei
        if (config.voce === serveA) await voce.cambia(config, p.modelli);
      } catch (e) { console.error("download:", e); }
      rispondi(infoImpostazioni());
      break;
    case "connettore-aggiungi": {
      const nuovo = daCatalogo(String(c.id), typeof c.url === "string" ? c.url : undefined);
      if (!nuovo) { rispondi({ t: "avviso", testo: "Serve un indirizzo valido, che inizi con http:// o https://" }); break; }
      if (config.connettori.some((x) => x.nome === nuovo.nome)) break;
      cambiaConnettori([...config.connettori, nuovo]);
      break;
    }
    case "connettore-nuovo": {
      const n = nuovoConnettore({ nome: c.nome, dove: c.dove, chiave: c.chiave, variabile: c.variabile });
      if (typeof n === "string") { rispondi({ t: "avviso", testo: n }); break; }
      if (config.connettori.some((x) => x.nome === n.connettore.nome)) { rispondi({ t: "avviso", testo: `C'è già un connettore che si chiama ${n.connettore.nome}` }); break; }
      try { for (const [k, v] of Object.entries(n.chiavi)) salvaChiave(k, v); } catch (e) { rispondi({ t: "avviso", testo: e instanceof Error ? e.message : String(e) }); break; }
      saltatiDetti.clear();
      cambiaConnettori([...config.connettori, n.connettore]);
      break;
    }
    case "telefono-token":
      try { salvaChiave("TELEGRAM_BOT_TOKEN", String(c.valore ?? "")); } catch (e) { rispondi({ t: "avviso", testo: e instanceof Error ? e.message : String(e) }); break; }
      await telegram.avvia();
      rispondi(infoImpostazioni());
      break;
    case "telefono-scollega":
      config = { ...config, telegram: { ...config.telegram, chat: 0, chi: "" } };
      scriviConfig(config);
      rispondi(infoImpostazioni());
      break;
    case "telefono-vocale":
      config = { ...config, telegram: { ...config.telegram, vocale: !!c.attivo } };
      scriviConfig(config);
      rispondi(infoImpostazioni());
      break;
    case "telefono-annunci":
      config = { ...config, telegram: { ...config.telegram, annunci: !!c.attivo } };
      scriviConfig(config);
      rispondi(infoImpostazioni());
      break;
    case "connettore-attivo":
      cambiaConnettori(config.connettori.map((x) => (x.nome === c.nome ? { ...x, attivo: !!c.attivo } : x)));
      break;
    case "connettore-togli":
      cambiaConnettori(config.connettori.filter((x) => x.nome !== c.nome));
      break;
    case "chiave": {
      // solo chiavi che un connettore usa: la pagina non scrive altro nel .env
      const nome = String(c.nome);
      if (!config.connettori.some((x) => chiaviDi(x).includes(nome))) break;
      try { salvaChiave(nome, String(c.valore ?? "")); } catch (e) { rispondi({ t: "avviso", testo: e instanceof Error ? e.message : String(e) }); break; }
      saltatiDetti.clear();
      cambiaConnettori(config.connettori);
      break;
    }
    case "salva": {
      const prima = config;
      config = applica(c.modifiche ?? {});
      scriviConfig(config);
      if (prima.voce !== config.voce || prima.velocita !== config.velocita || prima.kokoro.voce !== config.kokoro.voce || prima.supertonic.voce !== config.supertonic.voce || prima.qwen.voce !== config.qwen.voce || prima.sistema.voce !== config.sistema.voce || prima.elevenlabs.voce !== config.elevenlabs.voce) {
        // sul posto: quello che si dice mentre il motore nuovo si carica aspetta lui, non la voce vecchia
        void voce.cambia(config, p.modelli).then((avviso) => {
          if (avviso) invia({ t: "avviso", testo: avviso });
          void voce.prepara(daPreparare()).catch(() => {});
        });
      }
      // personalità nuova: le frasi di cortesia si preparano subito, lo stile va col prossimo comando
      if (prima.personalita !== config.personalita) void voce.prepara(daPreparare()).catch(() => {});
      if (prima.whisper !== config.whisper || prima.pausa !== config.pausa) {
        orecchie.ferma();
        orecchie = new Orecchie(config.whisper, config.lingua, config.pausa);
        await avviaOrecchie();
      }
      if (prima.nome !== config.nome) cambiaNome(prima.nome);
      if (prima.schermo !== config.schermo) guscio({ t: "schermo", id: config.schermo });
      if (prima.cervello !== config.cervello || prima.modello !== config.modello || prima.nome !== config.nome || (prima.modo !== config.modo && config.cervello === "opencode")) direttore.cambiaCervello().then(() => invia(infoImpostazioni()), (e) => invia({ t: "avviso", testo: String(e) }));
      // la modalità dei permessi cambia subito, anche a metà lavoro: capo, operai e squadre
      else if (prima.modo !== config.modo && config.modo) {
        const ok = await direttore.cambiaModo(config.modo);
        await Promise.all([operai.impostaModo(config.modo), squadre.impostaModo(config.modo)]);
        if (!ok) invia({ t: "avviso", testo: `${config.cervello}: non riesco a cambiare i permessi adesso, valgono dalla prossima sessione` });
      }
      if (prima.meteo !== config.meteo || prima.cervello !== config.cervello) void sistema.aggiorna();
      if (JSON.stringify(prima.hud) !== JSON.stringify(config.hud)) invia({ t: "aspetto", ...infoAspetto(config, p.cartella) });
      rispondi({ ...infoImpostazioni(), vociSistema: await vociSistema(config) });
      break;
    }
  }
}

/** Connettori cambiati: config salvata, e il capo riparte con i server nuovi (operai e squadre li prendono al prossimo compito). */
function cambiaConnettori(lista: Config["connettori"]) {
  config = { ...config, connettori: lista };
  scriviConfig(config);
  invia(infoImpostazioni());
  direttore.cambiaCervello().catch((e) => invia({ t: "avviso", testo: String(e) }));
}

function provaCervelli() {
  provando ??= (async () => {
    const esiti = await Promise.all(CERVELLI.map(async (c) => {
      const r = await provaCervello(c, p.cartella);
      console.log(`benvenuto: ${c} ${r.stato}${r.dettaglio ? ` (${r.dettaglio})` : ""}`);
      invia({ t: "cervello-provato", ...r });
      return r;
    }));
    provati = esiti;
  })().finally(() => { provando = null; });
  return provando;
}

/** Il nome è cambiato: HUD, istruzioni della cartella di lavoro, squadre (il capo riparte dopo). */
function cambiaNome(vecchio: string) {
  rinominaIstruzioni(p.cartella, vecchio, config.nome);
  invia({ t: "nome", nome: config.nome });
  squadre.rinomina();
  console.log(`nome: ${vecchio} -> ${config.nome}`);
}

// ---------------- uscita ----------------

async function esci() {
  if (chiudendo) return;
  chiudendo = true;
  sistema.ferma();
  voce.chiudi();
  server.stop(true);
  telegram.ferma();
  await Promise.race([Promise.all([direttore.chiudi(), operai.fermaTutti(), squadre.fermaTutti(), browser.chiudi()]), Bun.sleep(2000)]);
  process.exit(0);
}
for (const segnale of ["SIGINT", "SIGTERM"] as const) process.on(segnale, () => void esci());

// il telefono parte per ultimo: le sue notifiche usano infoImpostazioni, che vuole tutto il resto pronto
void telegram.avvia();
