// Prova le orecchie con un file WAV (16 kHz) passato a pezzi da 512 come il microfono.
// Uso: bun server/prove/orecchie.ts <cartella modelli> <file.wav> [nome]
import { impostaCartellaModelli } from "../modelli.ts";
import { Orecchie } from "../orecchie/index.ts";
import { trovaNome } from "../orecchie/nome.ts";
import { leggiWav, ricampiona } from "../voce/audio.ts";

const [M, file, nome = "Jarvis"] = process.argv.slice(2);
if (!M || !file) { console.error("uso: bun server/prove/orecchie.ts <cartella modelli> <file.wav> [nome]"); process.exit(2); }
impostaCartellaModelli(M);
const o = new Orecchie("small", "it");
if (!(await o.avvia())) { console.error("mancano i modelli:", o.mancanti()); process.exit(1); }
const clip = leggiWav(await Bun.file(file).arrayBuffer());
const s = ricampiona(clip.samples, clip.rate, 16000);
let fineAudio = 0;
o.on("voce", (v) => console.log(`${(performance.now() / 1000).toFixed(2)}s voce ${v ? "inizia" : "finisce"}`));
o.on("sentito", (x) => {
  const n = trovaNome(x.testo, nome);
  console.log(`sentito "${x.testo}" (${x.durata.toFixed(1)} s, whisper ${x.ms} ms, ${((performance.now() - fineAudio) / 1000).toFixed(2)} s dopo la fine del parlato) -> ${n.trovato ? `COMANDO: "${n.comando}"` : "niente nome"}`);
});
// in tempo reale, come il microfono
for (let i = 0; i < s.length; i += 512) {
  o.ascolta(s.subarray(i, i + 512));
  await Bun.sleep(32);
}
fineAudio = performance.now();
for (let i = 0; i < 16000 * 1.5; i += 512) { o.ascolta(new Float32Array(512)); await Bun.sleep(32); }
await Bun.sleep(3000);
process.exit(0);
