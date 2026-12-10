// Apre sul computer dell'utente un file o una cartella della cartella di lavoro: nel Finder
// (o nel gestore dei file) con il file selezionato, oppure con l'app predefinita.
// Lo fa Jarvis, non l'agente: solo dentro la cartella di lavoro, e mai programmi o script.
import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";

/** Estensioni che si possono aprire con l'app predefinita: documenti, niente eseguibili. */
const DOCUMENTI = new Set([
  ".md", ".txt", ".pdf", ".csv", ".json", ".yaml", ".yml", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg",
  ".mp3", ".wav", ".m4a", ".mp4", ".mov", ".docx", ".xlsx", ".pptx", ".odt", ".ods", ".rtf", ".log",
]);

export type Modo = "mostra" | "apri";

/** Controlla il percorso e restituisce il comando da lanciare (diviso per prova). */
export function comandoApri(cartella: string, percorso: string, modo: Modo, piattaforma = process.platform): { cmd: string[]; rel: string } {
  const base = realpathSync(cartella);
  // relativo alla cartella di lavoro, oppure assoluto (anche con ~): poi deve comunque stare dentro
  const p = percorso.startsWith("~/") ? resolve(homedir(), percorso.slice(2)) : isAbsolute(percorso) ? percorso : resolve(base, percorso);
  if (!existsSync(p)) throw new Error(`non trovo ${percorso} nella cartella di lavoro`);
  const vero = realpathSync(p);
  if (vero !== base && !vero.startsWith(base + sep)) throw new Error("posso aprire solo file e cartelle dentro la cartella di lavoro");
  const cartellaVera = statSync(vero).isDirectory();
  // con le barre normali anche su Windows: va detto all'agente e scritto nel registro
  const rel = relative(base, vero).split(sep).join("/") || ".";
  if (modo === "apri" && !cartellaVera && !DOCUMENTI.has(extname(vero).toLowerCase())) {
    throw new Error(`non apro ${rel} con un'app: non è un documento. Posso mostrarlo nel Finder (modo "mostra").`);
  }
  if (piattaforma === "darwin") {
    // una cartella con estensione (Foo.app, .bundle) per macOS è un programma: solo selezionata, mai lanciata
    if (cartellaVera && !extname(vero)) return { cmd: ["open", vero], rel };
    if (cartellaVera) return { cmd: ["open", "-R", vero], rel };
    return { cmd: modo === "mostra" ? ["open", "-R", vero] : ["open", vero], rel };
  }
  if (piattaforma === "win32") {
    return { cmd: cartellaVera || modo === "apri" ? ["explorer", vero] : ["explorer", `/select,${vero}`], rel };
  }
  // Linux: il gestore dei file non sa selezionare in modo standard, si apre la cartella
  return { cmd: ["xdg-open", cartellaVera || modo === "apri" ? vero : resolve(vero, "..")], rel };
}

export function apri(cartella: string, percorso: string, modo: Modo): string {
  const { cmd, rel } = comandoApri(cartella, percorso, modo);
  Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" });
  return modo === "mostra" ? `Aperto nel Finder: ${rel}` : `Aperto: ${rel}`;
}
