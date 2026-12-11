// Microfono nel server (mai nella pagina). Su macOS con jarvis-audio (cancellazione dell'eco
// del sistema), altrove o se non parte con PvRecorder in un Worker. Manda il volume all'HUD
// e rende disponibili i frame PCM (16 kHz, 512 campioni) per VAD e Whisper.
import { EventEmitter } from "node:events";
import { invia } from "../bus.ts";
import { voceIO, type VoceIO } from "../nativo/voceio.ts";

const MOTORE = "pvrecorder";

/** rms -> 0..1 su scala in dB: -55 dB (silenzio) = 0, -15 dB (voce vicina) = 1. */
export function volumeDaRms(rms: number) {
  const db = 20 * Math.log10(Math.max(rms, 1e-6));
  return Math.max(0, Math.min(1, (db + 55) / 40));
}

type Eventi = { pcm: [Int16Array] };
export const audio = new EventEmitter<Eventi>();

let worker: Worker | null = null;
let flag: Int32Array | null = null;
let dispositivo = "";
let frames = 0;
let ultimoFrame = 0;
let picco = 0;
let diagnostica: ReturnType<typeof setInterval> | null = null;

function avviaDiagnostica() {
  if (diagnostica) return;
  diagnostica = setInterval(() => {
    if (!ultimo) return;
    console.log(`microfono: diagnostica frame=${frames}, ultimo=${ultimoFrame ? Date.now() - ultimoFrame : -1}ms, picco=${picco.toFixed(5)}, dispositivo=${dispositivo || "non rilevato"}`);
    frames = 0; picco = 0;
  }, 15000);
  diagnostica.unref?.();
}


function avviaWorker() {
  const sab = new SharedArrayBuffer(4);
  flag = new Int32Array(sab);
  // Nell'eseguibile compilato il worker è un entrypoint a parte, con il percorso relativo a server/.
  worker = new Worker(Bun.isStandaloneExecutable ? new URL("./orecchie/microfono-worker.ts", import.meta.url).href : new URL("./microfono-worker.ts", import.meta.url).href);
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data;
    switch (m.t) {
      case "frame":
        frames++; ultimoFrame = Date.now(); picco = Math.max(picco, m.rms);
        audio.emit("pcm", m.pcm);
        invia({ t: "volume", v: volumeDaRms(m.rms) });
        break;
      case "acceso":
        dispositivo = m.dispositivo;
        console.log(`microfono: acceso (${m.dispositivo}, ${m.rate} Hz, ${MOTORE})`);
        invia({ t: "mic", acceso: true, motore: MOTORE });
        break;
      case "spento":
        console.log("microfono: spento");
        invia({ t: "mic", acceso: false, motore: MOTORE });
        invia({ t: "volume", v: 0 });
        break;
      case "errore":
        console.error(`microfono: ${m.errore}`);
        invia({ t: "mic", acceso: false, motore: MOTORE, errore: m.errore });
        break;
    }
  };
  worker.onerror = (e) => {
    console.error("microfono: worker", e.message);
    worker?.terminate(); worker = null; flag = null;
    invia({ t: "mic", acceso: false, motore: MOTORE, errore: e.message });
  };
  worker.postMessage({ flag: sab });
}

let io: VoceIO | null = null;
let ultimo = false;

function frameIo(pcm: Int16Array) {
  let somma = 0;
  for (let i = 0; i < pcm.length; i++) somma += pcm[i]! * pcm[i]!;
  audio.emit("pcm", pcm);
  invia({ t: "volume", v: volumeDaRms(Math.sqrt(somma / pcm.length) / 32768) });
}

export function microfono(acceso: boolean) {
  ultimo = acceso;
  console.log(`microfono: richiesta ${acceso ? "accensione" : "spegnimento"}`);
  if (acceso) avviaDiagnostica();
  if (!worker && !io) {
    io = voceIO();
    if (io) {
      io.on("pcm", frameIo);
      io.on("pronto", (info) => console.log(`microfono: voice processing con cancellazione dell'eco ${info}`));
      io.on("morto", () => { io = null; microfono(ultimo); }); // si torna a PvRecorder
    }
  }
  if (io) {
    io.mic(acceso);
    invia({ t: "mic", acceso, motore: "voiceprocessing" });
    if (!acceso) invia({ t: "volume", v: 0 });
    return;
  }
  if (!worker && !acceso) { invia({ t: "mic", acceso: false, motore: MOTORE }); return; }
  if (!worker) {
    try { avviaWorker(); } catch (e) {
      worker = null; flag = null;
      const errore = String(e);
      console.error("microfono:", errore);
      invia({ t: "mic", acceso: false, motore: MOTORE, errore });
      return;
    }
  }
  if (!flag) return;
  Atomics.store(flag, 0, acceso ? 1 : 0);
  Atomics.notify(flag!, 0);
}

export function dispositivoMic() { return dispositivo; }
