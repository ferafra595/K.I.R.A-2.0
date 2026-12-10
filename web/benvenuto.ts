// Configurazione guidata al primo avvio: cervello, voce (si ascoltano i campioni e si sceglie),
// profilo (l'ascolto, con la voce scelta), conferma del download, prova del microfono, nome.
// Non scarica niente da sola: parte tutto dal clic su "Scarica" nel passo del download.
import { estendi } from "./seguito.ts";
import { logo } from "./loghi.ts";
import { aggancia, ingressi, rinasci } from "./scena/sfere2d.ts";
import type { InfoMacchina, InfoModello, InfoProfilo, InfoVoceBenvenuto, Messaggio, StatoCervello } from "./tipi.ts";

type Dati = Extract<Messaggio, { t: "benvenuto" }>;
type Passo = "inizio" | "cervello" | "voce" | "profilo" | "download" | "microfono" | "nome";
const ORDINE: Passo[] = ["inizio", "cervello", "voce", "profilo", "download", "microfono", "nome"];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", html = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const testo = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const mb = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(".", ",")} GB` : `${Math.round(n)} MB`);

let ws: WebSocket | null = null;
let dati: Dati | null = null;
let modelli: InfoModello[] = [];
const cervelli = new Map<string, StatoCervello>();
let cervelloScelto = "";
/** Modello dell'agente scelto: "" vuol dire quello predefinito dell'agente. */
let modelloAgente = "";
let profiloScelto: InfoProfilo["id"] | "personalizzato" = "equilibrato";
let passo: Passo = "inizio";
let nome = "Jarvis";
let nomeChiesto = false;
let micAcceso = false;
/** La voce scelta nel passo "voce": motore e voce precisa (con il modello che le serve). */
let voceScelta: { motore: InfoVoceBenvenuto["id"]; id: string; nome: string; modello?: string } = { motore: "kokoro", id: "im_nicola", nome: "Nicola", modello: "kokoro" };

function invia(m: object) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }

document.querySelectorAll<HTMLCanvasElement>("canvas.sfera").forEach(aggancia);
rinasci();

// ---------------- passi ----------------

function vai(p: Passo) {
  passo = p;
  document.querySelectorAll<HTMLElement>(".passo").forEach((s) => s.classList.toggle("attivo", s.dataset.passo === p));
  $("passi").hidden = p === "inizio";
  const i = ORDINE.indexOf(p);
  document.querySelectorAll<HTMLElement>("#passi span").forEach((s) => {
    const j = ORDINE.indexOf(s.dataset.p as Passo);
    s.className = j < i ? "fatto" : j === i ? "qui" : "";
  });
  if (p === "inizio") rinasci();
  if (p !== "voce") ferma();
  if (p === "nome") {
    setTimeout(() => $<HTMLInputElement>("nome").focus(), 400);
    // la prima volta Jarvis chiede il nome anche a voce, se può sentire
    if (!nomeChiesto && micAcceso) { nomeChiesto = true; invia({ t: "benvenuto-nome" }); }
  }
}
// sviluppo: /benvenuto#microfono apre direttamente quel passo
window.addEventListener("load", () => { const h = location.hash.slice(1) as Passo; if (ORDINE.includes(h) && h !== "inizio") vai(h); });
document.querySelectorAll<HTMLElement>("[data-vai]").forEach((b) => { b.onclick = () => vai(b.dataset.vai as Passo); });

// ---------------- 2. cervello ----------------

const NOMI: Record<string, string> = { claude: "Claude", codex: "Codex", grok: "Grok", opencode: "OpenCode" };
const ETICHETTE: Record<StatoCervello["stato"], string> = { controllo: "controllo", pronto: "pronto", login: "serve il login", manca: "non installato", errore: "non risponde" };

/** La scheda di un agente che non è pronto e che l'utente ha aperto per vedere come si fa. */
let agenteAperto = "";

function mostraAgenti() {
  if (!dati) return;
  const box = $("agenti");
  box.replaceChildren(...["claude", "codex", "opencode", "grok"].map((id) => {
    const s = cervelli.get(id) ?? { id, stato: "controllo" as const };
    const daFare = s.stato === "manca" || s.stato === "login" || s.stato === "errore";
    const aperto = daFare && id === agenteAperto;
    const a = el("div", `agente ${s.stato === "pronto" ? "" : "no"} ${id === cervelloScelto ? "scelto" : ""} ${aperto ? "aperto" : ""}`);
    a.tabIndex = 0;
    a.setAttribute("role", "button");
    const aiuto = dati!.aiuto[id];
    a.innerHTML = `<div class="icona">${logo(id)}</div>
      <div><div class="nome">${NOMI[id]}</div><div class="det">${testo(aiuto?.nota ?? "")}</div></div>
      <span class="stato ${s.stato}">${ETICHETTE[s.stato]}</span>`;
    // i passi solo per chi non è pronto, e solo se l'utente li chiede
    if (daFare) {
      const come = conTesto("button", "come", aperto ? "nascondi i passi" : s.stato === "errore" ? "cosa non va e come si sistema" : s.stato === "login" ? "come si fa il login" : "come si installa");
      come.onclick = (e) => { e.stopPropagation(); agenteAperto = aperto ? "" : id; mostraAgenti(); };
      a.append(come);
    }
    if (aperto && aiuto) a.append(passiAgente(id, s, aiuto));
    const scegli = () => {
      if (s.stato !== "pronto" || id === cervelloScelto) return;
      cervelloScelto = id;
      modelloAgente = id === dati?.config.cervello ? dati.config.modello : "";
      mostraAgenti();
    };
    a.onclick = scegli;
    a.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); scegli(); } };
    return a;
  }));
  $<HTMLButtonElement>("avanti-cervello").disabled = cervelli.get(cervelloScelto)?.stato !== "pronto";
  mostraModelliAgente();
}

/** I passi per un agente che manca o non ha il login: i comandi da copiare, poi "ricontrolla". */
type Aiuto = { nota: string; serve: string; installa: string; login: string; dove: string; guida: string; serveNode?: boolean };
/** Un elemento con solo testo (mai html: i comandi e gli errori arrivano da fuori). */
const conTesto = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, t: string) => { const e = el(tag, cls); e.textContent = t; return e; };

function passiAgente(id: string, s: StatoCervello, aiuto: Aiuto): HTMLElement {
  const box = el("div", "passi");
  box.onclick = (e) => e.stopPropagation();
  const riga = (n: number, titolo: string, cmd?: string, nota?: string) => {
    const li = el("li");
    li.append(conTesto("span", "n", String(n)));
    const corpo = el("div", "testo-passo");
    corpo.append(conTesto("div", "", titolo));
    if (cmd) {
      const c = el("div", "comando");
      const b = conTesto("b", "", cmd);
      const copia = conTesto("button", "copia", "copia");
      copia.onclick = () => { void navigator.clipboard?.writeText(cmd).then(() => { copia.textContent = "copiato"; setTimeout(() => { copia.textContent = "copia"; }, 1600); }); };
      c.append(b, copia);
      corpo.append(c);
    }
    if (nota) corpo.append(conTesto("div", "nota-passo", nota));
    li.append(corpo);
    return li;
  };
  const ol = el("ol");
  let n = 1;
  if (s.stato === "errore") box.append(conTesto("p", "errore-agente", `L'agente non ha risposto: ${s.dettaglio ?? "nessun dettaglio"}. Di solito basta aggiornarlo con il comando qui sotto, o rifare il login.`));
  box.prepend(conTesto("p", "serve", aiuto.serve));
  if (aiuto.serveNode) ol.append(riga(n++, "Installa Node.js, la versione LTS, da nodejs.org (o con il tuo gestore di pacchetti): Jarvis parla con l'agente attraverso un piccolo adattatore che gira con Node.", undefined));
  if (s.stato !== "login") ol.append(riga(n++, `Installalo: apri ${aiuto.dove === "in PowerShell" ? "PowerShell" : "il Terminale"}, incolla il comando e premi Invio.`, aiuto.installa, "Quando ha finito, chiudi e riapri la finestra perché il comando nuovo si trovi."));
  ol.append(riga(n++, `Fai il login ${aiuto.dove}: si apre il browser, entra con il tuo account.`, aiuto.login, id === "claude" ? "Quando vedi il prompt di Claude, scrivi /exit." : undefined));
  ol.append(riga(n, "Torna qui e premi «ricontrolla».", undefined));
  box.append(ol);
  const guida = conTesto("button", "link", "la guida passo passo, su GitHub");
  guida.onclick = () => invia({ t: "apri-guida", sezione: aiuto.guida });
  box.append(guida);
  return box;
}

/** I modelli che l'agente scelto offre: il predefinito in cima, quelli di OpenCode divisi per fornitore. */
function mostraModelliAgente() {
  const s = cervelli.get(cervelloScelto);
  const m = s?.stato === "pronto" ? s.modelli : undefined;
  $("scelta-modello").hidden = !m;
  if (!m) return;
  $("nome-modello").textContent = NOMI[cervelloScelto] ?? cervelloScelto;
  const nomeDi = (id: string) => m.opzioni.find((o) => o.id === id)?.nome.replace(/^[^/]+\//, "") ?? id;
  const sel = $<HTMLSelectElement>("modello-agente");
  const pred = new Option(`predefinito${m.corrente ? ` (${nomeDi(m.corrente)})` : ""}`, "");
  const gruppi = new Map<string, HTMLOptionElement[]>();
  for (const o of m.opzioni) {
    if (o.id === "default") continue; // c'è già "predefinito"
    const fornitore = o.id.includes("/") ? o.id.split("/")[0]! : "";
    gruppi.set(fornitore, [...(gruppi.get(fornitore) ?? []), new Option(nomeDi(o.id), o.id)]);
  }
  const parti: (HTMLOptionElement | HTMLOptGroupElement)[] = [pred];
  for (const [fornitore, opzioni] of gruppi) {
    if (!fornitore || gruppi.size === 1) { parti.push(...opzioni); continue; }
    const g = document.createElement("optgroup");
    g.label = fornitore;
    g.append(...opzioni);
    parti.push(g);
  }
  sel.replaceChildren(...parti);
  if (!m.opzioni.some((o) => o.id === modelloAgente)) modelloAgente = "";
  sel.value = modelloAgente;
  let nota = m.opzioni.length > 1 ? `${m.opzioni.length} disponibili col tuo account` : "";
  // OpenCode in locale passa da Ollama: se non ci sono modelli di Ollama, si dice perché
  if (cervelloScelto === "opencode" && !m.opzioni.some((o) => o.id.startsWith("ollama/"))) {
    const mac = dati?.macchina as InfoMacchina | undefined;
    nota += `${nota ? ". " : ""}${mac?.ollama ? "Ollama è installato ma non gira o non ha modelli (ollama pull, poi ricontrolla)" : "Per i modelli in locale serve Ollama (ollama.com), poi ricontrolla"}`;
  }
  $("nota-modello").textContent = nota;
}
$<HTMLSelectElement>("modello-agente").onchange = (e) => { modelloAgente = (e.target as HTMLSelectElement).value; };

/** Sceglie da solo il cervello: quello della config se risponde, altrimenti il primo pronto. */
function scegliCervello() {
  if (cervelli.get(cervelloScelto)?.stato === "pronto") return;
  const ordine = [dati?.config.cervello ?? "claude", "claude", "codex", "opencode", "grok"];
  cervelloScelto = ordine.find((c) => cervelli.get(c)?.stato === "pronto") ?? cervelloScelto;
}

$("ricontrolla").onclick = () => {
  for (const id of cervelli.keys()) cervelli.set(id, { id, stato: "controllo" });
  mostraAgenti();
  invia({ t: "benvenuto-prova" });
};
$("guida-agenti").onclick = () => invia({ t: "apri-guida", sezione: "collegare-un-agente" });
$("avanti-cervello").onclick = () => {
  invia({ t: "salva", modifiche: { cervello: cervelloScelto, modello: modelloAgente } });
  vai("voce");
};

// ---------------- 3. voce ----------------

const lettore = new Audio();
let suonaOra: HTMLElement | null = null;
// il campione passa da un analizzatore: la sfera in alto si muove con la voce che suona
let analisi: { a: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null = null;
let rafVoce = 0;
function ferma() {
  lettore.pause();
  suonaOra?.classList.remove("suona-ora");
  const icona = suonaOra?.querySelector(".suona");
  if (icona) icona.textContent = "▶";
  suonaOra = null;
  cancelAnimationFrame(rafVoce);
  ingressi.voce = 0; ingressi.parla = false;
}
lettore.onended = ferma;

function livello() {
  if (!analisi || !suonaOra) return;
  analisi.a.getFloatTimeDomainData(analisi.buf);
  let somma = 0;
  for (const x of analisi.buf) somma += x * x;
  ingressi.voce = Math.min(1, Math.sqrt(somma / analisi.buf.length) * 5);
  rafVoce = requestAnimationFrame(livello);
}

function suona(file: string, carta: HTMLElement) {
  const stessa = suonaOra === carta;
  ferma();
  if (stessa) return; // secondo clic sulla voce che suona: si ferma
  if (!analisi) {
    const ctx = new AudioContext();
    const a = ctx.createAnalyser();
    a.fftSize = 1024;
    ctx.createMediaElementSource(lettore).connect(a);
    a.connect(ctx.destination);
    analisi = { a, buf: new Float32Array(a.fftSize) };
  }
  void (analisi.a.context as AudioContext).resume();
  lettore.src = `/campioni/${file}`;
  void lettore.play().catch(() => {});
  suonaOra = carta;
  carta.classList.add("suona-ora");
  carta.querySelector(".suona")!.textContent = "■";
  ingressi.parla = true;
  livello();
}

function mostraVoci() {
  if (!dati) return;
  $("voci").replaceChildren(...dati.voci.flatMap((mo) => mo.voci.map((v) => {
    const scelta = voceScelta.motore === mo.id && voceScelta.id === v.id;
    const sotto = !mo.disponibile ? (mo.motivo ?? "non disponibile") : `${mo.nome}${mo.mb ? ` · ${mb(v.modello ? (modelli.find((x) => x.id === v.modello)?.mb ?? mo.mb) : mo.mb)}` : ""}`;
    const c = el("button", `voce ${scelta ? "scelta" : ""}`, `<span class="suona">▶</span><span><span class="nome">${testo(v.nome)}</span><span class="motore">${testo(sotto)}</span></span>`) as HTMLButtonElement;
    c.disabled = !mo.disponibile;
    c.onclick = () => {
      voceScelta = { motore: mo.id, id: v.id, nome: v.nome, modello: v.modello };
      document.querySelectorAll("#voci .voce.scelta").forEach((x) => x.classList.remove("scelta"));
      c.classList.add("scelta");
      if (v.campione) suona(v.campione, c); else ferma();
      notaVoce();
    };
    return c;
  })));
  notaVoce();
}

function notaVoce() {
  const mo = dati?.voci.find((x) => x.id === voceScelta.motore);
  $("nota-voce").innerHTML = mo ? `scelta: <b>${testo(voceScelta.nome)}</b> · ${testo(mo.nome)}` : "";
}

$("avanti-voce").onclick = () => {
  ferma();
  const v = voceScelta;
  const modifiche: Record<string, string> = v.motore === "kokoro" ? { voceKokoro: v.id }
    : v.motore === "supertonic" ? { voceSupertonic: v.id }
    : v.motore === "qwen" ? { voceQwen: v.id }
    : {};
  invia({ t: "salva", modifiche });
  mostraMacchina();
  mostraProfili();
  vai("profilo");
};

// ---------------- 4. profilo ----------------

function mostraMacchina() {
  const m = dati?.macchina as InfoMacchina | undefined;
  if (!m) return;
  const parti = [`${m.sistema} <b>${testo(m.processore)}</b>`, `memoria <b>${m.memoriaGb} GB</b>`];
  if (m.liberoGb !== undefined) parti.push(`spazio libero <b>${m.liberoGb} GB</b>`);
  parti.push(`cervello <b>${NOMI[cervelloScelto] ?? cervelloScelto}</b>`);
  parti.push(`voce <b>${testo(voceScelta.nome)}</b> <button class="link" data-vai="voce">cambia</button>`);
  $("macchina").innerHTML = parti.map((p) => `<span>${p}</span>`).join("");
  $("macchina").querySelector<HTMLElement>("[data-vai]")!.onclick = () => vai("voce");
}

const pallini = (n: number) => `<span class="pallini">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`;

/** La voce di un profilo: quella scelta; nel Leggero, se è Qwen, l'alternativa leggera Supertonic. */
function voceDel(p: InfoProfilo) {
  if (p.id === "leggero" && voceScelta.motore === "qwen") return { motore: "supertonic" as const, nome: "Supertonic, più leggera", modello: "supertonic" };
  const mo = dati?.voci.find((x) => x.id === voceScelta.motore);
  return { motore: voceScelta.motore, nome: voceScelta.motore === "sistema" ? "Voce del sistema" : `${voceScelta.nome} · ${mo?.nome ?? ""}`, modello: voceScelta.modello };
}
const mbModello = (id: string) => modelli.find((m) => m.id === id)?.mb ?? 0;
const daScaricare = (ids: string[]) => modelli.filter((m) => ids.includes(m.id) && !m.installato);

/** L'id del modello di un ascolto: le taglie di Whisper o Cohere Transcribe. */
const idAscolto = (a: string) => (a.startsWith("cohere") ? a : `whisper-${a}`);

/** Il profilo con la voce scelta al posto della sua: pezzi e peso da scaricare. */
function conVoce(p: InfoProfilo) {
  const v = voceDel(p);
  const pezzi = p.pezzi.filter((x) => !x.nome.startsWith("Voce")).map((x) => ({ ...x }));
  pezzi.push({ nome: `Voce ${v.nome}`, mb: v.modello ? mbModello(v.modello) : 0 });
  const mancano = daScaricare(["vad", idAscolto(p.whisper), ...(v.modello ? [v.modello] : [])]);
  return { ...p, voce: v.motore, pezzi, mb: mancano.reduce((s, m) => s + m.mb, 0) };
}

function mostraProfili() {
  if (!dati) return;
  const box = $("profili");
  box.replaceChildren(...dati.profili.map(conVoce).map((p) => {
    const c = el("button", `profilo ${p.id === profiloScelto ? "scelto" : ""} ${p.disponibile ? "" : "spento"}`);
    const badge = !p.disponibile ? `<span class="badge grigio">${testo(p.motivo ?? "non disponibile")}</span>`
      : p.id === dati!.consigliato ? '<span class="badge">consigliato</span>' : "";
    const modo = p.id === "migliore" ? "densa" : p.id === "leggero" ? "rada" : "pulita";
    c.innerHTML = `${badge}<div class="anteprima"><canvas class="sfera" data-modo="${modo}" data-colore="${p.colore}" style="width:78px;height:78px"></canvas></div>
      <div class="testa"><div class="nome">${testo(p.nome)}</div><div class="frase">${testo(p.frase)}</div></div>
      <div class="misure">
        <div class="misura">capisce${pallini(p.misure.capisce)}</div>
        <div class="misura">voce${pallini(p.misure.voce)}</div>
        <div class="misura">veloce${pallini(p.misure.veloce)}</div>
      </div>
      <div class="pezzi">${p.pezzi.map((x) => `<div><span>${testo(x.nome)}</span><span>${x.mb < 0 ? "a parte" : x.mb ? mb(x.mb) : "0 MB"}</span></div>`).join("")}</div>
      <div class="peso"><span>da scaricare</span><b>${p.mb ? mb(p.mb) : "niente"}</b></div>`;
    c.onclick = () => {
      if (!p.disponibile) return;
      profiloScelto = p.id;
      $<HTMLSelectElement>("p-whisper").value = p.whisper;
      mostraProfili();
    };
    return c;
  }));
  box.querySelectorAll<HTMLCanvasElement>("canvas.sfera").forEach(aggancia);
  aggiornaBottoneScarica();
}

/** Ascolto (dal profilo o da "personalizza"), voce scelta e cosa manca da scaricare. */
function scelta() {
  const whisper = $<HTMLSelectElement>("p-whisper").value;
  const profilo = dati?.profili.find((p) => p.id === profiloScelto);
  // "personalizza" tiene la voce scelta così com'è
  const v = profilo ? voceDel(profilo) : { motore: voceScelta.motore, modello: voceScelta.modello };
  // il controllo del browser è facoltativo: va nella lista solo se la casella è spuntata
  const browser = $<HTMLInputElement>("p-browser").checked ? ["browser"] : [];
  const mancano = daScaricare(["vad", idAscolto(whisper), ...(v.modello ? [v.modello] : []), ...browser]);
  return { whisper, voce: v.motore, cervello: profilo?.cervello, mancano, mb: mancano.reduce((s, m) => s + m.mb, 0) };
}

function aggiornaBottoneScarica() {
  // già installato: la casella resta spuntata e ferma
  const b = modelli.find((m) => m.id === "browser"), casella = $<HTMLInputElement>("p-browser");
  if (b?.installato) { casella.checked = true; casella.disabled = true; $("peso-browser").textContent = "installato"; }
  else if (b) $("peso-browser").textContent = `facoltativo · ${mb(b.mb)}`;
  const s = scelta();
  $("avanti-profilo").innerHTML = s.mancano.length ? `Continua · ${mb(s.mb)} da scaricare <span class="freccia">→</span>` : 'Continua <span class="freccia">→</span>';
}

$<HTMLInputElement>("p-browser").onchange = () => aggiornaBottoneScarica();

$("apri-personalizza").onclick = () => {
  const apri = $("personalizzato").hidden;
  $("personalizzato").hidden = !apri;
  $("apri-personalizza").innerHTML = `<span class="tasto">${apri ? "−" : "+"}</span> Personalizza`;
};
$<HTMLSelectElement>("p-whisper").onchange = (e) => {
  const w = (e.target as HTMLSelectElement).value;
  profiloScelto = dati?.profili.find((p) => p.disponibile && !p.cervello && p.whisper === w && p.id !== "leggero")?.id ?? "personalizzato";
  mostraProfili();
};

$("avanti-profilo").onclick = () => {
  const s = scelta();
  // "Tutto in locale" porta su OpenCode: se cambia agente, il modello diventa uno di Ollama (se c'è)
  const locale = s.cervello && s.cervello !== cervelloScelto
    ? { cervello: s.cervello, modello: cervelli.get(s.cervello)?.modelli?.opzioni.find((o) => o.id.startsWith("ollama/"))?.id ?? "" }
    : {};
  invia({ t: "salva", modifiche: { whisper: s.whisper, voce: s.voce, ...locale } });
  if (!s.mancano.length) { vai("microfono"); return; }
  preparaDownload(s.mancano);
  vai("download");
};

// ---------------- 5. download ----------------

let attesa: { id: string; fatto: (ok: boolean, errore?: string) => void } | null = null;
const avanzamento = new Map<string, number>();

function barra(n = 40) { const b = el("span", "barra"); for (let i = 0; i < n; i++) b.append(el("i")); return b; }

/** Le righe dei file, con il peso di ognuno. */
function righeDownload(lista: InfoModello[]) {
  const righe = new Map<string, { num: HTMLElement; barra: HTMLElement }>();
  $("file").replaceChildren(...lista.map((m) => {
    const r = el("div", "riga");
    const [n, sotto] = m.nome.includes("(") ? [m.nome.split(" (")[0]!, m.nome.split(" (")[1]!.replace(")", "")] : [m.nome.split(" ")[0] === "Whisper" ? "Ascolto" : m.nome, m.nome.split(" ")[0] === "Whisper" ? m.nome : ""];
    const nome = el("span", "nome", `${testo(n)}${sotto ? ` <small>${testo(sotto)}</small>` : ""}`);
    const num = el("span", "num", mb(m.mb));
    const b = barra();
    r.append(nome, num, b);
    righe.set(m.id, { num, barra: b });
    return r;
  }));
  return righe;
}

/** Il riepilogo prima di scaricare: cosa, quanto pesa, e il bottone che fa partire tutto. */
function preparaDownload(lista: InfoModello[]) {
  avanzamento.clear();
  ingressi.livello = 0;
  righeDownload(lista);
  const totale = lista.reduce((s, m) => s + m.mb, 0);
  $("titolo-download").textContent = "Da scaricare";
  $("errore-download").hidden = true;
  $("perc").textContent = "0";
  $("totale").textContent = mb(totale);
  $("resta").textContent = "";
  $("indietro-download").hidden = false;
  const b = $<HTMLButtonElement>("avanti-download");
  b.disabled = false;
  b.innerHTML = `Scarica ${mb(totale)} <span class="freccia">↓</span>`;
  b.onclick = () => void scaricaTutto(lista);
}

async function scaricaTutto(lista: InfoModello[]) {
  const totale = lista.reduce((s, m) => s + m.mb, 0);
  $("errore-download").hidden = true;
  $("titolo-download").textContent = "Sto scaricando";
  $("indietro-download").hidden = true;
  $<HTMLButtonElement>("avanti-download").disabled = true;
  const righe = righeDownload(lista);
  for (const r of righe.values()) r.num.textContent = "in coda";
  let inizio = performance.now(), fatti = 0;
  const aggiornaTotale = () => {
    const ora = lista.reduce((s, m) => s + m.mb * (avanzamento.get(m.id) ?? 0), 0);
    const p = totale ? ora / totale : 1;
    ingressi.livello = p;
    $("perc").textContent = String(Math.floor(p * 100));
    $("totale").textContent = `${mb(ora)} / ${mb(totale)}`;
    const secondi = (performance.now() - inizio) / 1000, velocita = (ora - fatti) / Math.max(0.5, secondi);
    $("resta").textContent = p >= 1 ? "fatto" : velocita > 0.2 ? `circa ${Math.max(1, Math.round((totale - ora) / velocita))} secondi` : "";
  };
  progressoModello = (id, prog) => {
    avanzamento.set(id, prog);
    const r = righe.get(id);
    if (r) {
      const m = lista.find((x) => x.id === id)!;
      r.num.textContent = prog >= 1 ? "fatto" : `${mb(m.mb * prog)} / ${mb(m.mb)}`;
      r.num.className = `num ${prog >= 1 ? "ok" : ""}`;
      r.barra.classList.toggle("fatta", prog >= 1);
      [...r.barra.children].forEach((t, i, a) => t.classList.toggle("on", i < Math.round(a.length * prog)));
    }
    aggiornaTotale();
  };
  for (const m of lista) {
    inizio = performance.now(); fatti = lista.reduce((s, x) => s + x.mb * (avanzamento.get(x.id) ?? 0), 0);
    const ok = await new Promise<{ ok: boolean; errore?: string }>((fatto) => {
      attesa = { id: m.id, fatto: (ok, errore) => fatto({ ok, errore }) };
      invia({ t: "scarica", id: m.id });
    });
    attesa = null;
    if (!ok.ok) {
      const r = righe.get(m.id);
      if (r) { r.num.textContent = "errore"; r.num.className = "num ko"; }
      $("errore-download").textContent = `Non sono riuscito a scaricare ${m.nome}. Controlla la connessione e riprova.`;
      $("errore-download").hidden = false;
      const b = $<HTMLButtonElement>("avanti-download");
      b.disabled = false;
      b.innerHTML = 'Riprova <span class="freccia">↻</span>';
      b.onclick = () => { b.onclick = continua; void scaricaTutto(lista.filter((x) => (avanzamento.get(x.id) ?? 0) < 1)); };
      return;
    }
    modelli = modelli.map((x) => (x.id === m.id ? { ...x, installato: true } : x));
  }
  ingressi.livello = 1;
  $("titolo-download").textContent = "Fatto";
  const b = $<HTMLButtonElement>("avanti-download");
  b.innerHTML = 'Continua <span class="freccia">→</span>';
  b.onclick = continua;
  b.disabled = false;
  setTimeout(() => { if (passo === "download") vai("microfono"); }, 1400);
}
let progressoModello: (id: string, progresso: number) => void = () => {};
const continua = () => vai("microfono");

// ---------------- 6. microfono ----------------

let rumore = 0;
function mostraMic(m: Extract<Messaggio, { t: "mic" }>) {
  micAcceso = m.acceso;
  const c = $("c-mic");
  c.className = m.acceso ? "v" : m.errore ? "r" : "a";
  c.textContent = m.acceso ? "● microfono" : m.errore ? "● microfono: non si apre" : "● microfono spento";
  $("nota-mic").textContent = m.errore
    ? "Non riesco ad aprire il microfono: controlla il permesso nelle impostazioni di sistema (Privacy, Microfono)."
    : m.acceso ? "Il sistema può chiederti il permesso per il microfono: serve per sentire quando lo chiami."
    : "Il microfono è spento: accendilo dal menu di Jarvis nella barra in alto.";
  $("detto").textContent = m.acceso ? "puoi anche dirlo a voce" : "";
  const e = $("c-eco");
  const eco = m.motore === "voiceprocessing";
  e.className = eco ? "v" : "a";
  e.textContent = eco ? "● niente eco" : "● senza cancellazione dell'eco: meglio le cuffie";
}
function mostraRumore() {
  const n = Math.min(5, Math.round(rumore * 12));
  $("rumore").innerHTML = [1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("");
}
mostraRumore();
$("avanti-microfono").onclick = () => vai("nome");

// ---------------- 7. nome ----------------

const SUGGERITI = ["Jarvis", "Friday", "Edith", "Max", "Ada"];
const valido = (v: string) => /^\p{L}+(?:['-]\p{L}+)*(?: \p{L}+(?:['-]\p{L}+)*)*$/u.test(v) && v.length >= 2 && v.length <= 30;
const maiuscolo = (v: string) => v.split(" ").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");

function mostraNome(n: string) {
  nome = n;
  document.querySelectorAll(".nome-jarvis").forEach((e) => { e.textContent = n; });
  $("marchio").textContent = n;
  document.title = n;
  $("suggeriti").querySelectorAll("button").forEach((b) => b.classList.toggle("su", b.textContent === n));
}
$("suggeriti").replaceChildren(...SUGGERITI.map((s) => {
  const b = el("button", "", s);
  b.onclick = () => { $<HTMLInputElement>("nome").value = s; mostraNome(s); $("errore-nome").hidden = true; };
  return b;
}));
$<HTMLInputElement>("nome").oninput = (e) => {
  const v = (e.target as HTMLInputElement).value.replace(/\s+/g, " ").trim();
  const ok = valido(v);
  $("errore-nome").hidden = ok || !v;
  if (ok) mostraNome(maiuscolo(v));
};
/** Fine della configurazione: salva il nome e chiude; con `impostazioni` apre anche le Impostazioni. */
function fine(impostazioni: boolean) {
  const v = $<HTMLInputElement>("nome").value.replace(/\s+/g, " ").trim();
  if (!valido(v)) { $("errore-nome").hidden = false; return; }
  if (maiuscolo(v) !== dati?.config.nome) invia({ t: "salva", modifiche: { nome: maiuscolo(v) } });
  invia({ t: "benvenuto-fine", impostazioni });
  document.body.style.transition = "opacity .8s";
  document.body.style.opacity = "0";
}
$("fine").onclick = () => fine(false);
$("fine-impostazioni").onclick = () => fine(true);

// ---------------- voce di Jarvis ----------------
// Come nell'HUD: ogni frase arriva prima del suo audio e parte dopo `ritardo`; mentre suona,
// la sfera prende il livello della voce dall'analisi e le parole si accendono una alla volta.

type Frase = Extract<Messaggio, { t: "frase" }>;
let codaFrasi: { m: Frase; inizio: number }[] = [];
let fraseOra: { m: Frase; inizio: number; parole: HTMLSpanElement[]; accese: number } | null = null;
let rafFrasi = 0;

/** Dove si leggono le parole: la risposta nella prova del microfono, la frase sotto la sfera nel nome. */
const boxParole = () => (passo === "microfono" ? $("risposta") : passo === "nome" ? $("detto") : null);

function nuovaFrase(m: Frase) {
  codaFrasi.push({ m, inizio: performance.now() + m.ritardo });
  if (!rafFrasi) rafFrasi = requestAnimationFrame(tickFrasi);
}

function tickFrasi(ora: number) {
  rafFrasi = 0;
  while (codaFrasi.length && codaFrasi[0]!.inizio <= ora) {
    const { m, inizio } = codaFrasi.shift()!;
    if (m.segue) { if (fraseOra) estendi(fraseOra.m, fraseOra.inizio, m, inizio); continue; }
    const parole = m.parole.map((p) => Object.assign(document.createElement("span"), { textContent: `${p.w} ` }));
    const box = boxParole();
    if (box) { box.classList.add("karaoke"); box.replaceChildren(...parole); }
    fraseOra = { m, inizio, parole, accese: 0 };
  }
  if (fraseOra) {
    const t = ora - fraseOra.inizio;
    const { analisi, parole, durata } = fraseOra.m;
    const i = Math.floor((t / 1000) * analisi.fps);
    ingressi.voce = i >= 0 && i < analisi.v.length ? analisi.v[i]! : 0;
    ingressi.parla = true;
    while (fraseOra.accese < parole.length && parole[fraseOra.accese]!.t <= t) {
      const span = fraseOra.parole[fraseOra.accese++]!;
      span.classList.add("detta");
      // frase lunga: il riquadro scorre e tiene in vista la riga che si sta dicendo
      const box = span.parentElement;
      if (box && span.offsetTop + span.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = span.offsetTop - box.clientHeight + span.offsetHeight;
    }
    if (t > durata + 200) { fraseOra = null; ingressi.voce = 0; ingressi.parla = false; }
  }
  // nel passo del microfono, mentre Jarvis risponde, al posto dell'onda c'è la sfera che parla
  $("scena-mic").classList.toggle("parla", !!fraseOra);
  if (fraseOra || codaFrasi.length) rafFrasi = requestAnimationFrame(tickFrasi);
}

// ---------------- server ----------------

function connetti() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => invia({ t: "benvenuto" });
  ws.onclose = () => setTimeout(connetti, 1000);
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as Messaggio;
    switch (m.t) {
      case "vai":
        location.href = m.dove;
        break;
      case "benvenuto":
        dati = m;
        modelli = m.modelli;
        for (const c of m.cervelli) cervelli.set(c.id, c);
        cervelloScelto = m.config.cervello;
        modelloAgente = m.config.modello;
        scegliCervello();
        profiloScelto = m.consigliato;
        {
          // la voce già in config (se il suo motore va su questo computer), altrimenti Nicola di Kokoro;
          // quella del sistema è solo il ripiego della config nuova, non una scelta
          const mo = m.voci.find((x) => x.id === m.config.voce && x.id !== "sistema" && x.disponibile);
          const v = mo?.voci.find((x) => x.id === m.config.dettaglioVoce);
          if (mo && v) voceScelta = { motore: mo.id, id: v.id, nome: v.nome, modello: v.modello };
        }
        $<HTMLSelectElement>("p-whisper").value = m.profili.find((x) => x.id === profiloScelto)!.whisper;
        $<HTMLInputElement>("nome").value = m.config.nome;
        mostraNome(m.config.nome);
        mostraAgenti();
        mostraVoci();
        mostraProfili();
        mostraMacchina();
        break;
      case "cervello-provato":
        cervelli.set(m.id, m);
        scegliCervello();
        mostraAgenti();
        break;
      case "modello":
        if (m.progresso !== undefined) progressoModello(m.id, m.progresso);
        if (attesa?.id === m.id && (m.stato === "pronto" || m.stato === "errore")) attesa.fatto(m.stato === "pronto", m.errore);
        break;
      case "mic": mostraMic(m); break;
      case "volume":
        ingressi.volume = m.v;
        if (!ingressi.parlaUtente) { rumore += (m.v - rumore) * 0.05; if (passo === "microfono") mostraRumore(); }
        break;
      case "utente": ingressi.parlaUtente = m.parla; break;
      case "stato":
        ingressi.stato = m.stato;
        // un permesso chiesto dall'agente: la domanda si legge qui, l'overlay resta chiuso
        if (passo === "microfono" && m.stato === "permesso" && m.etichetta) { $("risposta").classList.remove("karaoke"); $("risposta").textContent = m.etichetta; }
        break;
      case "sentito":
        if (passo === "microfono") {
          if (m.comando) $("risposta").textContent = "";
          $("sentito").innerHTML = `<span>ho sentito:</span> «${testo(m.testo)}» ${m.comando ? '<span class="ok">✓ nome riconosciuto</span>' : `<span>senza il nome: prova a dire «${testo(nome)}» all'inizio</span>`}`;
        }
        break;
      case "frase":
        nuovaFrase(m);
        break;
      case "nome":
        // nome detto a voce: lo scriviamo nel campo
        $<HTMLInputElement>("nome").value = m.nome;
        mostraNome(m.nome);
        if (dati) dati.config.nome = m.nome;
        break;
    }
  };
}

connetti();
vai("inizio");
