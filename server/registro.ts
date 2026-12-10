// Registro su file dell'app: nel guscio l'output del server non lo vede nessuno, così quando
// qualcosa va storto (una frase non sentita, un agente che non parte) si può guardare qui:
//   macOS: ~/Library/Application Support/jarvis/jarvis.log
// Solo nell'app (JARVIS_SIDECAR=1). Riparte da capo quando supera 2 MB.
import { appendFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { format } from "node:util";
import { datiApp } from "./config.ts";

if (process.env.JARVIS_SIDECAR === "1") {
  const file = join(datiApp(), "jarvis.log");
  try {
    mkdirSync(datiApp(), { recursive: true });
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 2_000_000) writeFileSync(file, "");
  } catch { /* niente registro: pazienza */ }
  const scrivi = (livello: string, args: unknown[]) => {
    try { appendFileSync(file, `${new Date().toISOString()} ${livello} ${format(...args)}\n`); } catch { /* pieno o sola lettura */ }
  };
  for (const [nome, livello] of [["log", "   "], ["warn", "AVV"], ["error", "ERR"]] as const) {
    const originale = console[nome].bind(console);
    console[nome] = (...args: unknown[]) => {
      // le righe "@@jarvis" sono il canale verso il guscio: non vanno nel registro
      if (!(typeof args[0] === "string" && args[0].startsWith("@@jarvis"))) scrivi(livello, args);
      originale(...args);
    };
  }
  scrivi("---", ["avvio"]);
  // un errore che ferma il server (all'avvio prima di tutto) finiva solo sullo stderr, che nell'app
  // non legge nessuno: il registro diceva "avvio" e basta
  process.on("uncaughtException", (e) => { scrivi("ERR", ["errore non gestito:", e]); process.exit(1); });
  process.on("unhandledRejection", (e) => { scrivi("ERR", ["promessa rifiutata non gestita:", e]); process.exit(1); });
  process.on("exit", (codice) => { if (codice !== 0) scrivi("ERR", [`il server esce con il codice ${codice}`]); });
}
