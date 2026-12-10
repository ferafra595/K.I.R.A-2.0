// Stato finto: il server fa girare l'HUD attraverso tutti gli stati, per provarlo.
import { invia, type Stato } from "./bus.ts";

const SCALETTA: { stato: Stato; etichetta?: string; secondi: number }[] = [
  { stato: "ascolto", secondi: 4 },
  { stato: "ragiona", secondi: 4 },
  { stato: "cerca", etichetta: "Jarvis sta cercando «fattura»…", secondi: 3.5 },
  { stato: "file", etichetta: "Jarvis sta modificando index.html…", secondi: 3.5 },
  { stato: "terminale", etichetta: "Jarvis sta eseguendo bun test…", secondi: 3.5 },
  { stato: "web", etichetta: "Jarvis sta navigando su example.com…", secondi: 4 },
  { stato: "permesso", etichetta: "Posso eseguire «rm -rf dist»?", secondi: 4 },
  { stato: "parla", secondi: 5 },
  { stato: "errore", etichetta: "L'agente non risponde", secondi: 4 },
  { stato: "riposo", secondi: 4 },
];

let timer: ReturnType<typeof setTimeout> | null = null;

export function demoAttiva() { return timer !== null; }

export function avviaDemo(i = 0) {
  const passo = SCALETTA[i % SCALETTA.length]!;
  invia({ t: "stato", stato: passo.stato, etichetta: passo.etichetta });
  timer = setTimeout(() => avviaDemo(i + 1), passo.secondi * 1000);
  if (i === 0) invia({ t: "demo", attiva: true });
}

export function fermaDemo() {
  if (timer) clearTimeout(timer);
  timer = null;
  invia({ t: "demo", attiva: false });
  invia({ t: "stato", stato: "riposo" });
}
