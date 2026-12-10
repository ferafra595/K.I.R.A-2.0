// Pagina delle Impostazioni: legge e salva config.yaml attraverso il server,
// scarica i modelli solo quando l'utente lo chiede.
import { icona } from "./icone.ts";
import { haLogo, logo } from "./loghi.ts";
import type { InfoConnettore, InfoConsumi, InfoModello, InfoTelefono, Messaggio, PresetConnettore } from "./tipi.ts";

type Info = Extract<Messaggio, { t: "impostazioni" }>;
interface ConfigVista {
  nome: string; voce: string; velocita: number; pausa: number; whisper: string; cervello: string; modello: string; aspetto: string; browser: string; schermo: string; personalita: string; personalita_testo: string; operai_max: number; modo: string; meteo: string;
  hud: { densita: string; colori: Record<string, string>; forma_riposo: string; logo: string; pannelli: boolean };
  kokoro: { voce: string }; supertonic: { voce: string }; qwen: { voce: string }; sistema: { voce: string }; elevenlabs: { voce: string };
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let ws: WebSocket | null = null;
let info: Info | null = null;
const progressi = new Map<string, { stato: string; progresso?: number; errore?: string }>();

function invia(m: object) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }

/** I modelli che offre l'agente acceso, con il loro nome; quelli di OpenCode divisi per fornitore. */
function mostraModelliCervello(c: ConfigVista, m: Extract<Messaggio, { t: "impostazioni" }>["modelliCervello"]) {
  const sel = $<HTMLSelectElement>("modello");
  const mio = m && m.cervello === c.cervello ? m : null;
  const nome = (id: string) => (mio?.nomi[id] ?? id).replace(/^[^/]+\//, "");
  const parti: (HTMLOptionElement | HTMLOptGroupElement)[] = [new Option(`predefinito${mio?.corrente ? ` (${nome(mio.corrente)})` : ""}`, "")];
  const gruppi = new Map<string, HTMLOptionElement[]>();
  for (const id of mio?.valori ?? []) {
    if (id === "default") continue;
    const f = id.includes("/") ? id.split("/")[0]! : "";
    gruppi.set(f, [...(gruppi.get(f) ?? []), new Option(nome(id), id)]);
  }
  for (const [f, opzioni] of gruppi) {
    if (!f || gruppi.size === 1) { parti.push(...opzioni); continue; }
    const g = document.createElement("optgroup");
    g.label = f;
    g.append(...opzioni);
    parti.push(g);
  }
  // un modello salvato che l'agente non offre (o non ancora): resta visibile
  if (c.modello && !mio?.valori.includes(c.modello)) parti.push(new Option(c.modello, c.modello));
  sel.replaceChildren(...parti);
  sel.value = c.modello ?? "";
}

/** Le personalità, con la descrizione di quella scelta sotto il titolo; "La mia" apre il campo di testo. */
function mostraPersonalita(c: ConfigVista, lista: Info["personalita"]) {
  const sel = $<HTMLSelectElement>("personalita");
  sel.replaceChildren(...lista.map((p) => new Option(p.nome, p.id)));
  sel.value = c.personalita || "maggiordomo";
  const scelta = lista.find((p) => p.id === sel.value);
  $("nota-personalita").textContent = `${scelta?.descrizione ?? ""} Cambia dal prossimo comando.`.trim();
  $("riga-personalita-testo").hidden = sel.value !== "personalizzata";
  const t = $<HTMLTextAreaElement>("personalita-testo");
  if (document.activeElement !== t) t.value = c.personalita_testo ?? "";
}

/** I monitor collegati; il primo valore è "quello dove sta il puntatore". */
function mostraSchermi(scelto: string, schermi: Info["schermi"]) {
  const opzioni = [new Option("dove sta il puntatore", "")];
  for (const s of schermi) opzioni.push(new Option(nomeSchermo(s, schermi), s.id));
  const collegato = !scelto || schermi.some((s) => s.id === scelto);
  if (!collegato) opzioni.push(new Option("quello scelto (non collegato)", scelto));
  $<HTMLSelectElement>("schermo").replaceChildren(...opzioni);
  $<HTMLSelectElement>("schermo").value = scelto;
  $("nota-schermo").textContent = !schermi.length
    ? "Su quale schermo compare Jarvis. L'elenco degli schermi arriva dall'app di Jarvis."
    : collegato
      ? "Su quale schermo compare Jarvis, con l'overlay, lo schermo intero e il browser."
      : "Lo schermo scelto adesso non è collegato: Jarvis compare dove sta il puntatore finché non torna.";
}

/**
 * "principale, 1728 × 1117", "sopra, 1920 × 1080", "a destra, in alto, 1920 × 1080": la posizione
 * rispetto al principale, come la vede l'utente (macOS spesso dà nomi come "Monitor #36917").
 */
function nomeSchermo(s: Info["schermi"][number], tutti: Info["schermi"]): string {
  const misura = `${s.w} × ${s.h}`;
  const nome = /^(monitor #?\d*|)$/i.test(s.nome.trim()) ? "" : ` ${s.nome.trim()}`;
  const p = tutti.find((x) => x.principale) ?? tutti[0];
  if (!p || s.id === p.id) return `principale${nome}, ${misura}`;
  const dx = s.x + s.w / 2 - (p.x + p.w / 2), dy = s.y + s.h / 2 - (p.y + p.h / 2);
  const orizz = dx < 0 ? "a sinistra" : "a destra", vert = dy < 0 ? "sopra" : "sotto";
  let dove: string;
  if (Math.abs(dy) > Math.abs(dx)) dove = Math.abs(dx) > p.w / 3 ? `${vert}, ${orizz}` : vert;
  else dove = Math.abs(dy) > p.h / 3 ? `${orizz}, ${dy < 0 ? "in alto" : "in basso"}` : orizz;
  return `${dove}${nome}, ${misura}`;
}

/** Le modalità dei permessi dell'agente acceso (Claude: Manual, Accept edits, Plan, Auto, Bypass permissions). */
function mostraModi(c: ConfigVista, m: Info["modiCervello"]) {
  const sel = $<HTMLSelectElement>("permessi");
  const mio = m && m.cervello === c.cervello ? m : null;
  if (!mio) {
    sel.replaceChildren(new Option("predefiniti (avvio l'agente…)", ""));
    sel.disabled = true;
    return;
  }
  sel.disabled = false;
  sel.replaceChildren(...mio.disponibili.map((x) => {
    const o = new Option(`${x.name}${x.id === mio.predefinito ? " (predefinita)" : ""}`, x.id);
    if (x.description) o.title = x.description;
    return o;
  }));
  const scelto = mio.corrente ?? c.modo ?? mio.predefinito ?? "";
  sel.value = scelto;
  const d = mio.disponibili.find((x) => x.id === scelto)?.description;
  $("nota-permessi").textContent = `${d ? `${d}. ` : ""}Cambia subito, anche mentre lavora.`.replace(/\.\. /, ". ");
}

/** Avviso in basso che sparisce da solo ("salvato", o un errore del server). */
let timerAvviso: ReturnType<typeof setTimeout> | undefined;
function avviso(testo: string, errore = false) {
  const a = $("salvato");
  a.textContent = testo;
  a.className = `avviso visibile${errore ? " errore" : ""}`;
  clearTimeout(timerAvviso);
  timerAvviso = setTimeout(() => { a.className = `avviso${errore ? " errore" : ""}`; }, errore ? 5000 : 1600);
}

function salva(modifiche: Record<string, unknown>) {
  invia({ t: "salva", modifiche });
  avviso("salvato");
}

const AGENTI: Record<string, { nome: string; nota: string }> = {
  claude: { nome: "Claude", nota: "abbonamento Pro o Max" },
  codex: { nome: "Codex", nota: "ChatGPT Plus o Pro" },
  opencode: { nome: "OpenCode", nota: "Zen gratuiti o Ollama" },
  grok: { nome: "Grok", nota: "SuperGrok, in beta" },
};

/** Gli agenti come nella configurazione guidata: logo, nome, a cosa serve. */
function mostraAgenti(i: Info, scelto: string) {
  const ordine = ["claude", "codex", "opencode", "grok"];
  const cervelli = [...i.cervelli].sort((a, b) => ordine.indexOf(a.id) - ordine.indexOf(b.id));
  $("cervello").replaceChildren(...cervelli.map((x) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `agente${x.id === scelto ? " scelto" : ""}`;
    b.disabled = !x.installato && x.id !== scelto;
    const a = AGENTI[x.id] ?? { nome: x.id, nota: "" };
    b.innerHTML = `<div class="icona">${logo(x.id, 20)}</div><div><b></b><small></small></div>`;
    b.querySelector("b")!.textContent = a.nome;
    b.querySelector("small")!.textContent = x.installato ? a.nota : "non installato";
    b.onclick = () => {
      if (x.id === scelto) return;
      // un altro agente ha altri modelli: si riparte da quello predefinito, l'elenco arriva quando l'agente è partito
      salva({ cervello: x.id, modello: "" });
      mostraAgenti(i, x.id);
      $("modello").replaceChildren(new Option("predefinito (avvio l'agente…)", ""));
      mostraModi({ ...(i.config as ConfigVista), cervello: x.id, modo: "" }, null);
    };
    return b;
  }));
}

/** Il sistema operativo di questa pagina (è locale: la pagina gira sullo stesso computer del server). */
const SISTEMA = /Mac/i.test(navigator.userAgent) ? "apple" : /Win/i.test(navigator.userAgent) ? "microsoft" : "linux";

const LOGO_MOTORE: Record<string, string> = { sistema: SISTEMA, kokoro: "", supertonic: "", qwen: "qwen", elevenlabs: "elevenlabs" };
const NOTA_MOTORE: Record<string, string> = {
  sistema: "La voce già installata nel computer. Niente da scaricare, ma suona più meccanica.",
  kokoro: "Gira sul tuo computer, senza internet. Naturale, con voci italiane; circa mezzo secondo per partire. Modello da 333 MB.",
  supertonic: "Gira sul tuo computer, senza internet. La più leggera: va bene anche sui PC senza scheda video. Modello da 129 MB.",
  qwen: "Gira sul tuo computer ed è la più espressiva; comincia a parlare in circa 0,3 s. Va veloce su un Mac con Apple Silicon o con una scheda NVIDIA.",
  elevenlabs: "Nel cloud di ElevenLabs, con la tua chiave: qualità altissima, ma il testo da dire esce dal computer e si paga a caratteri.",
};

/** Icone del menu e loghi fissi della pagina, una volta sola. */
function disegnaSegni() {
  document.querySelectorAll<HTMLElement>("[data-icona]").forEach((e) => { e.innerHTML = icona(e.dataset.icona!); });
  document.querySelectorAll<HTMLElement>("[data-logo]").forEach((e) => { e.innerHTML = logo(e.dataset.logo!, e.classList.contains("grande") ? 22 : 16); });
  document.querySelectorAll<HTMLElement>("[data-motore]").forEach((e) => {
    const id = LOGO_MOTORE[e.dataset.motore!] ?? "";
    e.innerHTML = id ? logo(id, 18) : icona("onda", 18);
  });
}

function mostraNotaMotore(v: string) { $("nota-motore").textContent = NOTA_MOTORE[v] ?? ""; }

/** I trascrittori (Cohere Transcribe e le taglie di Whisper) come schede, con "installato" o il peso da scaricare. */
function mostraWhisper(scelto: string, modelli: InfoModello[]) {
  document.querySelectorAll<HTMLInputElement>('input[name="whisper"]').forEach((r) => { r.checked = r.value === scelto; });
  document.querySelectorAll<HTMLElement>("[data-modello]").forEach((e) => {
    const m = modelli.find((x) => x.id === e.dataset.modello);
    e.className = m?.installato ? "pronto" : "";
    e.textContent = !m ? "" : m.installato ? "installato" : peso(m.mb);
    e.title = m && !m.installato ? "Da scaricare in Modelli" : "";
  });
  const m = modelli.find((x) => x.id === (scelto.startsWith("cohere") ? scelto : `whisper-${scelto}`));
  $("nota-whisper").textContent = m && !m.installato
    ? "Quello scelto non è ancora scaricato: scaricalo in Modelli. Intanto Jarvis usa quello che c'è."
    : "Cohere Nano capisce meglio l'italiano ed è il più veloce; Whisper serve per le lingue che Cohere non ha. Si cambia subito, senza riavviare.";
}

const peso = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`);

const NOMI_KOKORO: Record<string, string> = { im_nicola: "Nicola", if_sara: "Sara" };
let campione: HTMLAudioElement | null = null;
const VOCI_MOTORI = ["sistema", "kokoro", "supertonic", "qwen", "elevenlabs"];
const nomeSupertonic = (v: string) => `${v.startsWith("F") ? "Donna" : "Uomo"} ${v.slice(1)}`;

/** Una griglia di voci: nome, campione da ascoltare, "usa". */
function mostraVoci(id: string, voci: readonly string[], scelta: string, nome: (v: string) => string, url: (v: string) => string, usa: (v: string) => void) {
  $(id).replaceChildren(...voci.map((v) => {
    const div = document.createElement("div");
    div.className = `voce${v === scelta ? " scelta" : ""}`;
    const n = document.createElement("span");
    n.textContent = nome(v);
    n.title = v;
    const ascolta = document.createElement("button");
    ascolta.textContent = "▶";
    ascolta.title = "Ascolta il campione";
    ascolta.onclick = () => {
      campione?.pause();
      campione = new Audio(url(v));
      campione.play().catch(() => { ascolta.disabled = true; ascolta.title = "Nessun campione per questa voce"; });
    };
    const b = document.createElement("button");
    b.className = "usa";
    b.textContent = v === scelta ? "scelta" : "usa";
    b.disabled = v === scelta;
    b.onclick = () => usa(v);
    div.append(n, ascolta, b);
    return div;
  }));
}

function mostra(i: Info) {
  info = i;
  const c = i.config as ConfigVista;
  $("cartella").textContent = i.cartella;
  $("marchio").textContent = c.nome;
  document.querySelectorAll<HTMLInputElement>('input[name="voce"]').forEach((r) => { r.checked = r.value === c.voce; });
  for (const m of VOCI_MOTORI) $(`blocco-${m}`).hidden = c.voce !== m;
  mostraNotaMotore(c.voce);
  $("stato-elevenlabs").textContent = i.elevenlabs ? "chiave trovata" : "serve una chiave";
  $("nota-elevenlabs").textContent = i.elevenlabs
    ? "Dalla tua libreria di ElevenLabs."
    : "Serve ELEVENLABS_API_KEY nel file .env dei dati dell'app. Intanto parla la voce di sistema.";
  $("voce-attiva").textContent = i.voceAttiva;

  const sel = $<HTMLSelectElement>("voce-sistema");
  if (i.vociSistema.length) {
    sel.replaceChildren(new Option("automatica", ""), ...i.vociSistema.map((v) => new Option(v, v)));
    sel.value = c.sistema.voce ?? "";
  }

  mostraVoci("voci-kokoro", i.vociKokoro, c.kokoro.voce, (v) => NOMI_KOKORO[v] ?? v, (v) => `/campioni/kokoro-${v}.mp3`, (v) => salva({ voceKokoro: v }));
  mostraVoci("voci-supertonic", i.vociSupertonic, c.supertonic.voce, nomeSupertonic, (v) => `/campioni/supertonic-${v}.mp3`, (v) => salva({ voceSupertonic: v }));
  // prima le due voci create per Jarvis, poi quelle pronte di Qwen
  const create = Object.keys(i.vociCreateQwen);
  mostraVoci("voci-qwen", [...create, ...i.vociQwen], c.qwen.voce, (v) => i.vociCreateQwen[v] ?? v.replace("_", " "),
    (v) => `/campioni/qwen-${v}.mp3`, (v) => salva({ voceQwen: v }));
  const tipoQwen = create.includes(c.qwen.voce) ? "qwen-create" : "qwen-voci";
  const qwenPronto = i.modelli.find((m) => m.id === tipoQwen)?.installato;
  $("nota-qwen").textContent = (qwenPronto || c.voce !== "qwen"
    ? "Ascolta i campioni. Maggiordomo e Assistente sono un modello, le altre voci un altro: si scaricano a parte in Modelli."
    : `Il modello per ${tipoQwen === "qwen-create" ? "Maggiordomo e Assistente" : "le voci pronte"} non è installato: scaricalo in Modelli. Intanto parla la voce di sistema.`)
    + (i.motoreQwen === "mlx" ? "" : " Su questo computer Qwen va in tempo reale solo con una scheda NVIDIA: guarda la nota in Modelli.");

  for (const [id, nome] of [["kokoro", "Kokoro"], ["supertonic", "Supertonic"]] as const) {
    const pronto = i.modelli.find((m) => m.id === id)?.installato;
    $(`blocco-${id}`).querySelector(".nota-voci")!.textContent = pronto || c.voce !== id
      ? "Ascolta i campioni prima di scaricare il modello."
      : `Il modello ${nome} non è installato: scaricalo in Modelli. Intanto parla la voce di sistema.`;
  }

  $<HTMLInputElement>("velocita").value = String(c.velocita);
  $("velocita-val").textContent = `${c.velocita.toFixed(2)}×`;
  $<HTMLInputElement>("voce-elevenlabs").value = c.elevenlabs.voce;
  mostraWhisper(c.whisper, i.modelli);
  $<HTMLInputElement>("pausa").value = String(c.pausa);
  $("pausa-val").textContent = `${c.pausa.toFixed(1)} s`;
  mostraAgenti(i, c.cervello);
  $<HTMLInputElement>("nome").value = c.nome;
  mostraPersonalita(c, i.personalita ?? []);
  mostraModelliCervello(c, i.modelliCervello);
  $<HTMLSelectElement>("aspetto-vista").value = c.aspetto;
  $<HTMLSelectElement>("browser").value = c.browser ?? "dietro";
  mostraSchermi(c.schermo ?? "", i.schermi ?? []);
  $<HTMLInputElement>("operai").value = String(c.operai_max);
  mostraModi(c, i.modiCervello);
  $<HTMLInputElement>("meteo").value = c.meteo ?? "";
  mostraAspetto(c.hud);
  mostraModelli(i.modelli);
  mostraConnettori(i.connettori, i.catalogo);
  if (i.telefono) mostraTelefono(i.telefono);
}

function mostraTelefono(t: InfoTelefono) {
  const s = t.stato;
  const testo = !t.token ? "Manca il token del bot."
    : s.t === "errore" ? `Non funziona: ${s.testo}.`
    : s.t !== "attivo" ? "Spento."
    : t.chi ? `Collegato al bot @${s.bot}, con la chat di ${t.chi}.`
    : `Bot @${s.bot} pronto. Per collegare il telefono apri la chat col bot e scrivi questo codice: ${t.codice}`;
  $("tel-stato").textContent = testo;
  $("tel-stato").classList.toggle("ok", s.t === "attivo" && !!t.chi);
  $("tel-scollega").hidden = !t.chi;
  $<HTMLInputElement>("tel-annunci").checked = t.annunci;
  $<HTMLInputElement>("tel-vocale").checked = t.vocale;
  $("tel-ffmpeg").hidden = t.ffmpeg;
  $<HTMLInputElement>("tel-token-valore").placeholder = t.token ? "salvato: scrivine uno nuovo per cambiarlo" : "123456:ABC...";
}

function moduloTelefono() {
  const f = $("tel-token") as HTMLFormElement;
  const i = $<HTMLInputElement>("tel-token-valore");
  f.onsubmit = (e) => {
    e.preventDefault();
    if (!i.value.trim()) return;
    invia({ t: "telefono-token", valore: i.value.trim() });
    i.value = "";
    avviso("token salvato");
  };
  $("tel-scollega").onclick = () => invia({ t: "telefono-scollega" });
  $<HTMLInputElement>("tel-vocale").onchange = (e) => invia({ t: "telefono-vocale", attivo: (e.target as HTMLInputElement).checked });
  $<HTMLInputElement>("tel-annunci").onchange = (e) => invia({ t: "telefono-annunci", attivo: (e.target as HTMLInputElement).checked });
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...figli: (Node | string)[]) => {
  const e: HTMLElementTagNameMap[K] = document.createElement(tag);
  Object.assign(e as object, props);
  e.append(...figli);
  return e;
};

/** Un campo per una chiave che manca: si scrive, va nel .env, non torna mai indietro. */
function campoChiave(nome: string) {
  const f = el("form", { className: "chiave" });
  const i = el("input", { type: "password", placeholder: nome, autocomplete: "off", spellcheck: false });
  f.append(i, el("button", { className: "bottone secondario", textContent: "Salva" }));
  f.onsubmit = (e) => {
    e.preventDefault();
    if (!i.value.trim()) return;
    invia({ t: "chiave", nome, valore: i.value.trim() });
    i.value = "";
    avviso("chiave salvata");
  };
  return f;
}

let connettoriPrima = -1;
let nuovoInAttesa = false;

/** Il modulo per un server MCP scritto a mano. */
function moduloConnettore() {
  const f = $("connettore-nuovo") as HTMLFormElement;
  const dove = $("cn-dove") as HTMLTextAreaElement;
  const chiave = $("cn-chiave") as HTMLInputElement;
  const variabile = $("cn-variabile") as HTMLInputElement;
  const aggiorna = () => {
    const v = dove.value.trim();
    // la variabile serve solo a un comando con la chiave
    $("cn-riga-variabile").hidden = !v || v.startsWith("{") || /^https?:\/\//i.test(v) || !chiave.value.trim();
  };
  dove.oninput = aggiorna;
  chiave.oninput = aggiorna;
  f.onsubmit = (e) => {
    e.preventDefault();
    if (!dove.value.trim()) return;
    nuovoInAttesa = true;
    invia({ t: "connettore-nuovo", nome: ($("cn-nome") as HTMLInputElement).value.trim(), dove: dove.value.trim(), chiave: chiave.value.trim(), variabile: variabile.value.trim() });
  };
}

function mostraConnettori(miei: InfoConnettore[], catalogo: PresetConnettore[]) {
  if (nuovoInAttesa && connettoriPrima >= 0 && miei.length > connettoriPrima) {
    nuovoInAttesa = false;
    ($("connettore-nuovo") as HTMLFormElement).reset();
    $("cn-riga-variabile").hidden = true;
    avviso("connettore aggiunto");
  }
  connettoriPrima = miei.length;
  const box = $("connettori-miei");
  box.hidden = !miei.length;
  box.replaceChildren(...miei.map((c) => {
    const riga = el("div", { className: "connettore" });
    const mancano = c.chiavi.filter((k) => !k.presente);
    const stato = !c.attivo ? "spento" : mancano.length ? `manca ${mancano.map((k) => k.nome).join(", ")}` : "pronto";
    const segnoC = el("span", { className: "segno" });
    segnoC.innerHTML = logo(haLogo(c.da ?? "") ? c.da! : "mcp", 18);
    const testo = el("div", {}, el("b", { textContent: catalogo.find((p) => p.id === c.da)?.nome ?? c.nome }),
      el("p", { textContent: c.dove, title: c.dove }),
      el("span", { className: `stato-c${c.attivo && !mancano.length ? " ok" : ""}`, textContent: stato }));
    const azioni = el("div", { className: "azioni" });
    if (c.attivo) for (const k of mancano) azioni.append(campoChiave(k.nome));
    const interruttore = el("label", { className: "interruttore", title: c.attivo ? "Spegni" : "Accendi" });
    const casella = el("input", { type: "checkbox", checked: c.attivo });
    casella.onchange = () => invia({ t: "connettore-attivo", nome: c.nome, attivo: casella.checked });
    interruttore.append(casella, el("i"));
    const togli = el("button", { className: "togli", type: "button", textContent: "togli", title: "Togli il connettore (le chiavi restano nel .env)" });
    togli.onclick = () => invia({ t: "connettore-togli", nome: c.nome });
    azioni.append(interruttore, togli);
    riga.append(segnoC, testo, azioni);
    return riga;
  }));

  const liberi = catalogo.filter((p) => !miei.some((c) => c.nome === p.id));
  $("catalogo").replaceChildren(...liberi.map((p) => {
    const riga = el("form", { className: "connettore" });
    const segnoP = el("span", { className: "segno" });
    segnoP.innerHTML = logo(haLogo(p.id) ? p.id : "mcp", 18);
    riga.append(segnoP, el("div", {}, el("b", { textContent: p.nome }), el("p", { textContent: p.descrizione }),
      el("small", { textContent: p.chiavi.length ? `Serve ${p.come}.` : "Non serve nessuna chiave." })));
    const azioni = el("div", { className: "azioni" });
    const url = p.chiediUrl ? el("input", { type: "url", placeholder: p.chiediUrl.replace(/^.*es\. /, ""), title: p.chiediUrl, required: true }) : null;
    if (url) azioni.append(url);
    azioni.append(el("button", { className: "bottone secondario", textContent: "Aggiungi" }));
    riga.onsubmit = (e) => { e.preventDefault(); invia({ t: "connettore-aggiungi", id: p.id, url: url?.value.trim() }); };
    riga.append(azioni);
    return riga;
  }));
  $("catalogo").hidden = !liberi.length;
}

// Gli stessi default di web/scena/entita.ts (piano, sezione 11.4).
const COLORI_STATI: [string, string, string][] = [
  ["ascolto", "ascolta", "#5EEAD4"], ["ragiona", "ragiona", "#A78BFA"], ["azione", "agisce", "#60A5FA"],
  ["permesso", "chiede", "#FBBF24"], ["parla", "parla", "#F1F3F7"], ["riposo", "a riposo", "#E2E8F0"],
];

function mostraAspetto(h: ConfigVista["hud"]) {
  $("colori").replaceChildren(...COLORI_STATI.map(([k, nome, base]) => {
    const l = document.createElement("label");
    const i = document.createElement("input");
    i.type = "color";
    i.value = (h.colori?.[k] ?? base).toLowerCase();
    i.onchange = () => salva({ hud: { colori: { [k]: i.value } } });
    l.append(i, nome);
    return l;
  }), Object.assign(document.createElement("button"), {
    type: "button", className: "ripristina", textContent: "colori di default",
    onclick: () => salva({ hud: { colori: Object.fromEntries(COLORI_STATI.map(([k]) => [k, ""])) } }),
  }));
  $<HTMLSelectElement>("forma-riposo").value = h.forma_riposo;
  $<HTMLInputElement>("logo").value = h.logo ?? "";
  $("riga-logo").hidden = h.forma_riposo !== "logo";
  $<HTMLSelectElement>("densita").value = h.densita;
  $<HTMLInputElement>("pannelli").checked = h.pannelli !== false;
}

/** Il segno di un modello del catalogo: OpenAI per Whisper, Cohere, Qwen, i nostri per gli altri. */
const segnoModello = (id: string) =>
  id.startsWith("whisper") ? logo("openai", 18) : id.startsWith("cohere") ? logo("cohere", 18) : id.startsWith("qwen") ? logo("qwen", 18) : icona(id === "vad" ? "rilevatore" : id === "browser" ? "finestra" : "onda", 18);

function mostraModelli(modelli: InfoModello[]) {
  const gruppo = (id: string) => (id === "vad" || id.startsWith("whisper") || id.startsWith("cohere") ? "Ascolto" : id === "browser" ? "Browser" : "Voci");
  const righe: HTMLElement[] = [];
  let ultimo = "";
  for (const m of modelli) {
    if (gruppo(m.id) !== ultimo) {
      ultimo = gruppo(m.id);
      righe.push(Object.assign(document.createElement("div"), { className: "gruppo-modelli", textContent: ultimo }));
    }
    righe.push(rigaModello(m, modelli));
  }
  $("modelli").replaceChildren(...righe);
}

function rigaModello(m: InfoModello, modelli: InfoModello[]) {
  const riga = document.createElement("div");
  riga.className = "modello";
  riga.innerHTML = "<span class='segno'></span><div><b></b><p></p></div><span class='mb'></span><div class='azione'></div>";
  riga.querySelector(".segno")!.innerHTML = segnoModello(m.id);
  riga.querySelector("b")!.textContent = m.nome;
  riga.querySelector("p")!.textContent = m.descrizione;
  riga.querySelector(".mb")!.textContent = peso(m.mb);
  const azione = riga.querySelector<HTMLElement>(".azione")!;
  const p = progressi.get(m.id);
  if (m.installato || p?.stato === "pronto") {
    azione.innerHTML = "<span class='installato'>installato</span>";
  } else if (m.inCorso || p?.stato === "scarico" || p?.stato === "estraggo") {
    const barra = document.createElement("div");
    barra.className = "barra";
    barra.innerHTML = `<i style="width:${Math.round((p?.progresso ?? 0) * 100)}%"></i>`;
    const t = document.createElement("span");
    t.className = "stato";
    t.textContent = p?.stato === "estraggo" ? "estraggo…" : p?.progresso !== undefined ? `${Math.round(p.progresso * 100)}%` : "inizio…";
    azione.append(barra, t);
  } else {
    const b = document.createElement("button");
    b.className = "bottone secondario";
    b.textContent = "Scarica";
    b.onclick = () => {
      progressi.set(m.id, { stato: "scarico", progresso: 0 });
      mostraModelli(modelli);
      invia({ t: "scarica", id: m.id });
    };
    azione.append(b);
    if (p?.stato === "errore") azione.append(Object.assign(document.createElement("span"), { className: "errore", textContent: p.errore ?? "errore" }));
  }
  return riga;
}

document.querySelectorAll<HTMLInputElement>('input[name="voce"]').forEach((r) => {
  r.onchange = () => {
    for (const m of VOCI_MOTORI) $(`blocco-${m}`).hidden = r.value !== m;
    mostraNotaMotore(r.value);
    salva({ voce: r.value });
  };
});
$<HTMLSelectElement>("voce-sistema").onchange = (e) => salva({ voceSistema: (e.target as HTMLSelectElement).value });
$<HTMLInputElement>("voce-elevenlabs").onchange = (e) => salva({ voceElevenlabs: (e.target as HTMLInputElement).value.trim() });
$<HTMLInputElement>("velocita").oninput = (e) => { $("velocita-val").textContent = `${Number((e.target as HTMLInputElement).value).toFixed(2)}×`; };
$<HTMLInputElement>("velocita").onchange = (e) => salva({ velocita: Number((e.target as HTMLInputElement).value) });
$("prova").onclick = () => invia({ t: "prova-voce" });
$<HTMLInputElement>("pausa").oninput = (e) => { $("pausa-val").textContent = `${Number((e.target as HTMLInputElement).value).toFixed(1)} s`; };
$<HTMLInputElement>("pausa").onchange = (e) => salva({ pausa: Number((e.target as HTMLInputElement).value) });
document.querySelectorAll<HTMLInputElement>('input[name="whisper"]').forEach((r) => {
  r.onchange = () => { salva({ whisper: r.value }); if (info) mostraWhisper(r.value, info.modelli); };
});
$<HTMLSelectElement>("aspetto-vista").onchange = (e) => salva({ aspetto: (e.target as HTMLSelectElement).value });
$<HTMLSelectElement>("schermo").onchange = (e) => salva({ schermo: (e.target as HTMLSelectElement).value });
$<HTMLSelectElement>("browser").onchange = (e) => salva({ browser: (e.target as HTMLSelectElement).value });
$<HTMLSelectElement>("permessi").onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  salva({ modo: v });
  if (info?.modiCervello) mostraModi({ ...(info.config as ConfigVista), modo: v }, { ...info.modiCervello, corrente: v });
};
$<HTMLInputElement>("operai").onchange = (e) => salva({ operai_max: Number((e.target as HTMLInputElement).value) });
document.querySelectorAll<HTMLButtonElement>("[data-operai]").forEach((b) => {
  b.onclick = () => {
    const campo = $<HTMLInputElement>("operai");
    const v = Math.max(0, Math.min(4, Number(campo.value || 0) + Number(b.dataset.operai)));
    if (String(v) === campo.value) return;
    campo.value = String(v);
    salva({ operai_max: v });
  };
});
$<HTMLSelectElement>("personalita").onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  salva({ personalita: v });
  if (info) mostraPersonalita({ ...(info.config as ConfigVista), personalita: v }, info.personalita ?? []);
};
$<HTMLTextAreaElement>("personalita-testo").onchange = (e) => salva({ personalita_testo: (e.target as HTMLTextAreaElement).value });
$<HTMLInputElement>("nome").onchange = (e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) salva({ nome: v }); };
$<HTMLSelectElement>("modello").onchange = (e) => salva({ modello: (e.target as HTMLSelectElement).value });
$<HTMLSelectElement>("forma-riposo").onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  $("riga-logo").hidden = v !== "logo";
  salva({ hud: { forma_riposo: v } });
};
$<HTMLInputElement>("logo").onchange = (e) => salva({ hud: { logo: (e.target as HTMLInputElement).value.trim() } });
$<HTMLSelectElement>("densita").onchange = (e) => salva({ hud: { densita: (e.target as HTMLSelectElement).value } });
$<HTMLInputElement>("pannelli").onchange = (e) => salva({ hud: { pannelli: (e.target as HTMLInputElement).checked } });
$<HTMLInputElement>("meteo").onchange = (e) => salva({ meteo: (e.target as HTMLInputElement).value.trim() });
// nell'app apre la finestra apposta; in un browser normale basta la pagina
$("apri-benvenuto").onclick = () => invia({ t: "apri-benvenuto" });
$("form-comando").onsubmit = (e) => {
  e.preventDefault();
  const campo = $<HTMLInputElement>("comando");
  if (campo.value.trim()) invia({ t: "scrivi", testo: campo.value.trim() });
  campo.value = "";
};

const migliaia = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1000 ? `${Math.round(n / 1000)} k` : String(n));
const dollari = (n: number) => (n ? `$${n.toFixed(2)}` : "-");

function mostraConsumi(c: InfoConsumi) {
  const box = $("limiti");
  if (!c.limiti.length) {
    box.replaceChildren(Object.assign(document.createElement("p"), { className: "nota", textContent: `${c.cervello}: la percentuale dell'abbonamento arriva dopo la prima risposta (solo Claude e Codex la mandano).` }));
  } else {
    box.replaceChildren(...c.limiti.map((l) => {
      const div = document.createElement("div");
      div.className = `limite${l.uso >= 0.9 ? " pieno" : l.uso >= 0.7 ? " alto" : ""}`;
      const barra = document.createElement("div");
      barra.className = "barra";
      for (let i = 0; i < 40; i++) barra.append(Object.assign(document.createElement("i"), { className: i < Math.round(l.uso * 40) ? "pieno" : "" }));
      const quando = l.azzera ? new Date(l.azzera).toLocaleString("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
      const chi = document.createElement("span");
      chi.className = "chi";
      chi.innerHTML = haLogo(c.cervello) ? logo(c.cervello, 14) : "";
      chi.append(`${AGENTI[c.cervello]?.nome ?? c.cervello} ${l.finestra}`);
      div.append(
        chi,
        barra,
        Object.assign(document.createElement("span"), { className: "quando", textContent: `${Math.round(l.uso * 100)}%${quando ? ` · si azzera ${quando}` : ""}` }),
      );
      return div;
    }));
  }
  const riga = (celle: string[], th = false) => {
    const tr = document.createElement("tr");
    for (const x of celle) tr.append(Object.assign(document.createElement(th ? "th" : "td"), { textContent: x }));
    return tr;
  };
  $("tabella-consumi").replaceChildren(
    riga(["", "turni", "token", "costo API"], true),
    riga(["Oggi", String(c.oggi.turni), migliaia(c.oggi.token), dollari(c.oggi.costo)]),
    ...c.chi.map((x) => { const r = riga([x.nome, String(x.turni), migliaia(x.token), dollari(x.costo)]); r.firstElementChild!.className = "sotto"; return r; }),
    riga(["Ultimi 7 giorni", String(c.settimana.turni), migliaia(c.settimana.token), dollari(c.settimana.costo)]),
  );
}

function connetti() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => invia({ t: "impostazioni" });
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as Messaggio;
    if (m.t === "impostazioni") mostra(m);
    if (m.t === "modello") {
      progressi.set(m.id, m);
      if (info) mostraModelli(info.modelli);
      if (m.stato === "pronto" || m.stato === "errore") invia({ t: "impostazioni" });
    }
    if (m.t === "avviso") avviso(m.testo, true);
    if (m.t === "consumi") mostraConsumi(m);
    if (m.t === "vai") location.href = m.dove;
  };
  ws.onclose = () => setTimeout(connetti, 800);
}
disegnaSegni();
connetti();
moduloConnettore();
moduloTelefono();

// il menu segue la sezione che si sta guardando
const voci = [...document.querySelectorAll<HTMLAnchorElement>("#menu a")];
const sezioni = voci.map((a) => document.querySelector<HTMLElement>(a.hash)!);
function aggiornaMenu() {
  const fondo = window.innerHeight + window.scrollY >= document.body.scrollHeight - 4;
  let qui = fondo ? sezioni.length - 1 : 0;
  if (!fondo) sezioni.forEach((s, i) => { if (s.getBoundingClientRect().top < 140) qui = i; });
  voci.forEach((a, i) => a.classList.toggle("qui", i === qui));
}
window.addEventListener("scroll", aggiornaMenu, { passive: true });
aggiornaMenu();
