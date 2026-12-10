// Prova ACP minima: avvia l'agente, apre una sessione nella cartella data, manda "ciao"
// e stampa lo streaming.  Uso: bun server/prove/acp.ts <claude|codex> <cartella> [--secondo]
// --secondo manda un altro messaggio nella stessa sessione e misura la latenza a caldo.
import { conAgente } from "../acp.ts";
import { ambientePulito, type Cervello } from "../agenti.ts";

const cervello = (process.argv[2] ?? "claude") as Cervello;
const cartella = process.argv[3];
if (!cartella || !["claude", "codex"].includes(cervello)) {
  console.error("uso: bun server/prove/acp.ts <claude|codex> <cartella>");
  process.exit(2);
}

const { tolte } = ambientePulito();
console.log(`[prova] cervello: ${cervello}`);
console.log(`[prova] variabili tolte dall'ambiente del figlio: ${tolte.length ? tolte.join(", ") : "nessuna"}`);

const t0 = performance.now();
let primo = 0;
let inizioTurno = t0;
const scrivi = (s: string) => process.stdout.write(s);

const testo = await conAgente(
  {
    cervello,
    cartella,
    log: (r) => console.error(`[agente] ${r}`),
    aggiornamento: (u) => {
      switch (u.sessionUpdate) {
        case "agent_message_chunk":
          if (u.content.type === "text") {
            if (!primo) { primo = performance.now(); scrivi(`[prova] primo testo dopo ${((primo - inizioTurno) / 1000).toFixed(1)} s\n> `); }
            scrivi(u.content.text);
          }
          break;
        case "agent_thought_chunk": break;
        case "tool_call": console.log(`\n[strumento] ${u.kind ?? ""} ${u.title}`); break;
        default: console.log(`\n[aggiornamento] ${u.sessionUpdate}`);
      }
    },
  },
  async ({ prompt }) => {
    const risposta = await prompt("ciao");
    if (!process.argv.includes("--secondo")) return risposta;
    // seconda frase a sessione già aperta: è la latenza che conta per la voce
    console.log("\n[prova] secondo messaggio, sessione già aperta");
    const t1 = performance.now();
    inizioTurno = t1;
    primo = 0;
    const r2 = await prompt("rispondi solo: ok");
    console.log(`\n[prova] secondo messaggio: ${((performance.now() - t1) / 1000).toFixed(1)} s in tutto`);
    return risposta + r2;
  },
);

console.log(`\n[prova] fine in ${((performance.now() - t0) / 1000).toFixed(1)} s, ${testo.length} caratteri`);
process.exit(0);
