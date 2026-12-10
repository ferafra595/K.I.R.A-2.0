// Genera le icone originali di Jarvis: una sfera di punti (spirale di Fibonacci).
// Uso: bun scripts/icone.ts  ->  icona-1024.png (app) e src-tauri/icons/tray.png (barra dei menu)
import { deflateSync } from "node:zlib";

function crc32(buf: Uint8Array) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]!) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function png(w: number, h: number, rgba: Uint8Array) {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const chunk = (tipo: string, dati: Uint8Array) => {
    const out = new Uint8Array(12 + dati.length), dv = new DataView(out.buffer);
    dv.setUint32(0, dati.length);
    out.set(new TextEncoder().encode(tipo), 4);
    out.set(dati, 8);
    dv.setUint32(8 + dati.length, crc32(out.subarray(4, 8 + dati.length)));
    return out;
  };
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  const parti = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  return Buffer.concat(parti);
}

function disegna(S: number, opz: { sfondo: boolean; punti: number; colore: [number, number, number]; raggioPunto: number }) {
  const img = new Float32Array(S * S * 4);
  if (opz.sfondo) {
    // quadrato arrotondato scuro, stile icone macOS (margine ~10%)
    const m = S * 0.1, r = S * 0.18;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = Math.max(m + r - x, 0, x - (S - m - r)), dy = Math.max(m + r - y, 0, y - (S - m - r));
      const d = Math.hypot(dx, dy) - r;
      const a = Math.max(0, Math.min(1, 0.5 - d));
      const i = (y * S + x) * 4;
      img[i] = 7 * a; img[i + 1] = 8 * a; img[i + 2] = 10 * a; img[i + 3] = a;
    }
  }
  const n = opz.punti, g = Math.PI * (3 - Math.sqrt(5)), R = S * (opz.sfondo ? 0.3 : 0.44), c = S / 2;
  const tilt = 0.32, ct = Math.cos(tilt), st = Math.sin(tilt);
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), th = g * i;
    const x = Math.cos(th) * r, z = Math.sin(th) * r;
    const ry = y * ct - z * st, rz = y * st + z * ct;
    const depth = (rz + 1) / 2;
    if (!opz.sfondo && depth < 0.45) continue; // tray: solo l'emisfero davanti, più leggibile
    const px = c + x * R, py = c + ry * R, pr = opz.raggioPunto * (0.6 + depth * 0.6);
    const alpha = opz.sfondo ? 0.25 + depth * 0.75 : 1;
    for (let yy = Math.floor(py - pr - 1); yy <= py + pr + 1; yy++) for (let xx = Math.floor(px - pr - 1); xx <= px + pr + 1; xx++) {
      if (xx < 0 || yy < 0 || xx >= S || yy >= S) continue;
      const cov = Math.max(0, Math.min(1, pr + 0.5 - Math.hypot(xx + 0.5 - px, yy + 0.5 - py))) * alpha;
      const j = (yy * S + xx) * 4;
      for (let k = 0; k < 3; k++) img[j + k] = img[j + k]! * (1 - cov) + opz.colore[k]! * cov;
      img[j + 3] = Math.min(1, img[j + 3]! + cov);
    }
  }
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const a = img[i * 4 + 3]!;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(a > 0 ? Math.min(255, img[i * 4 + k]! / (opz.sfondo ? 1 : 1)) : 0);
    out[i * 4 + 3] = Math.round(a * 255);
  }
  return out;
}

const dir = new URL("..", import.meta.url).pathname;
await Bun.write(dir + "icona-1024.png", png(1024, 1024, disegna(1024, { sfondo: true, punti: 420, colore: [94, 234, 212], raggioPunto: 9 })));
// icona "template" per la barra dei menu: nera con trasparenza, macOS la colora da sé
await Bun.write(dir + "src-tauri/icons/tray.png", png(44, 44, disegna(44, { sfondo: false, punti: 90, colore: [0, 0, 0], raggioPunto: 1.5 })));
console.log("icone scritte");
