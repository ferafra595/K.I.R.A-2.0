// HUD: riceve stati, voce e attività dal server via WebSocket e li mostra.
// La pagina non chiede mai il microfono e non suona audio: orecchie e voce stanno nel server.
import { estendi } from "./seguito.ts";
import { applicaColori, Entita, MODI } from "./scena/entita.ts";
import { daImmagine } from "./scena/forme.ts";
import { disegnaLavagna, impostaInvio } from "./lavagna.ts";
import { STATI, type InfoAspetto, type InfoConsumi, type InfoMembro, type InfoOperaio, type InfoSistema, type InfoSquadra, type Messaggio, type Stato } from "./tipi.ts";

type Vista = "overlay" | "schermo" | "sviluppo";
const vista: Vista = location.pathname.startsWith("/overlay") ? "overlay"
  : location.pathname.startsWith("/schermo") ? "schermo" : "sviluppo";
document.body.classList.add(vista);

let NOME = "Jarvis";

function etichette(): Record<Stato, string> {
  return {
    riposo: `${NOME} è in attesa`,
    ascolto: `${NOME} ti ascolta…`,
    ragiona: `${NOME} sta ragionando…`,
    cerca: `${NOME} sta cercando…`,
    terminale: `${NOME} sta eseguendo un comando…`,
    file: `${NOME} sta modificando un file…`,
    web: `${NOME} sta navigando sul web…`,
    permesso: `${NOME} chiede un permesso`,
    parla: `${NOME} sta parlando`,
    errore: "Qualcosa è andato storto",
  };
}

const parametri = new URLSearchParams(location.search);
// Densità dei punti dalle Impostazioni: il numero si sceglie all'avvio, quindi un cambio ricarica la pagina.
const DENSITA = { bassa: 0.35, media: 1, alta: 1.7 } as const;
const densitaScelta = (localStorage.getItem("densita") ?? "media") as keyof typeof DENSITA;
const punti = Number(parametri.get("punti")) || Math.round((vista === "overlay" ? 3000 : 30000) * (DENSITA[densitaScelta] ?? 1));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const entita = new Entita($("entita"), {
  punti,
  raggio: vista === "overlay" ? 0.4 : 0.3,
  centro: vista === "overlay" ? [0, 0] : [0, 0.08],
  piccola: vista === "overlay",
});
entita.avvia();

let statoOra: Stato = "riposo";
// i widget della lavagna (tutti) e quelli già mostrati: vedi "Pannelli a tempo"
type Widget = Parameters<typeof disegnaLavagna>[1][number];
let tuttiWidget: Widget[] = [];
const visibili = new Set<string>();
let ultimoRilascio = 0;
let pulisciSottotitoli: ReturnType<typeof setTimeout> | undefined;

/**
 * L'etichetta sotto la sfera cambia con una dissolvenza breve invece di saltare; se cambia di nuovo
 * mentre svanisce (l'agente passa da un file all'altro) compare direttamente l'ultima.
 */
let etichettaOra = "";
let timerEtichetta: ReturnType<typeof setTimeout> | undefined;
function cambiaEtichetta(testo: string) {
  if (testo === etichettaOra) return;
  etichettaOra = testo;
  const el = $("testo-etichetta");
  if (!el.textContent) { el.textContent = testo; return; }
  el.classList.add("cambia");
  clearTimeout(timerEtichetta);
  timerEtichetta = setTimeout(() => { el.textContent = etichettaOra; el.classList.remove("cambia"); }, 140);
}

function mostraStato(stato: Stato, etichetta?: string) {
  statoOra = stato;
  entita.imposta(stato);
  if (stato === "parla") entita.utente(false); // quando parla Jarvis la sfera è sua
  const [r, g, b] = MODI[stato].colore;
  document.documentElement.style.setProperty("--accento", `rgb(${r},${g},${b})`);
  cambiaEtichetta(etichetta ?? etichette()[stato]);
  $("permesso").hidden = stato !== "permesso";
  document.querySelectorAll<HTMLButtonElement>("#comandi button[data-stato]")
    .forEach((b) => b.classList.toggle("attivo", b.dataset.stato === stato));
  clearTimeout(pulisciSottotitoli);
  if (stato === "riposo") pulisciSottotitoli = setTimeout(() => $("sottotitoli").replaceChildren(), 4000);
  // fine del turno: quello che restava in attesa compare
  if (stato === "riposo" || stato === "errore") { const n = inAttesa().length; if (n) { for (const w of tuttiWidget) visibili.add(w.id); disegnaWidget(); } }
}
mostraStato("riposo");

// --- Voce: sottotitoli parola per parola e forma guidata dall'audio vero ---
type Frase = Extract<Messaggio, { t: "frase" }>;
// Le frasi arrivano prima di essere dette (il server le prepara in anticipo): aspettano in coda
// e ognuna prende i sottotitoli solo quando parte il suo audio.
let coda: { m: Frase; inizio: number }[] = [];
let frase: { m: Frase; inizio: number; parole: HTMLSpanElement[]; accese: number; pagina: number } | null = null;
let rafVoce = 0;
/** righe visibili dei sottotitoli: una frase più lunga va a pagine */

function nuovaFrase(m: Frase) {
  coda.push({ m, inizio: performance.now() + m.ritardo });
  if (!rafVoce) rafVoce = requestAnimationFrame(tickVoce);
}

function mostraFrase(m: Frase, inizio: number) {
  const box = $("sottotitoli");
  const parole = m.parole.map((p) => {
    const s = document.createElement("span");
    s.textContent = `${p.w} `;
    return s;
  });
  box.replaceChildren(...parole);
  box.scrollTop = 0;
  frase = { m, inizio, parole, accese: 0, pagina: 0 };
  scriviChat("lui", m.testo);
  if (inAttesa().length && performance.now() - ultimoRilascio > 500) rilasciaPannello();
}

/**
 * Porta in vista la pagina di righe che contiene la parola appena detta: quando la parola
 * esce dal fondo del riquadro, la sua riga diventa la prima. Le misure vengono dal CSS
 * (altezza di riga e righe visibili), così vale per overlay, schermo intero e lavagna.
 */
function sfoglia(span: HTMLSpanElement) {
  if (!frase) return;
  const box = $("sottotitoli");
  const riga = parseFloat(getComputedStyle(box).lineHeight) || 21;
  // l'inizio della riga: offsetTop di uno span è il suo contenuto, sotto metà dell'interlinea
  const inizio = Math.max(0, span.offsetTop - Math.max(0, (riga - span.offsetHeight) / 2));
  const fondo = inizio + riga;
  if (fondo > box.scrollTop + box.clientHeight + 1 || inizio < box.scrollTop - 1) {
    box.scrollTop = inizio;
    frase.pagina++;
  }
}

function tickVoce(ora: number) {
  rafVoce = 0;
  while (coda.length && coda[0]!.inizio <= ora) {
    const x = coda.shift()!;
    if (x.m.segue) { if (frase) estendi(frase.m, frase.inizio, x.m, x.inizio); }
    else mostraFrase(x.m, x.inizio);
  }
  if (frase) {
    const t = ora - frase.inizio; // ms
    const { analisi, parole, durata } = frase.m;
    const i = Math.floor((t / 1000) * analisi.fps);
    if (i < analisi.v.length) entita.voce(analisi.v[i]!, analisi.b[i]!);
    while (frase.accese < parole.length && parole[frase.accese]!.t <= t) {
      const span = frase.parole[frase.accese]!;
      span.classList.add("detta");
      sfoglia(span);
      frase.accese++;
      entita.onda();
    }
    if (t > durata + 200) { frase = null; entita.voce(0, [0, 0, 0]); }
  }
  if (frase || coda.length) rafVoce = requestAnimationFrame(tickVoce);
}

function zitto() {
  frase = null;
  coda = [];
  entita.voce(0, [0, 0, 0]);
}

// --- Pannelli dello schermo intero ---
const COLORI_OPERAI = ["#60A5FA", "#F472B6", "#34D399", "#FBBF24"];

const el = (tag: string, classe?: string, testo?: string) => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (testo !== undefined) e.textContent = testo;
  return e;
};

function durata(da?: number) {
  if (!da) return "";
  const s = Math.max(0, Math.round((Date.now() - da) / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}
const STATO_OPERAIO: Record<InfoOperaio["stato"], string> = { lavora: "", finito: "finito", errore: "errore", permesso: "aspetta il permesso" };

/** Barra a puntini: quanti passi sono fatti (quello in corso conta mezzo). */
function puntini(passi: InfoOperaio["passi"], finito: boolean, vivo: boolean, n = 40) {
  const fatti = passi.filter((p) => p === "fatto").length + passi.filter((p) => p === "in_corso").length * 0.5;
  const quota = finito ? 1 : passi.length ? fatti / passi.length : 0.04;
  const box = el("div", "puntini");
  for (let i = 0; i < n; i++) {
    const c = el("i");
    if (i < Math.round(quota * n)) c.className = "pieno";
    else if (i === Math.round(quota * n) && vivo) c.className = "testa";
    box.append(c);
  }
  return box;
}

let operaiOra: InfoOperaio[] = [];
let squadreOra: InfoSquadra[] = [];
/** Squadre sopra, operai sotto; un blocco vuoto sparisce (se sono vuoti tutti e due, resta "nessuno al lavoro"). */
function blocchiLavoro() {
  $("blocco-squadre").hidden = !squadreOra.length;
  $("blocco-operai").hidden = !operaiOra.length && squadreOra.length > 0;
  inLavoro();
}

/**
 * Chi lavora, sempre in vista: con la lavagna occupata i pannelli laterali si fanno da parte, e
 * questo riquadro compatto in alto a sinistra resta (una riga per operaio o membro attivo).
 */
function inLavoro() {
  type Riga = { colore: string; nome: string; stato: string; ora: string; conto: string; inizio?: number };
  const righe: Riga[] = [];
  for (const o of operaiOra) {
    if (o.stato === "finito") continue;
    const i = o.passi.findIndex((p) => p === "in_corso");
    righe.push({ colore: COLORI_OPERAI[(o.id - 1) % COLORI_OPERAI.length]!, nome: `#${o.id} ${o.nome}`, stato: o.stato,
      ora: (i >= 0 ? o.nomiPassi?.[i] : undefined) ?? o.ultimo ?? STATO_OPERAIO[o.stato] ?? "",
      conto: o.passi.length ? `${o.passi.filter((p) => p === "fatto").length}/${o.passi.length}` : "", inizio: o.stato === "lavora" ? o.inizio : undefined });
  }
  for (const s of squadreOra) for (const m of s.membri) {
    if (m.stato === "fermo") continue;
    const i = m.passi.findIndex((p) => p === "in_corso");
    righe.push({ colore: m.colore, nome: `${m.nome} · ${s.nome}`, stato: m.stato,
      ora: (i >= 0 ? m.nomiPassi?.[i] : undefined) ?? m.compito ?? STATO_MEMBRO[m.stato],
      conto: m.passi.length ? `${m.passi.filter((p) => p === "fatto").length}/${m.passi.length}` : "", inizio: m.stato === "lavora" ? m.inizio : undefined });
  }
  const box = $("in-lavoro");
  box.hidden = !righe.length;
  $("in-lavoro-righe").replaceChildren(...righe.slice(0, 5).map((r) => {
    const div = el("div", `riga-lavoro ${r.stato}`);
    div.style.setProperty("--colore-op", r.colore);
    const testa = el("div", "testa");
    const tempo = el("span", "tempo operaio-tempo", r.inizio ? durata(r.inizio) : r.stato === "permesso" ? "permesso" : r.stato === "errore" ? "fermato" : "");
    tempo.dataset.inizio = r.inizio ? String(r.inizio) : "";
    testa.append(el("i", "pallino"), el("span", "nome", r.nome), tempo);
    const ora = el("div", "ora", `${r.ora}${r.conto ? `  ${r.conto}` : ""}`);
    ora.title = ora.textContent ?? "";
    div.append(testa, ora);
    return div;
  }), ...(righe.length > 5 ? [el("div", "altri", `e altri ${righe.length - 5}`)] : []));
}

const STATO_MEMBRO: Record<InfoMembro["stato"], string> = { fermo: "libero", lavora: "", permesso: "aspetta il permesso", aspetta: "aspetta un collega", in_coda: "in coda", errore: "fermato" };

function mostraSquadre(lista: InfoSquadra[]) {
  squadreOra = lista;
  blocchiLavoro();
  $("squadre").replaceChildren(...lista.map((s) => {
    const box = el("div", "squadra");
    const attivi = s.membri.filter((m) => m.stato === "lavora" || m.stato === "permesso").length;
    const testa = el("div", "testa-squadra");
    testa.append(el("span", "nome-squadra", s.nome), el("span", "conta", attivi ? `${attivi} al lavoro` : `${s.membri.length} ${s.membri.length === 1 ? "membro" : "membri"}`));
    box.append(testa);
    for (const m of s.membri) {
      const div = el("div", `membro ${m.stato}`);
      div.style.setProperty("--colore-op", m.colore);
      const riga = el("div", "riga");
      const chi = el("span", "chi");
      chi.append(el("i", "pallino"), el("span", "nome", m.nome), el("span", "ruolo", m.ruolo));
      chi.title = `${m.nome}: ${m.ruolo}`;
      const tempo = el("span", "tempo", m.stato === "lavora" ? durata(m.inizio) : STATO_MEMBRO[m.stato] + (m.coda ? ` · ${m.coda} in coda` : ""));
      tempo.dataset.inizio = m.stato === "lavora" && m.inizio ? String(m.inizio) : "";
      riga.append(chi, tempo);
      div.append(riga);
      const vivo = m.stato === "lavora" || m.stato === "permesso" || m.stato === "aspetta";
      if (vivo && m.compito) {
        div.append(el("div", "compito", m.compito));
        div.append(puntini(m.passi, false, m.stato === "lavora", 32));
        const i = m.passi.findIndex((p) => p === "in_corso");
        const ora = i >= 0 ? m.nomiPassi?.[i] : m.ultimo;
        if (ora) div.append(el("div", "ora-qui", `${ora}${m.passi.length ? `  ${m.passi.filter((p) => p === "fatto").length}/${m.passi.length}` : ""}`));
      } else if (m.risultato) {
        div.append(el("div", "risultato", m.risultato));
      }
      box.append(div);
    }
    return box;
  }));
}
mostraSquadre([]);

function mostraOperai(lista: InfoOperaio[]) {
  operaiOra = lista;
  blocchiLavoro();
  const box = $("operai");
  if (!lista.length) { box.replaceChildren(el("div", "vuoto", "nessuno al lavoro")); return; }
  box.replaceChildren(...lista.slice(-4).map((o) => {
    const div = el("div", `operaio ${o.stato}`);
    div.style.setProperty("--colore-op", COLORI_OPERAI[(o.id - 1) % COLORI_OPERAI.length]!);
    const riga = el("div", "riga");
    const tempo = el("span", "tempo", STATO_OPERAIO[o.stato] || durata(o.inizio));
    tempo.dataset.inizio = o.stato === "lavora" && o.inizio ? String(o.inizio) : "";
    riga.append(el("span", "nome", o.nome), tempo);
    const dir = el("div", "dir", `progetti/${o.nome}${o.ultimo ? ` · ${o.ultimo}` : ""}`);
    dir.title = dir.textContent ?? "";
    div.append(riga, dir, puntini(o.passi, o.stato === "finito", o.stato === "lavora"));
    if (o.nomiPassi?.length) {
      const passi = el("div", "passi");
      // al massimo 6 righe: gli ultimi fatti, quello in corso e i prossimi
      const corrente = Math.max(0, o.passi.findIndex((p) => p !== "fatto"));
      const da = Math.max(0, Math.min(corrente - 2, o.nomiPassi.length - 6));
      o.nomiPassi.slice(da, da + 6).forEach((nome, k) => {
        const p = o.passi[da + k] ?? "da_fare";
        passi.append(el("span", p === "fatto" ? "fatto" : p === "in_corso" ? "ora-qui" : "", nome));
      });
      div.append(passi);
    }
    return div;
  }));
}
mostraOperai([]);
// il tempo passa anche senza messaggi
setInterval(() => {
  document.querySelectorAll<HTMLElement>(".operaio .tempo, .membro .tempo, .riga-lavoro .tempo").forEach((t) => {
    if (t.dataset.inizio) t.textContent = durata(Number(t.dataset.inizio));
  });
}, 5000);

// --- Conversazione: quello che il capo ha sentito come comando e quello che Jarvis ha detto ---
let ultimoChat: { chi: "tu" | "lui"; div: HTMLElement; tutto: string } | null = null;
const CHAT_MAX = 190;
function scriviChat(chi: "tu" | "lui", testo: string) {
  const box = $("chat");
  // le frasi di fila di Jarvis vanno nello stesso fumetto
  // il fumetto mostra quattro righe: di una risposta lunga si vede la fine, quella che sta dicendo
  const coda = (t: string) => (t.length > CHAT_MAX ? `…${t.slice(t.length - CHAT_MAX + 1).replace(/^\S*\s/, "")}` : t);
  if (chi === "lui" && ultimoChat?.chi === "lui" && ultimoChat.div.isConnected) {
    ultimoChat.tutto = `${ultimoChat.tutto} ${testo}`.slice(-2000);
    ultimoChat.div.textContent = coda(ultimoChat.tutto);
  } else {
    const div = el("div", chi, coda(testo));
    div.title = testo;
    box.append(div);
    ultimoChat = { chi, div, tutto: testo };
  }
  while (box.children.length > 6) box.firstElementChild?.remove();
}

// --- Barra di stato: icone a linea sottile, disegnate qui (niente emoji) ---
const SVG = (corpo: string, larga = 14) =>
  `<svg width="${larga}" height="14" viewBox="0 0 ${larga} 14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${corpo}</svg>`;
const NUVOLA = `<path d="M4 10.5h6.2a2.3 2.3 0 0 0 .3-4.6A3.3 3.3 0 0 0 4.2 5 2.8 2.8 0 0 0 4 10.5z"/>`;
function iconaCielo(cielo: string) {
  if (cielo === "sereno") return SVG(`<circle cx="7" cy="7" r="2.6"/><path d="M7 1.2v1.3M7 11.5v1.3M1.2 7h1.3M11.5 7h1.3M2.9 2.9l.9.9M10.2 10.2l.9.9M2.9 11.1l.9-.9M10.2 3.8l.9-.9"/>`);
  if (cielo === "poco nuvoloso") return SVG(`<circle cx="5" cy="4.6" r="2"/><path d="M5 1v.6M1.4 4.6H2M2.5 2.1l.4.4"/><path d="M5.5 12h5.3a2 2 0 0 0 .2-4 2.8 2.8 0 0 0-5.3-.6A2.3 2.3 0 0 0 5.5 12z"/>`);
  if (cielo === "nebbia") return SVG(`<path d="M2 5h10M3 8h9M2 11h8"/>`);
  const sotto = cielo === "neve" ? `<path d="M5 13h.01M7.5 12.5h.01M10 13h.01" stroke-width="1.8"/>`
    : cielo === "temporale" ? `<path d="M7.6 10.8 6.4 12.6h2l-1.1 1.4"/>`
    : cielo === "nuvoloso" ? "" : `<path d="M5 12l-.6 1.4M7.6 12l-.6 1.4M10.2 12l-.6 1.4"/>`;
  return SVG(NUVOLA.replace('10.5', cielo === "nuvoloso" ? "11" : "10.5") + sotto);
}
function iconaBatteria(percento: number, carica: boolean) {
  const w = Math.max(1, Math.round((percento / 100) * 13));
  return SVG(`<rect x="0.6" y="3.6" width="16" height="7" rx="1.8"/><path d="M18.6 6v2"/>` +
    `<rect x="2.2" y="5.2" width="${w}" height="3.8" rx="0.8" fill="currentColor" stroke="none"/>` +
    (carica ? `<path d="M9.8 2.2 7.6 7.2h2.6l-1.7 4.6" stroke="var(--sfondo)" stroke-width="2.6"/><path d="M9.8 2.2 7.6 7.2h2.6l-1.7 4.6"/>` : ""), 20);
}
const ICONA_MIC = SVG(`<rect x="4.8" y="1.2" width="4.4" height="7.6" rx="2.2"/><path d="M2.8 7a4.2 4.2 0 0 0 8.4 0M7 11.2v1.6"/>`);
const ICONA_MIC_NO = SVG(`<rect x="4.8" y="1.2" width="4.4" height="7.6" rx="2.2"/><path d="M2.8 7a4.2 4.2 0 0 0 8.4 0M7 11.2v1.6M1.5 1.5l11 11"/>`);
// il cervello: un anello di puntini, come la sfera
const ICONA_CERVELLO = SVG(Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2;
  return `<circle cx="${(7 + Math.cos(a) * 4.6).toFixed(2)}" cy="${(7 + Math.sin(a) * 4.6).toFixed(2)}" r="0.9" fill="currentColor" stroke="none"/>`;
}).join("") + `<circle cx="7" cy="7" r="1.3" fill="currentColor" stroke="none"/>`);

// consumi: un quadrante a puntini, pieno quanto l'abbonamento usato
function iconaConsumi(uso: number) {
  const n = 10, pieni = Math.round(uso * n);
  return SVG(Array.from({ length: n }, (_, i) => {
    const a = Math.PI * (0.8 + (1.4 * i) / (n - 1));
    return `<circle cx="${(7 + Math.cos(a) * 5.2).toFixed(2)}" cy="${(8 + Math.sin(a) * 5.2).toFixed(2)}" r="${i < pieni ? 1.05 : 0.7}" fill="currentColor" stroke="none" opacity="${i < pieni ? 1 : 0.35}"/>`;
  }).join("") + `<path d="M7 8 ${(7 + Math.cos(Math.PI * (0.8 + 1.4 * uso)) * 3.6).toFixed(2)} ${(8 + Math.sin(Math.PI * (0.8 + 1.4 * uso)) * 3.6).toFixed(2)}"/>`);
}
let ultimiConsumi: InfoConsumi | null = null;
const migliaia = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

function mostraSistema(s: InfoSistema) {
  const voce = (icona: string, testo: string, classe = "") => {
    const span = el("span", classe);
    const i = el("i", "icona");
    i.innerHTML = icona; // SVG costante, scritto qui sopra
    span.append(i, el("b", "", testo));
    return span;
  };
  const voci = [voce(ICONA_CERVELLO, s.cervello, "cervello")];
  if (s.meteo) voci.push(voce(iconaCielo(s.meteo.cielo), `${s.meteo.gradi}° ${s.meteo.citta}`));
  if (s.batteria) {
    const basso = s.batteria.percento <= 15 && !s.batteria.carica;
    voci.push(voce(iconaBatteria(s.batteria.percento, s.batteria.carica), `${s.batteria.percento}%`, basso ? "basso" : s.batteria.carica ? "carica" : ""));
  }
  const c = ultimiConsumi;
  if (c && (c.limiti.length || c.oggi.token)) {
    // la finestra più piena è quella che conta
    const l = [...c.limiti].sort((a, b) => b.uso - a.uso)[0];
    const testo = l ? `${l.finestra} ${Math.round(l.uso * 100)}%` : `oggi ${migliaia(c.oggi.token)} token`;
    const v = voce(iconaConsumi(l?.uso ?? 0), testo, l ? (l.uso >= 0.9 ? "basso" : l.uso >= 0.7 ? "attenzione" : "consumi") : "consumi");
    v.title = c.limiti.map((x) => `${x.finestra}: ${Math.round(x.uso * 100)}%${x.azzera ? `, si azzera ${new Date(x.azzera).toLocaleString("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : ""}`).join("\n");
    voci.push(v);
  }
  voci.push(voce(micAcceso ? ICONA_MIC : ICONA_MIC_NO, micAcceso ? (s.eco ? "eco tolta" : "microfono") : "microfono spento", micAcceso ? "mic" : "mic spento"));
  $("stato-sistema").replaceChildren(...voci);
}
let micAcceso = true;

/** In alto a sinistra nello schermo intero: un clic spegne o riaccende il microfono. */
function pulsanteMic() {
  const b = document.getElementById("pulsante-mic");
  if (!b) return;
  b.innerHTML = micAcceso ? ICONA_MIC : ICONA_MIC_NO;
  b.classList.toggle("spento", !micAcceso);
  b.setAttribute("aria-pressed", String(!micAcceso));
  b.title = micAcceso ? "Spegni il microfono" : "Riaccendi il microfono";
  b.setAttribute("aria-label", b.title);
}
document.getElementById("pulsante-mic")?.addEventListener("click", () => invia({ t: "microfono", acceso: !micAcceso }));
pulsanteMic();
let ultimoSistema: InfoSistema | null = null;

function aggiungiAttivita(ora: string, tipo: string, testo: string) {
  const li = document.createElement("li");
  const a = document.createElement("span"); a.textContent = ora;
  const b = document.createElement("span"); b.className = "tipo"; b.textContent = tipo;
  const c = document.createElement("span"); c.textContent = testo; c.title = testo;
  li.append(a, b, c);
  const lista = $("attivita");
  lista.prepend(li);
  while (lista.children.length > 14) lista.lastElementChild?.remove();
}

// --- Lavagna (solo schermo intero): i widget del capo prendono la scena, la sfera sale piccola ---
let lavagnaAperta = false;
let inMemoria = false;

// Pannelli a tempo: mentre Jarvis lavora e parla i widget nuovi non compaiono tutti insieme,
// ma uno per frase (o uno ogni PASSO_PANNELLI se le frasi non bastano), come dati che si
// accumulano mentre spiega. A riposo, o se un widget già visibile cambia, tutto subito.
const PASSO_PANNELLI = 1400;
function inTurno() { return statoOra === "ragiona" || statoOra === "parla" || statoOra === "permesso"; }
function inAttesa() { return tuttiWidget.filter((w) => !visibili.has(w.id)); }

/** Mostra il prossimo widget in attesa (se c'è). */
function rilasciaPannello() {
  const w = inAttesa()[0];
  if (!w) return;
  visibili.add(w.id);
  ultimoRilascio = performance.now();
  disegnaWidget();
}

setInterval(() => {
  // mentre ragiona senza aver ancora detto niente i pannelli aspettano la prima frase
  if (statoOra === "ragiona" && !frase) return;
  if (inTurno() && performance.now() - ultimoRilascio >= PASSO_PANNELLI) rilasciaPannello();
}, 300);

function lavagna(widget: Widget[]) {
  tuttiWidget = widget;
  const ids = new Set(widget.map((w) => w.id));
  for (const id of [...visibili]) if (!ids.has(id)) visibili.delete(id);
  // le viste pronte (memoria, squadre) e i widget fuori da un turno arrivano subito
  if (!inTurno() || widget.every((w) => /^(memoria|squadre)-/.test(w.id))) for (const w of widget) visibili.add(w.id);
  // il primo widget del turno non aspetta se Jarvis sta già parlando
  else if (statoOra === "parla" && performance.now() - ultimoRilascio >= PASSO_PANNELLI) { const w = inAttesa()[0]; if (w) { visibili.add(w.id); ultimoRilascio = performance.now(); } }
  // la vista dal vivo del browser non aspetta: serve proprio mentre Jarvis lavora
  if (ids.has("browser-dal-vivo")) visibili.add("browser-dal-vivo");
  disegnaWidget();
}

function disegnaWidget() {
  if (vista === "overlay") return;
  const widget = tuttiWidget.filter((w) => visibili.has(w.id));
  // la vista della memoria: l'entità diventa un cervello, poi torna la forma scelta
  const memoria = widget.some((w) => w.id.startsWith("memoria-"));
  if (memoria !== inMemoria) {
    inMemoria = memoria;
    if (memoria) entita.formaRiposo(null, "cervello");
    else if (ultimoAspetto) { logoOra = undefined; formaOra = ""; aspetto(ultimoAspetto); }
  }
  const aperta = disegnaLavagna($("lavagna"), widget);
  if (aperta === lavagnaAperta) return;
  lavagnaAperta = aperta;
  document.body.classList.toggle("con-lavagna", aperta);
  inquadraLavagna();
}

/**
 * Con la lavagna la sfera sale piccola in alto al centro (22vh, a 2vh dal bordo), senza che il suo
 * riquadro cambi misura: la muove l'entità, così il canvas non si ridimensiona a ogni frame e la
 * sfera non salta. Meno punti accesi da piccola, se no a quella misura brucia.
 */
function inquadraLavagna() {
  if (!lavagnaAperta) { entita.inquadra(0.3, [0, 0.08], 1); return; }
  const w = innerWidth, h = innerHeight;
  const lato = 0.22 * h, alto = 0.02 * h;
  entita.inquadra((0.44 * lato) / Math.min(w, h), [0, 1 - (2 * (alto + lato / 2)) / h], 0.14);
}
addEventListener("resize", () => { if (lavagnaAperta) inquadraLavagna(); });

function orologio() {
  const ora = new Date();
  $("ora").textContent = ora.toLocaleTimeString(document.documentElement.lang || "it-IT", { hour: "2-digit", minute: "2-digit" });
  $("data").textContent = ora.toLocaleDateString(document.documentElement.lang || "it-IT", { weekday: "long", day: "numeric", month: "long" });
}
orologio();
setInterval(orologio, 10_000);

let nascondiAvviso: ReturnType<typeof setTimeout> | undefined;
let logoOra: string | undefined;
let formaOra = "sfera";
let ultimoAspetto: InfoAspetto | null = null;
/** Colori, forma a riposo, pannelli e densità scelti dall'utente. */
function aspetto(a: InfoAspetto) {
  if (!parametri.get("punti") && a.densita !== densitaScelta) {
    localStorage.setItem("densita", a.densita);
    location.reload();
    return;
  }
  applicaColori(a.colori);
  mostraStato(statoOra, etichettaOra || undefined);
  document.body.classList.toggle("senza-pannelli", !a.pannelli);
  ultimoAspetto = a;
  if (inMemoria) return;
  if (a.logo === logoOra && a.forma === formaOra) return;
  logoOra = a.logo;
  formaOra = a.forma;
  if (!a.logo) { entita.formaRiposo(null, a.forma === "logo" ? "sfera" : a.forma); return; }
  // come immagine: un SVG caricato così non esegue script
  const img = new Image();
  img.onload = () => { if (logoOra === a.logo) entita.formaRiposo(daImmagine(punti, img)); };
  img.onerror = () => { log(`logo non caricato: ${a.logo}`); entita.formaRiposo(null); };
  img.src = a.logo;
}

function avviso(testo: string) {
  const el = $("avviso");
  el.textContent = testo;
  el.hidden = false;
  clearTimeout(nascondiAvviso);
  nascondiAvviso = setTimeout(() => { el.hidden = true; }, 12_000);
}

// Grafica ferma quando la finestra non si vede.
let visibile = true;
function aggiornaRendering() {
  if (visibile && document.visibilityState === "visible") entita.avvia(); else entita.ferma();
}
document.addEventListener("visibilitychange", aggiornaRendering);

let ws: WebSocket | null = null;
function invia(m: object) { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }
impostaInvio(invia);
/** Errori della pagina nel log del server (nel WebView non c'è una console a portata di mano). */
function log(testo: string) { invia({ t: "log", testo: `${vista}: ${testo}` }); }
window.addEventListener("error", (e) => log(`errore: ${e.message}`));

function connetti() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as Messaggio;
    switch (m.t) {
      case "stato": mostraStato(m.stato, m.etichetta); break;
      case "utente": entita.utente(m.parla && statoOra !== "parla"); break;
      case "volume":
        if (statoOra !== "parla") entita.volume(m.v);
        $("vol")?.replaceChildren(`mic ${(m.v * 100).toFixed(0).padStart(3)}%`);
        break;
      case "mic":
        $("mic-spento").hidden = m.acceso;
        micAcceso = m.acceso;
        pulsanteMic();
        if (ultimoSistema) mostraSistema(ultimoSistema);
        break;
      case "sistema": ultimoSistema = m; mostraSistema(m); break;
      case "consumi": ultimiConsumi = m; if (ultimoSistema) mostraSistema(ultimoSistema); break;
      case "nome":
        NOME = m.nome;
        $("nome").textContent = m.nome;
        document.querySelectorAll(".nome-jarvis").forEach((e) => { e.textContent = m.nome; });
        document.title = m.nome;
        mostraStato(statoOra);
        break;
      case "aspetto": aspetto(m); break;
      case "frase": nuovaFrase(m); break;
      case "zitto": zitto(); break;
      case "sentito": {
        const el = $("sentito");
        el.textContent = `«${m.testo}»`;
        el.classList.toggle("comando", m.comando);
        if (m.comando) scriviChat("tu", m.testo);
        break;
      }
      case "attivita": aggiungiAttivita(m.ora, m.tipo, m.testo); break;
      case "operai": mostraOperai(m.lista); break;
      case "squadre": mostraSquadre(m.lista); break;
      case "lavagna": lavagna(m.widget); break;
      case "avviso": avviso(m.testo); break;
      case "vista":
        if (vista !== "sviluppo") { visibile = vista === "overlay" ? m.overlay : m.schermo; aggiornaRendering(); }
        break;
      case "demo": $("demo")?.classList.toggle("attivo", m.attiva); break;
    }
  };
  ws.onclose = () => setTimeout(connetti, 800);
}
connetti();

// Esc chiude lo schermo intero (comando del guscio Tauri). Il guscio registra anche
// Esc come scorciatoia finché lo schermo è aperto, perché il WebView non ha il fuoco
// della tastiera finché l'utente non clicca.
type Tauri = { core: { invoke: (cmd: string) => Promise<unknown> } };
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || vista !== "schermo") return;
  const tauri = (window as unknown as { __TAURI__?: Tauri }).__TAURI__;
  if (!tauri) return log("Esc: __TAURI__ non disponibile");
  tauri.core.invoke("chiudi_schermo").catch((err) => log(`chiudi_schermo: ${err}`));
});

// Pagina di sviluppo (http://127.0.0.1:7777/): stati finti e comandi scritti.
if (vista === "sviluppo") {
  const nav = $("comandi");
  nav.hidden = false;
  for (const s of STATI) {
    const b = document.createElement("button");
    b.textContent = s;
    b.dataset.stato = s;
    b.onclick = () => invia({ t: "imposta-stato", stato: s });
    nav.append(b);
  }
  const demo = document.createElement("button");
  demo.id = "demo";
  demo.textContent = "demo";
  demo.onclick = () => invia({ t: "demo" });
  const form = document.createElement("form");
  const campo = document.createElement("input");
  campo.placeholder = "scrivi un comando…";
  form.append(campo);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (campo.value.trim()) invia({ t: "scrivi", testo: campo.value.trim() });
    campo.value = "";
  };
  const vol = document.createElement("span");
  vol.id = "vol";
  vol.className = "vol";
  // finta voce dell'utente per 8 secondi, con un volume da parlato
  const prova = document.createElement("button");
  prova.textContent = "parlo io";
  prova.onclick = () => {
    entita.utente(true);
    const t0 = performance.now();
    const giro = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      entita.volume(Math.max(0, 0.15 + 0.45 * Math.abs(Math.sin(t * 7)) * (0.6 + 0.4 * Math.sin(t * 2.3)) + (Math.random() - 0.5) * 0.1));
      if (t > 8) { clearInterval(giro); entita.utente(false); entita.volume(0); }
    }, 32);
  };
  const lav = (quale: "una" | "tante" | "vuota" | "operai" | "testo" | "squadre" | "notizie" | "vivi" | "media", testo: string) => {
    const b = document.createElement("button");
    b.textContent = testo;
    b.onclick = () => invia({ t: "lavagna-demo", quale });
    return b;
  };
  nav.append(demo, prova, lav("una", "lavagna: uno"), lav("tante", "lavagna: tanti"), lav("vuota", "lavagna: via"), lav("operai", "operai finti"), lav("testo", "lavagna: testo"), lav("notizie", "lavagna: notizie"), lav("vivi", "lavagna: compiti e timer"), lav("media", "lavagna: foto e html"), lav("squadre", "squadre finte"), form, vol);
}
