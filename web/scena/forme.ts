// Forme dell'entità: ogni forma è un insieme di n punti (x, y, z) in [-1, 1].
// Convenzione del mock: y verso il basso (come sullo schermo); lo shader la ribalta.
// Portate dal mock (Orb.dc.html): sfera di Fibonacci, globo, icone rasterizzate da Canvas 2D.

export type NomeForma = "sfera" | "globo" | "terminale" | "documento" | "lente" | "domanda" | "logo" | "cervello" | "reticolo" | "nastro";

/** Le forme a riposo che si scelgono nelle Impostazioni (oltre al logo). */


export function sfera(n: number) {
  const o = new Float32Array(n * 3), g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = g * i;
    o[i * 3] = Math.cos(th) * r * 0.78;
    o[i * 3 + 1] = y * 0.78;
    o[i * 3 + 2] = Math.sin(th) * r * 0.78;
  }
  return o;
}

/** Meridiani e paralleli ogni 30 gradi. */
export function globo(n: number) {
  const o = new Float32Array(n * 3);
  let i = 0, guardia = 0;
  while (i < n && guardia < n * 60) {
    guardia++;
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2;
    const lat = (Math.asin(u) * 180) / Math.PI, lon = (th * 180) / Math.PI;
    const suLat = Math.abs(((lat + 90) % 30) - 15) > 13.4;
    const suLon = Math.abs((lon % 30) - 15) > 13.6;
    if (!suLat && !suLon) continue;
    const r = Math.sqrt(1 - u * u);
    o[i * 3] = Math.cos(th) * r * 0.8;
    o[i * 3 + 1] = u * 0.8;
    o[i * 3 + 2] = Math.sin(th) * r * 0.8;
    i++;
  }
  return o;
}

/**
 * Un cervello visto di tre quarti: due emisferi (ellissoidi schiacciati, con un solco in mezzo),
 * la superficie increspata dalle circonvoluzioni, e il cervelletto dietro in basso.
 */
export function cervello(n: number) {
  const o = new Float32Array(n * 3);
  const nCerv = Math.round(n * 0.09);
  // circonvoluzioni: un campo che ondeggia sulla superficie; i solchi (valori bassi) restano più vuoti
  const pieghe = (x: number, y: number, z: number) =>
    Math.sin(x * 9 + Math.sin(z * 6) * 1.6) * Math.cos(y * 10 + z * 4) + 0.6 * Math.sin(z * 14 + y * 5 + x * 3);
  let i = 0, guardia = 0;
  while (i < n && guardia++ < n * 30) {
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    const sx = Math.cos(th) * r, sy = u, sz = Math.sin(th) * r;
    let x: number, y: number, z: number;
    if (i < nCerv) {
      // cervelletto: piccolo, dietro e sotto, a strisce orizzontali
      if (Math.sin(sy * 26) < -0.2 && Math.random() < 0.7) continue;
      x = sx * 0.3; y = sy * 0.13 + 0.27; z = sz * 0.2 - 0.38;
    } else {
      const f = pieghe(sx, sy, sz);
      if (f < -0.45 && Math.random() < 0.8) continue; // il solco
      const k = 1 + 0.06 * f;
      const lato = i % 2 ? 1 : -1;
      // ogni emisfero è mezzo ellissoide: lungo (z), alto meno che largo dal davanti, piatto verso il centro
      x = lato * (0.04 + Math.abs(sx) * 0.4 * k);
      y = sy * 0.38 * k * (sy > 0 ? 0.85 : 1) - 0.02; // y verso il basso: sotto più piatto
      z = sz * 0.74 * k;
      // davanti più stretto e basso, dietro più pieno
      if (sz > 0.3) { x *= 1 - (sz - 0.3) * 0.25; y *= 1 - (sz - 0.3) * 0.2; }
      // lobi temporali: in basso ai lati
      if (sy > 0.25 && Math.abs(sz) < 0.6) x *= 1.08;
    }
    o[i * 3] = x; o[i * 3 + 1] = y; o[i * 3 + 2] = z;
    i++;
  }
  return o;
}

/** Una sfera fatta di maglie: gli spigoli di un icosaedro diviso, portati sulla sfera. */
export function reticolo(n: number) {
  const t = (1 + Math.sqrt(5)) / 2;
  const v0 = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const f0 = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const norm = (p: number[]) => { const l = Math.hypot(p[0]!, p[1]!, p[2]!); return p.map((c) => c / l); };
  let vert = v0.map(norm);
  let facce = f0;
  // una suddivisione: ogni triangolo in quattro
  const medi = new Map<string, number>();
  const medio = (a: number, b: number) => {
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (!medi.has(k)) { vert.push(norm(vert[a]!.map((c, j) => (c + vert[b]![j]!) / 2))); medi.set(k, vert.length - 1); }
    return medi.get(k)!;
  };
  facce = facce.flatMap(([a, b, c]) => { const ab = medio(a!, b!), bc = medio(b!, c!), ca = medio(c!, a!); return [[a!, ab, ca], [b!, bc, ab], [c!, ca, bc], [ab, bc, ca]]; });
  const spigoli = new Set<string>();
  for (const [a, b, c] of facce) for (const [x, y] of [[a!, b!], [b!, c!], [c!, a!]]) spigoli.add(x < y ? `${x}-${y}` : `${y}-${x}`);
  const lista = [...spigoli].map((k) => k.split("-").map(Number) as [number, number]);
  const o = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [a, b] = lista[i % lista.length]!;
    const f = Math.random();
    const p = norm(vert[a]!.map((c, j) => c * (1 - f) + vert[b]![j]! * f));
    // i vertici un po' più pieni: nodi luminosi
    const k = i % 9 === 0 ? 0 : 1;
    const q = k ? p : vert[a]!;
    o[i * 3] = q[0]! * 0.8; o[i * 3 + 1] = q[1]! * 0.8; o[i * 3 + 2] = q[2]! * 0.8;
  }
  return o;
}

/** Un nastro che gira su se stesso (mezzo giro, come un anello di Möbius), largo e ondulato. */
export function nastro(n: number) {
  const o = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const w = (Math.random() * 2 - 1) * 0.2;
    const R = 0.62 + 0.06 * Math.sin(a * 3);
    const tw = a / 2;
    const x = (R + w * Math.cos(tw)) * Math.cos(a);
    const y = w * Math.sin(tw) + 0.1 * Math.sin(a * 2);
    const z = (R + w * Math.cos(tw)) * Math.sin(a);
    // inclinato di 40 gradi verso chi guarda: si vede l'anello, non solo il bordo
    const c = Math.cos(0.7), sn = Math.sin(0.7);
    o[i * 3] = x;
    o[i * 3 + 1] = y * c - z * sn;
    o[i * 3 + 2] = y * sn + z * c;
  }
  return o;
}

type Disegno = (x: CanvasRenderingContext2D) => void;

function rr(x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, r: number) {
  x.beginPath();
  if (x.roundRect) x.roundRect(a, b, w, h, r); else x.rect(a, b, w, h);
}

/** Disegna su un canvas 160x160 e campiona n punti sui pixel accesi. Profondità finta in z. */
function raster(n: number, disegna: Disegno) {
  const S = 160, c = document.createElement("canvas");
  c.width = S; c.height = S;
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.strokeStyle = "#fff"; x.lineCap = "round"; x.lineJoin = "round";
  disegna(x);
  const d = x.getImageData(0, 0, S, S).data, px: number[] = [];
  for (let i = 0; i < S * S; i++) if (d[i * 4 + 3]! > 120) px.push(i);
  if (!px.length) return sfera(n); // immagine vuota o tutta trasparente
  const o = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const p = px[(Math.random() * px.length) | 0]!;
    o[k * 3] = ((p % S) / S * 2 - 1) * 0.82 + (Math.random() - 0.5) * 0.012;
    o[k * 3 + 1] = ((((p / S) | 0) / S) * 2 - 1) * 0.82;
    o[k * 3 + 2] = (Math.random() - 0.5) * 0.18;
  }
  return o;
}

/**
 * Il logo dell'utente fatto di punti (forma a riposo): l'immagine, centrata e senza deformarla,
 * campionata sui pixel accesi come le icone. Un SVG senza parti trasparenti diventa un quadrato.
 */
export function daImmagine(n: number, img: CanvasImageSource & { width: number; height: number }) {
  return raster(n, (x) => {
    const k = Math.min(150 / (img.width || 1), 150 / (img.height || 1));
    const w = img.width * k, h = img.height * k;
    x.drawImage(img, (160 - w) / 2, (160 - h) / 2, w, h);
  });
}

export function creaForme(n: number): Record<NomeForma, Float32Array> {
  return {
    sfera: sfera(n),
    globo: globo(n),
    terminale: raster(n, (x) => { x.lineWidth = 9; rr(x, 18, 32, 124, 96, 14); x.stroke(); x.font = "bold 58px monospace"; x.fillText(">_", 36, 104); }),
    documento: raster(n, (x) => { x.lineWidth = 9; rr(x, 38, 18, 84, 124, 10); x.stroke(); for (let k = 0; k < 4; k++) x.fillRect(56, 48 + k * 22, k === 3 ? 30 : 48, 8); }),
    lente: raster(n, (x) => { x.lineWidth = 13; x.beginPath(); x.arc(66, 66, 38, 0, Math.PI * 2); x.stroke(); x.lineWidth = 18; x.beginPath(); x.moveTo(96, 96); x.lineTo(134, 134); x.stroke(); }),
    domanda: raster(n, (x) => { x.font = "bold 150px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("?", 80, 86); }),
    logo: sfera(n), // finché l'utente non sceglie un logo
    cervello: cervello(n),
    reticolo: reticolo(n),
    nastro: nastro(n),
  };
}
