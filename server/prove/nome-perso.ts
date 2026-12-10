// Prova del nome perso: quante volte Whisper perde "Jarvis" all'inizio di un comando corto,
// e quante volte trascrivere di nuovo solo il primo pezzo lo ritrova (senza trovarlo in frasi
// che non lo hanno). Solo macOS (voce Alice di say).
// Uso: bun server/prove/nome-perso.ts <cartella modelli> [modello whisper]
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { Whisper } from "../nativo/sherpa.ts";
import { trovaNome } from "../orecchie/nome.ts";
import { leggiWav, ricampiona } from "../voce/audio.ts";
const M = process.argv[2];
if (!M) { console.error("uso: bun server/prove/nome-perso.ts <cartella modelli> [turbo]"); process.exit(2); }
const FRASI = ["Jarvis, schermo intero.", "Jarvis, riduciti.", "Jarvis, pulisci lo schermo.", "Jarvis, spegni il microfono.", "Jarvis, chiuditi.", "Jarvis, apri le impostazioni.", "Jarvis, che ore sono?", "Jarvis, fai il punto."];
const NO = ["Schermo intero.", "Ho parlato con Marco del preventivo.", "Andiamo a mangiare?", "Chiudi la porta.", "Giada, vieni qui.", "Ciao a tutti.", "Domani piove.", "Davvero?"];
async function dici(t: string, v: string) { const f = join(tmpdir(), "jarvis-nome-perso.wav"); await $`say -v ${v} -o ${f} --data-format=LEI16@16000 ${t}`.quiet(); const c = leggiWav(await Bun.file(f).arrayBuffer()); return ricampiona(c.samples, c.rate, 16000); }
function prepara(s: Float32Array, snr: number) {
  const rms = Math.sqrt(s.reduce((t, x) => t + x * x, 0) / s.length);
  const pre = 4800, out = new Float32Array(s.length + pre + 4800); out.set(s, pre);
  const sig = rms / 10 ** (snr / 20);
  for (let i = 0; i < out.length; i++) out[i] = out[i]! + Math.sqrt(-2 * Math.log(Math.random() || 1e-9)) * Math.cos(2 * Math.PI * Math.random()) * sig;
  return out;
}
const w = await Whisper.crea(M, process.argv[3] ?? "turbo", "it");
for (const dur of [0.9, 1.2]) {
  let salvati = 0, persi = 0, falsi = 0, extraMs = 0, n = 0;
  const esempi: string[] = [];
  for (const snr of [20, 10]) for (const [lista, ilNome] of [[FRASI, true], [NO, false]] as const) for (const fr of lista) for (let k = 0; k < 2; k++) {
    const a = prepara(await dici(fr, "Alice"), snr);
    const t = await w.trascrivi(a, 16000);
    if (trovaNome(t, "Jarvis").trovato) continue;
    const t0 = performance.now();
    const testa = await w.trascrivi(a.subarray(0, Math.round((0.3 + dur) * 16000)), 16000);
    extraMs += performance.now() - t0; n++;
    const trovato = trovaNome(testa, "Jarvis").trovato;
    if (ilNome) { if (trovato) salvati++; else { persi++; esempi.push(`${t} / ${testa}`); } }
    else if (trovato) { falsi++; esempi.push(`FALSO ${fr} -> ${testa}`); }
  }
  console.log(`testa ${dur}s: salvati ${salvati}, ancora persi ${persi}, falsi ${falsi}, in media ${Math.round(extraMs / Math.max(1, n))} ms in più (${n} volte)\n  ${esempi.slice(0, 6).join("\n  ")}`);
}
