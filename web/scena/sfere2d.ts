// Sfere di punti leggere (Canvas 2D) per la configurazione guidata: stesse regole dell'HUD
// (colore sommato, rotazione lenta, punti di Fibonacci) senza WebGL, così ce ne stanno tante.
// Si disegnano solo quando la loro schermata è visibile.

type Modo = "nasce" | "pulita" | "densa" | "rada" | "riempie" | "onda" | "parla";
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/**
 * Quello che arriva da fuori: livello del download, volume del microfono, stato di Jarvis
 * (come nell'HUD) e livello della sua voce mentre parla (0..1, dall'analisi della frase).
 */
export const ingressi = { livello: 0, volume: 0, parlaUtente: false, parla: false, stato: "riposo", voce: 0 };

/** Gli stessi colori degli stati dell'HUD. */
const COLORI_STATO: Record<string, string> = {
  ascolto: "#5EEAD4", ragiona: "#A78BFA", cerca: "#60A5FA", terminale: "#60A5FA", file: "#60A5FA", web: "#60A5FA",
  permesso: "#FBBF24", parla: "#F1F3F7", errore: "#F87171",
};
/** Lo stato che si vede: mentre la voce suona è "parla", qualunque cosa dica il server. */
const statoVisto = () => (ingressi.parla ? "parla" : ingressi.stato);

interface Sfera { c: HTMLCanvasElement; x: CanvasRenderingContext2D; modo: Modo; base: number[]; ora: number[]; stati: boolean; p: number[][]; sparsi: number[][]; dpr: number }

function punti(n: number) {
  const o: number[][] = [], g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = g * i;
    o.push([Math.cos(th) * r, y, Math.sin(th) * r, Math.random()]);
  }
  return o;
}

const sfere: Sfera[] = [];
const NUMERO: Record<Modo, number> = { densa: 2600, rada: 700, pulita: 1500, riempie: 2400, onda: 1400, parla: 2600, nasce: 2400 };

/** Prende in carico un canvas con data-modo (e data-colore). Si può chiamare di nuovo per i canvas nuovi. */
export function aggancia(c: HTMLCanvasElement) {
  if (sfere.some((s) => s.c === c)) return;
  const modo = (c.dataset.modo ?? "pulita") as Modo, n = NUMERO[modo] ?? 1500;
  const dpr = Math.min(2, devicePixelRatio || 1);
  c.width = Math.round(c.clientWidth * dpr) || 300; c.height = Math.round(c.clientHeight * dpr) || 300;
  const base = rgb(c.dataset.colore ?? "#E2E8F0");
  sfere.push({ c, x: c.getContext("2d")!, modo, base, ora: [...base], stati: c.dataset.stati !== undefined, p: punti(n), dpr,
    sparsi: punti(n).map(() => [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3]) });
}

export function colore(c: HTMLCanvasElement, h: string) {
  const s = sfere.find((x) => x.c === c);
  if (s) s.base = rgb(h);
}

let volumeLisciato = 0;
let voceLisciata = 0;
let nascitaDa = 0;
/** La sfera iniziale riparte dai punti sparsi (quando si torna alla prima schermata). */
export function rinasci() { nascitaDa = performance.now(); }

function disegna(t: number) {
  volumeLisciato += (ingressi.volume - volumeLisciato) * 0.25;
  voceLisciata += (ingressi.voce - voceLisciata) * 0.35;
  const stato = statoVisto();
  for (const s of sfere) {
    if (!s.c.closest(".passo.attivo")) continue;
    const { x, c, p, dpr } = s, W = c.width, H = c.height, cx = W / 2, cy = H / 2;
    // colore: quello dello stato (se la sfera segue gli stati), cambiato piano come nell'HUD
    const meta = s.stati && COLORI_STATO[stato] ? rgb(COLORI_STATO[stato]!) : s.base;
    for (let k = 0; k < 3; k++) s.ora[k]! += (meta[k]! - s.ora[k]!) * 0.06;
    const col = s.ora.map(Math.round).join(",");
    x.clearRect(0, 0, W, H);
    x.globalCompositeOperation = "lighter";
    if (s.modo === "onda") {
      // l'onda segue chi parla: l'utente (volume del microfono), Jarvis (la sua voce), o lo stato
      let amp: number, vel = 0.004, fitta = 9;
      if (stato === "parla") amp = 0.1 + Math.min(1, voceLisciata * 1.4) * 0.9;
      else if (stato === "ragiona") { amp = 0.22 + 0.06 * Math.sin(t * 0.002); vel = 0.0016; fitta = 4; }
      else if (COLORI_STATO[stato] === "#60A5FA") { amp = 0.3; vel = 0.009; fitta = 14; }
      else if (stato === "permesso") amp = 0.18 + 0.14 * (0.5 + 0.5 * Math.sin(t * 0.005));
      else amp = 0.08 + Math.min(1, volumeLisciato * 1.6) * 0.92;
      for (let i = 0; i < p.length; i++) {
        const u = p[i]![3]!, xx = (i / p.length) * 2 - 1;
        const env = Math.exp(-xx * xx * 3) * amp * (0.35 + 0.65 * Math.abs(Math.sin(t * vel + xx * fitta) * Math.sin(t * vel * 0.52 + xx * 4)));
        const yy = (u - 0.5) * 2 * env;
        x.fillStyle = `rgba(${col},${0.35 + 0.5 * (1 - Math.abs(yy))})`;
        x.fillRect(cx + xx * W * 0.45, cy + yy * H * 0.42, 1.6 * dpr, 1.6 * dpr);
      }
      continue;
    }
    const R = Math.min(W, H) * 0.4, rot = t * 0.00018;
    let sparsi = 0, puls = 0;
    if (s.modo === "nasce") sparsi = Math.max(0, 1 - (t - nascitaDa) / 2200) ** 2;
    // parla: la sfera si gonfia con la voce vera di Jarvis (livello della frase, non un'animazione finta)
    if (s.modo === "parla") puls = 0.16 * voceLisciata;
    const ca = Math.cos(rot), sa = Math.sin(rot), ct = Math.cos(0.32), st = Math.sin(0.32);
    const vis = ingressi.livello;
    for (let i = 0; i < p.length; i++) {
      const [px, py, pz, u] = p[i] as [number, number, number, number];
      // download: la sfera si riempie dal basso, la superficie è più accesa
      const liv = (1 - py) / 2;
      if (s.modo === "riempie" && liv > vis) continue;
      let X = px, Y = py, Z = pz;
      if (sparsi) { const q = s.sparsi[i]!; X += (q[0]! - X) * sparsi; Y += (q[1]! - Y) * sparsi; Z += (q[2]! - Z) * sparsi; }
      const k = 1 + puls * Math.sin(u * 40 + t * 0.01);
      const x1 = X * ca + Z * sa, z1 = -X * sa + Z * ca, y1 = Y * ct - z1 * st, z2 = Y * st + z1 * ct;
      const a = 0.18 + 0.55 * (z2 + 1) / 2;
      const nuovo = s.modo === "riempie" && vis < 1 && liv > vis - 0.035;
      x.fillStyle = nuovo ? `rgba(94,234,212,${a + 0.3})` : `rgba(${col},${a})`;
      const sz = (s.modo === "rada" ? 1.6 : 1.1) * dpr * (nuovo ? 1.6 : 1);
      x.fillRect(cx + x1 * R * k - sz / 2, cy + y1 * R * k - sz / 2, sz, sz);
    }
  }
  requestAnimationFrame(disegna);
}
requestAnimationFrame(disegna);
