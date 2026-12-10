// Lavagna dello schermo intero: disegna i widget che manda il capo, nello stile di Jarvis
// (grafici a puntini, colori tenui, l'accento dell'ascolto su quello che conta).
// Righe piene da 12 colonne; un widget da solo sta al centro, quello "centro" in mezzo alla prima riga.
import { arena, grafo } from "./lavagna-vive.ts";
import type { Widget } from "./tipi.ts";

const ACCENTO = "#5EEAD4";
const TENUE = "#9AA0AA";
const SCURO = "#6B717C";
const RIGA = "#1a1d23";
const PUNTO = "#C9CDD4";
const MONO = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "ui-monospace, monospace";

type D = Record<string, unknown>;
const num = (v: unknown) => (Array.isArray(v) ? (v as number[]) : []);
const str = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

// ---------------- movimento ----------------
// Un momento solo, quando arriva qualcosa: la sfera sale, le carte nuove escono da lei una dopo
// l'altra e dentro si costruiscono (barre che crescono, linee che si disegnano, numeri che contano).
const FERMO = matchMedia("(prefers-reduced-motion: reduce)");
/** Dopo quanto parte la prima carta se la lavagna era chiusa: il tempo che la sfera sale. */
const ATTESA_SFERA = 380;
const PASSO_CARTE = 110;
const facile = (t: number) => 1 - (1 - t) ** 3;

/** Un widget aggiornato (stesso id) si ridisegna sul posto, senza rientrare né ricostruirsi. */
let quieto = false;

/** Chiama `f(p)` con p da 0 a 1 per `durata` ms, dopo `ritardo`. Senza movimento: subito 1. */
function anima(durata: number, ritardo: number, f: (p: number) => void) {
  if (FERMO.matches || quieto) { f(1); return; }
  f(0);
  const t0 = performance.now() + ritardo;
  const giro = (ora: number) => {
    const t = Math.min(1, Math.max(0, (ora - t0) / durata));
    f(facile(t));
    if (t < 1) requestAnimationFrame(giro);
  };
  requestAnimationFrame(giro);
}

/** Mostra la lavagna; restituisce true se c'è almeno un widget. */
export function disegnaLavagna(box: HTMLElement, widget: Widget[]): boolean {
  const vecchi = new Map([...box.children].map((c) => [(c as HTMLElement).dataset.id!, c as HTMLElement]));
  let nuove = 0;
  const base = vecchi.size ? 0 : ATTESA_SFERA;
  const centro = widget.length === 1 ? widget[0] : widget.find((w) => w.centro);
  const { posti, righe } = impagina(widget, centro);
  box.style.gridTemplateRows = righe;
  box.replaceChildren(...posti.map(({ w, col, riga }) => {
    const firma = JSON.stringify(w);
    const v = vecchi.get(w.id);
    // non ridisegnare quello che non è cambiato (niente animazione d'entrata a vuoto);
    // lo stesso widget con dati nuovi cambia sul posto
    const carta = v && v.dataset.firma === firma ? v
      : v && v.dataset.tipo === w.tipo ? aggiorna(v, w)
      : creaCarta(w, base + PASSO_CARTE * nuove++);
    carta.dataset.firma = firma;
    carta.classList.toggle("centro", w === centro);
    carta.style.gridColumn = col;
    carta.style.gridRow = riga;
    // da solo, un widget di testo è alto quanto il contenuto (al massimo lo spazio che ha)
    carta.style.alignSelf = widget.length === 1 && TESTO.has(w.tipo) ? "start" : "";
    return carta;
  }));
  return widget.length > 0;
}

type Posto = { w: Widget; col: string; riga: string };
const TESTO = new Set(["nota", "numero", "tabella", "file", "compiti", "cronologia", "progresso"]);

/**
 * Righe piene, senza buchi. I widget vanno a righe da 12 colonne nell'ordine in cui arrivano
 * (quello in evidenza nella prima riga, in mezzo); ogni riga si allarga fino a riempire lo
 * schermo e prende un'altezza proporzionale al suo widget più alto. Da solo, un widget sta al
 * centro con la sua misura.
 */
export function impagina(widget: Widget[], centro?: Widget): { posti: Posto[]; righe: string } {
  const L = (w: Widget) => Math.max(2, Math.min(12, w.larghezza));
  const A = (w: Widget) => Math.max(1, Math.min(4, w.altezza));
  if (widget.length === 1) {
    const w = widget[0]!;
    // il testo parte dall'alto e si allunga quanto serve; i grafici stanno al centro con la loro misura
    const riga = TESTO.has(w.tipo) ? "1 / span 4" : `${Math.floor((4 - A(w)) / 2) + 1} / span ${A(w)}`;
    return {
      posti: [{ w, col: `${Math.floor((12 - L(w)) / 2) + 1} / span ${L(w)}`, riga }],
      righe: "repeat(4, minmax(0, 1fr))",
    };
  }
  const righe: Widget[][] = [];
  let riga: Widget[] = centro ? [centro] : [];
  let usate = centro ? L(centro) : 0;
  for (const w of widget) {
    if (w === centro) continue;
    if (riga.length && usate + L(w) > 12) { righe.push(riga); riga = []; usate = 0; }
    riga.push(w);
    usate += L(w);
  }
  if (riga.length) righe.push(riga);
  // un'ultima riga quasi vuota (un numero da solo) non si allarga su tutto lo schermo:
  // entra nella riga sopra, che si stringe un po'
  const somma = (r: Widget[]) => r.reduce((t, w) => t + L(w), 0);
  if (righe.length > 1 && somma(righe.at(-1)!) <= 4 && somma(righe.at(-2)!) + somma(righe.at(-1)!) <= 16 && righe.at(-2)!.length + righe.at(-1)!.length <= 4) {
    righe.at(-2)!.push(...righe.pop()!);
  }
  if (centro && righe[0]!.length > 1) {
    const r = righe[0]!.filter((w) => w !== centro);
    r.splice(Math.floor(r.length / 2), 0, centro);
    righe[0] = r;
  }
  const posti: Posto[] = [];
  righe.forEach((r, i) => {
    const tot = somma(r);
    let col = 1;
    r.forEach((w, k) => {
      const dopo = r.length - k - 1; // ne restano: almeno 2 colonne a testa
      const larga = dopo === 0 ? 13 - col : Math.max(2, Math.min(13 - col - dopo * 2, Math.round((L(w) * 12) / tot)));
      posti.push({ w, col: `${col} / span ${larga}`, riga: String(i + 1) });
      col += larga;
    });
  });
  // le righe con un grafico, un'immagine o html si prendono lo spazio; quelle di solo testo
  // (note, numeri, tabelle, file) sono alte quanto il contenuto, senza cartoni vuoti
  const grafica = (w: Widget) => !TESTO.has(w.tipo);
  return {
    posti,
    // un grafico sotto i 170 px non si legge: la lavagna scorre piuttosto che schiacciarlo
    righe: righe.map((r) => (r.some(grafica) ? `minmax(170px, ${Math.max(...r.map(A))}fr)` : "minmax(0, max-content)")).join(" "),
  };
}

function aggiorna(vecchia: HTMLElement, w: Widget): HTMLElement {
  const prima = JSON.parse(vecchia.dataset.firma ?? "{}") as Widget;
  quieto = true;
  try {
    const c = creaCarta(w, 0, prima.dati as D);
    c.classList.add("subito");
    return c;
  } finally { quieto = false; }
}

function creaCarta(w: Widget, ritardo: number, prima?: D): HTMLElement {
  const c = document.createElement("article");
  c.className = `carta tipo-${w.tipo}`;
  c.dataset.id = w.id;
  c.dataset.tipo = w.tipo;
  c.style.animationDelay = `${ritardo}ms`;
  // il contenuto si costruisce quando la carta è quasi arrivata
  const dentro = ritardo + 260;
  const testa = document.createElement("header");
  const h = document.createElement("h3");
  h.textContent = w.titolo;
  testa.append(h);
  if (w.sottotitolo) {
    const s = document.createElement("span");
    s.className = "sub";
    s.textContent = w.sottotitolo;
    testa.append(s);
  }
  const corpo = document.createElement("div");
  corpo.className = "corpo";
  c.append(testa, corpo);
  const d = w.dati as D;
  switch (w.tipo) {
    case "barre": tela(corpo, (x, W, H, p) => barre(x, W, H, d, p), dentro, 900); break;
    case "linee": tela(corpo, (x, W, H, p) => linee(x, W, H, d, p), dentro, 1100); break;
    case "torta": torta(corpo, d, dentro); break;
    case "numero": numero(corpo, d, dentro); break;
    case "tabella": tabella(corpo, d); cascata(corpo, "tbody tr", dentro); break;
    case "nota": nota(corpo, d); cascata(corpo, ".nota > *", dentro); break;
    case "compiti": compiti(corpo, d, prima); cascata(corpo, ".compiti li", dentro); break;
    case "cronologia": cronologia(corpo, d); cascata(corpo, ".cronologia li", dentro); break;
    case "progresso": progresso(corpo, d, dentro); break;
    case "grafo": grafo(corpo, d, dentro, quieto); break;
    case "arena": arena(corpo, d, dentro, quieto); break;
    case "immagine": immagine(corpo, d); break;
    case "video": corpo.append(figura(d, false, true)); break;
    case "galleria": galleria(corpo, d); cascata(corpo, ".galleria figure", dentro); break;
    case "browser": dalVivo(corpo, d); break;
    case "file": file(corpo, d); break;
    case "html": html(corpo, d); break;
  }
  return c;
}

// ---------------- canvas ----------------

/** Le righe arrivano una dopo l'altra (classe e ritardo; il movimento è nel CSS). */
function cascata(dove: HTMLElement, sel: string, ritardo: number) {
  if (quieto) return;
  dove.querySelectorAll<HTMLElement>(sel).forEach((e, i) => {
    e.classList.add("arriva");
    e.style.animationDelay = `${ritardo + Math.min(i, 14) * 45}ms`;
  });
}

/** Canvas che segue la misura del contenitore e si ridisegna a ogni cambio; `p` va da 0 a 1 all'entrata. */
function tela(dove: HTMLElement, disegna: (x: CanvasRenderingContext2D, W: number, H: number, p: number) => void, ritardo = 0, durata = 0) {
  const c = document.createElement("canvas");
  dove.append(c);
  let p = durata ? 0 : 1;
  const ridisegna = () => {
    const W = dove.clientWidth, H = dove.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr;
    c.style.width = `${W}px`; c.style.height = `${H}px`;
    const x = c.getContext("2d")!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, W, H);
    disegna(x, W, H, p);
  };
  new ResizeObserver(ridisegna).observe(dove);
  void document.fonts?.ready.then(ridisegna);
  if (durata) anima(durata, ritardo, (v) => { p = v; ridisegna(); });
  return c;
}

function punto(x: CanvasRenderingContext2D, px: number, py: number, r: number, colore: string, alfa: number) {
  x.globalAlpha = alfa;
  x.fillStyle = colore;
  x.beginPath();
  x.arc(px, py, r, 0, Math.PI * 2);
  x.fill();
  x.globalAlpha = 1;
}

/** Numeri brevi per gli assi: 1200 -> 1,2k */
function breve(v: number) {
  const a = Math.abs(v);
  const f = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: n < 10 ? 1 : 0 });
  if (a >= 1e6) return `${f(v / 1e6)}M`;
  if (a >= 1e3) return `${f(v / 1e3)}k`;
  return f(v);
}

function assi(x: CanvasRenderingContext2D, sx: number, base: number, alto: number, larg: number, max: number) {
  x.font = `11px ${MONO}`;
  x.textAlign = "right";
  for (let k = 0; k <= 4; k++) {
    const y = base - (k / 4) * alto;
    x.fillStyle = RIGA; x.fillRect(sx, y, larg, 1);
    x.fillStyle = SCURO; x.fillText(breve((max * k) / 4), sx - 6, y + 4);
  }
}

function barre(x: CanvasRenderingContext2D, W: number, H: number, d: D, p = 1) {
  const valori = num(d.valori), etichette = str(d.etichette), unita = String(d.unita ?? "");
  const max = Math.max(...valori, 0) * 1.08 || 1;
  const forte = typeof d.evidenzia === "number" ? d.evidenzia : valori.indexOf(Math.max(...valori));
  const sx = 44, base = H - 30, alto = H - 60, larg = W - sx - 8;
  assi(x, sx, base, alto, larg, max);
  const slot = larg / valori.length;
  const passo = Math.max(5, Math.min(8, slot / 9));
  const colonne = Math.max(1, Math.floor((slot * 0.6) / passo));
  x.textAlign = "center";
  valori.forEach((v, i) => {
    // ogni barra cresce con un piccolo sfasamento dalla precedente
    const q = Math.min(1, Math.max(0, p * (1 + valori.length * 0.08) - i * 0.08));
    const cx = sx + slot * (i + 0.5), h = (Math.max(0, v) / max) * alto * facile(q), top = i === forte;
    for (let yy = 0; yy < h; yy += passo) {
      for (let k = 0; k < colonne; k++) {
        const px = cx + (k - (colonne - 1) / 2) * passo;
        punto(x, px, base - yy - passo / 2, passo * 0.24, top ? ACCENTO : PUNTO, (top ? 0.95 : 0.5) * (0.45 + 0.55 * (yy / Math.max(h, 1))));
      }
    }
    x.font = `11px ${MONO}`;
    x.fillStyle = top ? ACCENTO : TENUE;
    x.globalAlpha = q;
    x.fillText(`${breve(v * facile(q))}${unita ? ` ${unita}` : ""}`, cx, base - h - 8);
    x.globalAlpha = 1;
    x.fillStyle = SCURO;
    x.fillText((etichette[i] ?? "").slice(0, Math.max(4, Math.floor(slot / 7))), cx, base + 18);
  });
}

function linee(x: CanvasRenderingContext2D, W: number, H: number, d: D, p = 1) {
  const serie = (d.serie as { nome: string; valori: number[] }[]) ?? [];
  const etichette = str(d.etichette), unita = String(d.unita ?? "");
  const tutti = serie.flatMap((s) => s.valori);
  const max = Math.max(...tutti, 0) * 1.1 || 1, min = Math.min(0, ...tutti);
  const n = Math.max(...serie.map((s) => s.valori.length), 2);
  // card bassa: solo la linea (niente assi né legenda), come una sparkline
  const bassa = H < 120;
  const sx = bassa ? 8 : 48, base = bassa ? H - 18 : H - 30, alto = bassa ? H - 30 : H - 56, larg = W - sx - (bassa ? 70 : 16);
  if (!bassa) assi(x, sx, base, alto, larg, max);
  const X = (i: number) => sx + (i / (n - 1)) * larg;
  const Y = (v: number) => base - ((v - min) / (max - min)) * alto;
  // etichette dell'asse x: al massimo 6
  x.textAlign = "center"; x.fillStyle = SCURO; x.font = `11px ${MONO}`;
  const ogni = Math.max(1, Math.ceil(n / 6));
  if (!bassa) for (let i = 0; i < n; i += ogni) x.fillText(etichette[i] ?? String(i + 1), X(i), base + 18);
  // le altre serie: tratteggio tenue
  serie.slice(1).forEach((s) => {
    x.setLineDash([3, 6]); x.strokeStyle = "#3a3f48"; x.lineWidth = 1.5; x.beginPath();
    s.valori.forEach((v, i) => (i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v))));
    x.stroke(); x.setLineDash([]);
  });
  // la prima: puntini fitti lungo la linea, l'ultimo punto acceso
  // la linea si disegna da sinistra; il punto acceso arriva per ultimo
  const v = serie[0]!.valori;
  const fine = p * (v.length - 1);
  for (let i = 0; i < v.length - 1 && i < fine; i++) {
    const a = [X(i), Y(v[i]!)] as const, b = [X(i + 1), Y(v[i + 1]!)] as const;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), fin = l * Math.min(1, fine - i);
    for (let s = 0; s < fin; s += 5) punto(x, a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l, 1.6, ACCENTO, 0.85);
  }
  if (p < 1) return;
  const ux = X(v.length - 1), uy = Y(v[v.length - 1]!);
  punto(x, ux, uy, 11, ACCENTO, 0.18);
  punto(x, ux, uy, 4, ACCENTO, 1);
  const destra = !bassa && ux > W - 140;
  x.textAlign = destra ? "right" : "left";
  x.font = `500 13px system-ui, sans-serif`; x.fillStyle = "#E7E9EE";
  x.fillText(`${breve(v[v.length - 1]!)}${unita ? ` ${unita}` : ""}`, ux + (destra ? -16 : 14), bassa ? uy + 4 : uy - 8);
  if (bassa) return;
  // legenda
  x.textAlign = "right"; x.font = `11px ${MONO}`;
  serie.forEach((s, i) => { x.fillStyle = i ? SCURO : ACCENTO; x.fillText(`${i ? "- - " : "••• "}${s.nome}`, W - 8, 14 + i * 16); });
}

// ---------------- torta: anello a puntini ----------------

function torta(dove: HTMLElement, d: D, ritardo = 0) {
  const valori = num(d.valori), etichette = str(d.etichette), unita = String(d.unita ?? "");
  const tot = valori.reduce((a, b) => a + Math.max(0, b), 0) || 1;
  const forte = typeof d.evidenzia === "number" ? d.evidenzia : valori.indexOf(Math.max(...valori));
  const tonalita = (i: number) => (i === forte ? ACCENTO : `rgba(201,205,212,${0.85 - (i % 5) * 0.14})`);
  const riga = document.createElement("div");
  riga.className = "torta";
  const area = document.createElement("div");
  area.className = "anello";
  riga.append(area);
  tela(area, (x, W, H, p) => {
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 6, r0 = R * 0.58;
    let inizio = -Math.PI / 2;
    valori.forEach((v, i) => {
      // l'anello si riempie in senso orario
      const ang = (Math.max(0, v) / tot) * Math.PI * 2 * p;
      for (let rr = r0; rr <= R; rr += 6) {
        const passo = 6 / rr;
        for (let a = inizio + passo / 2; a < inizio + ang - passo / 3; a += passo) {
          punto(x, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 1.7, tonalita(i), i === forte ? 0.95 : 0.75);
        }
      }
      inizio += ang;
    });
    x.textAlign = "center"; x.fillStyle = "#E7E9EE"; x.font = `500 ${Math.round(R * 0.22)}px ${MONO}`;
    x.fillText(`${Math.round((Math.max(0, valori[forte] ?? 0) / tot) * 100 * p)}%`, cx, cy + R * 0.08);
  }, ritardo, 1000);
  const leg = document.createElement("ul");
  leg.className = "legenda";
  valori.forEach((v, i) => {
    const li = document.createElement("li");
    li.innerHTML = "<i></i><span></span><b></b>";
    (li.querySelector("i") as HTMLElement).style.background = tonalita(i);
    li.querySelector("span")!.textContent = etichette[i] ?? `#${i + 1}`;
    li.querySelector("b")!.textContent = `${breve(v)}${unita ? ` ${unita}` : ""}`;
    if (i === forte) li.className = "forte";
    leg.append(li);
  });
  riga.append(leg);
  dove.append(riga);
}

// ---------------- html ----------------

function numero(dove: HTMLElement, d: D, ritardo = 0) {
  const v = document.createElement("div");
  v.className = "numero";
  v.innerHTML = "<span class='valore'></span><span class='unita'></span>";
  const testo = String(d.valore ?? "");
  const el = v.querySelector<HTMLElement>(".valore")!;
  el.textContent = testo;
  // un numero semplice ("412", "1.250", "3,5") conta fino al suo valore; il resto appare com'è
  const m = /^([-+−]?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?$/.exec(testo.trim());
  if (m) {
    const intero = Number(m[2]!.replace(/\./g, "")), dec = m[3]?.length ?? 0;
    const fine = intero + (dec ? Number(`0.${m[3]}`) : 0);
    el.style.minWidth = `${testo.length}ch`;
    anima(900, ritardo, (p) => {
      el.textContent = p >= 1 ? testo : `${m[1]}${(fine * p).toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
    });
  }
  v.querySelector(".unita")!.textContent = String(d.unita ?? "");
  dove.append(v);
  if (d.variazione) {
    const s = document.createElement("div");
    const t = String(d.variazione);
    s.className = `variazione ${t.trim().startsWith("-") || t.trim().startsWith("−") ? "giu" : t.trim().startsWith("+") ? "su" : ""}`;
    s.textContent = t;
    dove.append(s);
  }
  if (d.nota) {
    const n = document.createElement("div");
    n.className = "piccola";
    n.textContent = String(d.nota);
    dove.append(n);
  }
}

/**
 * Tabella da leggere a distanza: le colonne corte (categorie, numeri) restano strette, il testo lungo
 * va a capo invece di essere tagliato. Una categoria uguale alla riga sopra non si ripete: le righe
 * dello stesso gruppo stanno insieme e il gruppo nuovo comincia con una riga di separazione.
 */
function tabella(dove: HTMLElement, d: D) {
  const t = document.createElement("table");
  const colonne = str(d.colonne), righe = (d.righe as string[][]) ?? [];
  const cella = (r: string[], j: number) => (r[j] ?? "").trim();
  const numerica = colonne.map((_, j) => righe.length > 0 && righe.every((r) => /^[-+−]?[\d.,]+\s*[%€$kKmM]*$/.test(cella(r, j))));
  const lunga = colonne.map((_, j) => !numerica[j] && righe.some((r) => cella(r, j).length > 28));
  // la prima colonna fa da gruppo se è testo corto e si ripete
  const gruppi = colonne.length > 1 && !numerica[0] && !lunga[0] && righe.some((r, i) => i > 0 && cella(r, 0) === cella(righe[i - 1]!, 0));
  const classe = (j: number) => [numerica[j] ? "n" : "", lunga[j] ? "lunga" : "corta"].filter(Boolean).join(" ");
  const th = document.createElement("tr");
  colonne.forEach((c, j) => { const e = document.createElement("th"); e.textContent = c; e.className = classe(j); th.append(e); });
  const testa = document.createElement("thead");
  testa.append(th);
  const corpo = document.createElement("tbody");
  righe.forEach((r, i) => {
    const tr = document.createElement("tr");
    const stesso = gruppi && i > 0 && cella(r, 0) === cella(righe[i - 1]!, 0);
    tr.className = [i === d.evidenzia ? "forte" : "", stesso ? "stesso" : "", gruppi && !stesso ? "gruppo" : ""].filter(Boolean).join(" ");
    r.forEach((v, j) => {
      const e = document.createElement("td");
      e.className = classe(j);
      e.textContent = j === 0 && stesso ? "" : v;
      tr.append(e);
    });
    corpo.append(tr);
  });
  t.append(testa, corpo);
  // senza testo lungo le colonne si dividono lo spazio, invece di stringersi tutte a sinistra
  t.classList.toggle("con-lunga", lunga.some(Boolean));
  t.classList.toggle("gruppi", gruppi);
  dove.append(t);
}

function nota(dove: HTMLElement, d: D) {
  const n = document.createElement("div");
  n.className = "nota";
  // a paragrafi; una riga tutta in **grassetto** diventa un'etichetta (se finisce con ":")
  // o un titoletto con il numero acceso ("**1. Prima e dopo**"); dentro il testo, solo **grassetto**
  for (const riga of String(d.testo ?? "").split("\n")) {
    const t = riga.trim();
    if (!t) { n.append(Object.assign(document.createElement("div"), { className: "vuota" })); continue; }
    const tutta = /^\*\*([^*]+)\*\*$/.exec(t);
    if (tutta) {
      const testo = tutta[1]!.trim();
      if (testo.endsWith(":")) { n.append(Object.assign(document.createElement("div"), { className: "etichetta", textContent: testo.slice(0, -1) })); continue; }
      const h = Object.assign(document.createElement("div"), { className: "titoletto" });
      const numero = /^(\d+)[.)]\s*(.*)$/.exec(testo);
      if (numero) h.append(Object.assign(document.createElement("span"), { className: "n", textContent: numero[1]!.padStart(2, "0") }), numero[2]!);
      else h.textContent = testo;
      n.append(h);
      continue;
    }
    const p = document.createElement("p");
    for (const [k, pezzo] of t.split(/\*\*/).entries()) {
      if (k % 2) p.append(Object.assign(document.createElement("b"), { textContent: pezzo })); else p.append(pezzo);
    }
    n.append(p);
  }
  dove.append(n);
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe = "", testo?: string) => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (testo !== undefined) e.textContent = testo;
  return e;
};

type Voce = { testo: string; stato: string; nota?: string };

/** Lista di cose da fare: un cerchio per stato; quelle cambiate dall'ultima volta si accendono. */
function compiti(dove: HTMLElement, d: D, prima?: D) {
  const voci = (d.voci as Voce[]) ?? [];
  const vecchie = new Map(((prima?.voci as Voce[]) ?? []).map((v) => [v.testo, v.stato]));
  const fatte = voci.filter((v) => v.stato === "fatto").length;
  const conto = el("div", "conto");
  conto.append(el("b", "", String(fatte)), ` di ${voci.length} fatte`);
  const barra = el("div", "filo");
  const pieno = el("i");
  barra.append(pieno);
  anima(700, 0, (p) => { pieno.style.width = `${(fatte / Math.max(1, voci.length)) * 100 * p}%`; });
  const ul = el("ul", "compiti");
  for (const v of voci) {
    const li = el("li", `stato-${v.stato}${prima && vecchie.get(v.testo) !== v.stato ? " cambiata" : ""}`);
    li.append(el("i"), el("span", "", v.testo));
    if (v.nota) li.append(el("small", "", v.nota));
    ul.append(li);
  }
  dove.append(conto, barra, ul);
}

type Evento = { quando: string; titolo: string; nota?: string; stato?: string };

/** Eventi in ordine su un filo verticale: l'ora a sinistra, il punto acceso su quello di adesso. */
function cronologia(dove: HTMLElement, d: D) {
  const ol = el("ol", "cronologia");
  for (const e of (d.eventi as Evento[]) ?? []) {
    const li = el("li", e.stato ?? "");
    const testo = el("div");
    testo.append(el("b", "", e.titolo));
    if (e.nota) testo.append(el("p", "", e.nota));
    li.append(el("span", "quando", e.quando), el("i"), testo);
    ol.append(li);
  }
  dove.append(ol);
}

const SEGMENTI = 40;
const orologio = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
};

/** Barra a segmenti con la percentuale, oppure un conto alla rovescia che scorre da solo. */
function progresso(dove: HTMLElement, d: D, ritardo = 0) {
  const grande = el("div", "numero");
  const valore = el("span", "valore");
  const unita = el("span", "unita");
  grande.append(valore, unita);
  const barra = el("div", "segmenti");
  const seg = Array.from({ length: SEGMENTI }, () => barra.appendChild(el("i")));
  const riempi = (q: number) => seg.forEach((s, i) => s.classList.toggle("pieno", i < Math.round(q * SEGMENTI)));
  dove.append(grande, barra);
  if (d.nota) dove.append(el("div", "piccola", String(d.nota)));

  const fine = Number(d.fine);
  if (fine) {
    const inizio = Number(d.inizio) || Date.now();
    const giro = () => {
      const resta = fine - Date.now();
      valore.textContent = orologio(resta);
      riempi(Math.max(0, resta) / Math.max(1, fine - inizio));
      dove.closest(".carta")?.classList.toggle("scaduto", resta <= 0);
      if (resta > 0 && dove.isConnected !== false) setTimeout(giro, 250);
    };
    // la carta entra nel DOM dopo: il primo giro lo fa subito, gli altri finché c'è
    valore.textContent = orologio(fine - Date.now());
    riempi(Math.max(0, fine - Date.now()) / Math.max(1, fine - inizio));
    setTimeout(function attendi() { if (dove.isConnected) giro(); else if (Date.now() < fine) setTimeout(attendi, 250); }, 50);
    return;
  }
  const v = Number(d.valore), tot = Number(d.totale) || 100;
  const q = Math.max(0, Math.min(1, v / tot));
  unita.textContent = tot === 100 && !d.unita ? "" : `${v.toLocaleString("it-IT")}${d.unita ? ` ${d.unita}` : ""} di ${tot.toLocaleString("it-IT")}${d.unita ? ` ${d.unita}` : ""}`;
  anima(900, ritardo, (p) => { valore.textContent = `${Math.round(q * 100 * p)}%`; riempi(q * p); });
}

function immagine(dove: HTMLElement, d: D) {
  dove.append(figura(d, false));
}

/** Un'immagine o un video con la sua didascalia e la fonte; un clic lo apre in grande. */
function figura(d: D, inGalleria: boolean, video = d.video === true): HTMLElement {
  const f = document.createElement("figure");
  f.className = inGalleria ? "media" : "media sola";
  const m = video ? document.createElement("video") : document.createElement("img");
  m.className = "immagine";
  if (m instanceof HTMLVideoElement) {
    // la pagina non suona mai: i video sono sempre senza audio
    m.muted = true; m.defaultMuted = true; m.autoplay = true; m.playsInline = true;
    m.loop = d.ciclo !== false;
  } else m.alt = String(d.didascalia ?? d.percorso ?? "");
  m.src = String(d.src ?? "");
  f.append(m);
  const fonte = d.link ? dominio(String(d.link)) : "";
  if (d.didascalia || fonte) {
    const c = document.createElement("figcaption");
    if (d.didascalia) { const t = document.createElement("span"); t.textContent = String(d.didascalia); c.append(t); }
    if (fonte) { const l = document.createElement("span"); l.className = "fonte"; l.textContent = fonte; l.title = String(d.link); c.append(l); }
    f.append(c);
  }
  f.addEventListener("click", () => lente(m, String(d.didascalia ?? ""), fonte));
  return f;
}

const dominio = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

function galleria(dove: HTMLElement, d: D) {
  const g = document.createElement("div");
  g.className = "galleria";
  const el = Array.isArray(d.elementi) ? (d.elementi as D[]) : [];
  if (typeof d.colonne === "number") g.style.gridTemplateColumns = `repeat(${d.colonne}, minmax(0, 1fr))`;
  for (const x of el) g.append(figura(x, true));
  dove.append(g);
}

/** In grande sopra la lavagna; un clic o Esc la chiude. */
function lente(m: HTMLImageElement | HTMLVideoElement, didascalia: string, fonte: string) {
  document.querySelector(".lente")?.remove();
  const l = document.createElement("div");
  l.className = "lente";
  const copia = m.cloneNode() as HTMLImageElement | HTMLVideoElement;
  if (copia instanceof HTMLVideoElement) { copia.muted = true; copia.autoplay = true; copia.loop = true; copia.playsInline = true; }
  if (m instanceof HTMLImageElement && m.currentSrc) copia.src = m.currentSrc;
  l.append(copia);
  if (didascalia || fonte) {
    const c = document.createElement("p");
    c.textContent = [didascalia, fonte].filter(Boolean).join("  ·  ");
    l.append(c);
  }
  const chiudi = () => { l.remove(); removeEventListener("keydown", tasto); };
  const tasto = (e: KeyboardEvent) => { if (e.key === "Escape") chiudi(); };
  l.addEventListener("click", chiudi);
  addEventListener("keydown", tasto);
  document.body.append(l);
}

/** Come la lavagna parla al server (il WebSocket dell'HUD): solo per usare la pagina dal vivo. */
let mandaAlServer: (m: object) => void = () => {};
export function impostaInvio(f: (m: object) => void) { mandaAlServer = f; }

/**
 * L'utente sta usando la pagina dal vivo: i tasti vanno lì finché non clicca fuori. Vale per la
 * vista, non per la carta, che si rifà a ogni azione dell'agente.
 */
let inUso = false;
const cartaViva = () => document.querySelector<HTMLElement>(".vivo");
addEventListener("pointerdown", (e) => { if (inUso && !cartaViva()?.contains(e.target as Node)) usaPagina(false); }, true);
addEventListener("keydown", (e) => {
  if (!inUso || !cartaViva() || e.key === "Escape" || e.isComposing) return;
  const mod = [e.ctrlKey && "Control", e.metaKey && "Meta", e.altKey && "Alt"].filter(Boolean) as string[];
  if (e.key.length === 1 && !mod.length) mandaAlServer({ t: "browser-usa", tipo: "testo", testo: e.key });
  else if (/^([A-Za-z0-9]|Enter|Backspace|Tab|Delete|Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/.test(e.key)) {
    if (e.shiftKey && e.key.length > 1) mod.push("Shift");
    mandaAlServer({ t: "browser-usa", tipo: "tasto", tasto: [...mod, e.key].join("+") });
  } else return;
  e.preventDefault();
  e.stopPropagation();
}, true);

const AIUTO = { libera: "clic per usarla", inUso: "la stai usando tu, clic fuori per lasciarla" };
function usaPagina(si: boolean) {
  inUso = si;
  const f = cartaViva();
  f?.classList.toggle("in-uso", si);
  const a = f?.querySelector(".aiuto");
  if (a) a.textContent = si ? AIUTO.inUso : AIUTO.libera;
}

/** L'ultimo fotogramma ricevuto: una carta rifatta (azione nuova) parte da lì, senza buchi. */
let fotogrammaVivo = "";

/**
 * La pagina del browser del capo mentre lavora dietro le quinte: un fotogramma ogni 0,7 s circa,
 * solo mentre la carta è sulla pagina e la finestra è visibile.
 */
function dalVivo(dove: HTMLElement, d: D) {
  const f = document.createElement("figure");
  f.className = "media sola vivo";
  const img = document.createElement("img");
  img.className = "immagine";
  img.alt = "";
  if (fotogrammaVivo) img.src = fotogrammaVivo;
  const barra = document.createElement("figcaption");
  const punto = document.createElement("i");
  const azione = document.createElement("span");
  azione.textContent = String(d.azione ?? "");
  const fonte = document.createElement("span");
  fonte.className = "fonte";
  const aiuto = document.createElement("span");
  aiuto.className = "aiuto";
  aiuto.textContent = inUso ? AIUTO.inUso : AIUTO.libera;
  f.classList.toggle("in-uso", inUso);
  barra.append(punto, azione, aiuto, fonte);
  f.append(img, barra);
  dove.append(f);
  // dal punto sulla carta al punto della pagina: la foto è contenuta, in alto al centro
  const inPagina = (e: MouseEvent) => {
    const r = img.getBoundingClientRect();
    const k = Math.min(r.width / (img.naturalWidth || 1), r.height / (img.naturalHeight || 1));
    const x = (e.clientX - r.left - (r.width - img.naturalWidth * k) / 2) / k, y = (e.clientY - r.top) / k;
    return x >= 0 && y >= 0 && x <= img.naturalWidth && y <= img.naturalHeight ? { x: Math.round(x), y: Math.round(y) } : null;
  };
  img.addEventListener("click", (e) => {
    if (!inUso) { usaPagina(true); return; } // il primo clic prende la pagina, non clicca
    const q = inPagina(e);
    if (q) mandaAlServer({ t: "browser-usa", tipo: "clic", ...q });
  });
  let rotella = { dx: 0, dy: 0, q: null as { x: number; y: number } | null }, inViaggio = false;
  img.addEventListener("wheel", (e) => {
    if (!inUso) return;
    e.preventDefault();
    rotella.dx += e.deltaX; rotella.dy += e.deltaY; rotella.q = inPagina(e) ?? rotella.q;
    if (inViaggio) return;
    inViaggio = true;
    setTimeout(() => {
      inViaggio = false;
      if (rotella.q) mandaAlServer({ t: "browser-usa", tipo: "rotella", ...rotella.q, dx: Math.round(rotella.dx), dy: Math.round(rotella.dy) });
      rotella = { dx: 0, dy: 0, q: null };
    }, 80);
  }, { passive: false });
  const nata = Date.now();
  let visto = false;
  const giro = async () => {
    if (!f.isConnected) { if (visto || Date.now() - nata > 5000) return; setTimeout(giro, 100); return; }
    visto = true;
    if (!document.hidden) {
      try {
        const r = await fetch(String(d.src ?? "/lavagna/dal-vivo"), { cache: "no-store" });
        if (r.ok) {
          const u = URL.createObjectURL(await r.blob());
          await new Promise((ok) => { img.onload = img.onerror = ok; img.src = u; });
          if (fotogrammaVivo && fotogrammaVivo !== u) URL.revokeObjectURL(fotogrammaVivo);
          fotogrammaVivo = u;
          const dove = decodeURIComponent(r.headers.get("x-indirizzo") ?? "");
          fonte.textContent = dominio(dove);
          fonte.title = dove;
        }
      } catch { /* il server si sta riavviando: si riprova */ }
    }
    setTimeout(giro, inUso ? 250 : 700);
  };
  giro();
}

function file(dove: HTMLElement, d: D) {
  const pre = document.createElement("pre");
  pre.className = "file";
  const accese = str(d.evidenzia);
  for (const r of String(d.contenuto ?? "").split("\n")) {
    const s = document.createElement("span");
    s.textContent = `${r}\n`;
    if (accese.some((a) => a && r.includes(a))) s.className = "forte";
    pre.append(s);
  }
  dove.append(pre);
}

/**
 * Html libero del capo: iframe sandbox senza allow-same-origin (origine nulla: niente accesso
 * all'HUD, ai cookie o al WebSocket di Jarvis) e CSP senza rete: solo i file che il capo gli ha
 * dato in `media` (le immagini e i video della cartella di lavoro, da /lavagna/media/).
 */
function html(dove: HTMLElement, d: D) {
  const f = document.createElement("iframe");
  f.className = "html";
  f.setAttribute("sandbox", "allow-scripts");
  f.setAttribute("referrerpolicy", "no-referrer");
  // un sito della cartella di lavoro: la pagina vera, con i suoi file (il server mette la CSP)
  if (typeof d.src === "string" && d.src.startsWith("/lavagna/sito/")) {
    f.classList.add("sito");
    f.src = d.src;
    dove.append(f);
    return;
  }
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: ${location.origin}/lavagna/media/; media-src ${location.origin}/lavagna/media/; font-src data:">
<base href="${location.origin}/">
<style>html,body{margin:0;height:100%;background:transparent;color:#E7E9EE;font:14px/1.45 system-ui,-apple-system,sans-serif}
:root{--accento:${ACCENTO};--tenue:${TENUE};--mono:${MONO}}</style>
<script>addEventListener("play",function(e){e.target.muted=true},true)</script></head><body>${String(d.html ?? "")}</body></html>`;
  dove.append(f);
}
