// Prova la voce: genera e suona una frase con il motore scelto.
// Uso: bun server/prove/voce.ts <sistema|kokoro> [cartella modelli] [testo]
import { DEFAULT } from "../config.ts";
import { impostaCartellaModelli } from "../modelli.ts";
import { Voce } from "../voce/index.ts";
import { altoparlante } from "../voce/altoparlante.ts";

const motore = (process.argv[2] ?? "sistema") as "sistema" | "kokoro";
impostaCartellaModelli(process.argv[3] ?? "");
const testo = process.argv[4] ?? "Buonasera, signore. Tutti i sistemi sono pronti. Le ricordo che oggi ha due riunioni.";
const t0 = performance.now();
const v = await Voce.crea({ ...DEFAULT, voce: motore }, process.argv[3] ?? "");
console.log(`voce: ${v.nome}${v.avviso ? ` (${v.avviso})` : ""}, pronta in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
altoparlante.on("inizio", () => console.log(`inizio suono dopo ${((performance.now() - t0) / 1000).toFixed(2)} s`));
const s = v.streaming();
const t1 = performance.now();
for (const pezzo of testo.match(/.{1,6}/g)!) s.aggiungi(pezzo);
await s.fine();
await new Promise<void>((r) => altoparlante.once("fine", () => r()));
console.log(`finito dopo ${((performance.now() - t1) / 1000).toFixed(1)} s`);
process.exit(0);
