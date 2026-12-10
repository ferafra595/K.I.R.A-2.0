// Misura Whisper e Kokoro, e verifica Kokoro ritrascrivendolo con Whisper.
// Uso: bun server/prove/bench-voce.ts <cartella modelli> [voce kokoro...]
import { Kokoro, Whisper } from "../nativo/sherpa.ts";
import { leggiWav } from "../voce/audio.ts";
import { $ } from "bun";

const M = process.argv[2];
if (!M) { console.error("uso: bun server/prove/bench-voce.ts <cartella modelli> [voci...]"); process.exit(2); }
const voci = process.argv.slice(3);

for (const m of ["small", "turbo"]) {
  try {
    const t0 = performance.now();
    const w = await Whisper.crea(M, m, "it");
    const tc = performance.now();
    if (process.platform === "darwin") {
      await $`say -v Alice -o /tmp/jarvis-bench.wav --data-format=LEI16@16000 "Jarvis, apri Spotify e metti la mia playlist del mattino."`;
      const clip = leggiWav((await Bun.file("/tmp/jarvis-bench.wav").arrayBuffer()));
      const t1 = performance.now();
      const testo = await w.trascrivi(clip.samples, clip.rate);
      console.log(`whisper ${m}: carica ${((tc - t0) / 1000).toFixed(1)} s, ${(clip.samples.length / clip.rate).toFixed(1)} s di audio in ${((performance.now() - t1) / 1000).toFixed(2)} s -> ${testo}`);
    }
  } catch (e) { console.log(`whisper ${m}: ${e}`); }
}

if (voci.length) {
  const k = await Kokoro.crea(M, "it");
  const w = await Whisper.crea(M, "small", "it");
  for (const v of voci) {
    const t0 = performance.now();
    const a = await k.genera("Subito, signore. Ho aperto Spotify e la musica è partita.", v, 1.0);
    const dt = (performance.now() - t0) / 1000, dur = a.samples.length / a.rate;
    console.log(`kokoro ${v}: ${dt.toFixed(2)} s per ${dur.toFixed(2)} s di audio -> ${await w.trascrivi(a.samples, a.rate)}`);
  }
}
