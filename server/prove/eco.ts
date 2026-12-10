// Misura la cancellazione dell'eco di jarvis-audio (macOS): suona un WAV dagli altoparlanti mentre
// registra, e dice quanto forte arriva al microfono e cosa ci sente Whisper.
// Uso: [JARVIS_AEC=0] bun server/prove/eco.ts <jarvis-audio> <voce.wav> <cartella modelli>
// Confronto: con JARVIS_AEC=0 la stessa catena senza cancellazione.
import { leggiWav, ricampiona, aInt16 } from "../voce/audio.ts";
import { Whisper } from "../nativo/sherpa.ts";
const [bin, wav, modelli] = process.argv.slice(2);
const c = leggiWav(await Bun.file(wav!).arrayBuffer());
const pcm = aInt16(ricampiona(c.samples, c.rate, 24000));
const p = Bun.spawn([bin!], { stdin: "pipe", stdout: "pipe", stderr: "inherit", env: process.env });
const msg = (t: string, d: Uint8Array) => { const h = new Uint8Array(5); h[0] = t.charCodeAt(0); new DataView(h.buffer).setUint32(1, d.length, true); p.stdin.write(h); p.stdin.write(d); p.stdin.flush(); };
const frames: Int16Array[] = [];
let buf = new Uint8Array(0);
const { promise: ok, resolve: pronto } = Promise.withResolvers<void>();
(async () => { for await (const ch of p.stdout) {
  const n = new Uint8Array(buf.length + ch.length); n.set(buf); n.set(ch, buf.length); buf = n;
  while (buf.length >= 5) { const len = new DataView(buf.buffer, buf.byteOffset).getUint32(1, true); if (buf.length < 5 + len) break;
    const t = String.fromCharCode(buf[0]!); const d = buf.slice(5, 5 + len); buf = buf.slice(5 + len);
    if (t === "R") { console.log("pronto", new TextDecoder().decode(d)); pronto(); }
    if (t === "E") console.log("errore", new TextDecoder().decode(d));
    if (t === "A") frames.push(new Int16Array(d.buffer, d.byteOffset, d.length / 2).slice()); } } })();
await ok;
msg("M", new Uint8Array([1]));
await Bun.sleep(1000);
const prima = frames.length;
msg("P", new Uint8Array(pcm.buffer));
await Bun.sleep((pcm.length / 24000) * 1000 + 300);
const durante = frames.slice(prima);
const tutti = new Int16Array(durante.length * 512); durante.forEach((f, i) => tutti.set(f, i * 512));
let s = 0; for (const v of tutti) s += v * v; const rms = Math.sqrt(s / tutti.length) / 32768;
let s0 = 0; const silenzio = frames.slice(0, prima); for (const f of silenzio) for (const v of f) s0 += v * v;
console.log(`frame ${frames.length}; rumore di fondo ${(20 * Math.log10(Math.sqrt(s0 / (prima * 512)) / 32768 + 1e-9)).toFixed(1)} dB; durante la voce ${(20 * Math.log10(rms + 1e-9)).toFixed(1)} dB`);
const w = await Whisper.crea(modelli!, "small", "it");
const f32 = new Float32Array(tutti.length); for (let i = 0; i < tutti.length; i++) f32[i] = tutti[i]! / 32768;
console.log("whisper sente:", JSON.stringify(await w.trascrivi(f32)));
p.stdin.end(); process.exit(0);
