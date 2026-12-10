// Audio con cancellazione dell'eco (solo macOS): il processo jarvis-audio (Swift, voice processing
// del sistema) fa sia il microfono sia l'altoparlante, così il sistema sa cosa togliere dal microfono.
// Se manca o non parte, microfono e altoparlante tornano a PvRecorder e PvSpeaker.
//
// Dove sta il programma:
//   app:      JARVIS_NATIVO/jarvis-audio (compilato da `bun run sidecar`)
//   sviluppo: server/nativo/mac/.build/jarvis-audio, compilato qui con swiftc se manca o è vecchio
// JARVIS_AEC=0 lo spegne.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";

type Eventi = { pcm: [Int16Array]; pronto: [string]; morto: [string] };

const SORGENTE = join(import.meta.dir, "mac", "jarvis-audio.swift");

function trovaProgramma(): string | null {
  if (process.platform !== "darwin" || process.env.JARVIS_AEC === "0") return null;
  if (process.env.JARVIS_NATIVO) {
    const p = join(process.env.JARVIS_NATIVO, "jarvis-audio");
    if (existsSync(p)) return p;
  }
  if (!existsSync(SORGENTE)) return null; // eseguibile compilato senza risorse
  const dir = join(import.meta.dir, "mac", ".build");
  const p = join(dir, "jarvis-audio");
  if (existsSync(p) && statSync(p).mtimeMs >= statSync(SORGENTE).mtimeMs) return p;
  mkdirSync(dir, { recursive: true });
  const r = Bun.spawnSync(["swiftc", "-O", SORGENTE, "-o", p], { stderr: "pipe" });
  if (r.exitCode !== 0) { console.error(`voceio: swiftc fallito, resto su PvRecorder/PvSpeaker\n${r.stderr.toString().slice(0, 400)}`); return null; }
  return p;
}

export class VoceIO extends EventEmitter<Eventi> {
  private proc: ReturnType<typeof Bun.spawn> | null = null;
  private resto = new Uint8Array(0);
  attivo = false;

  constructor(private programma: string) { super(); }

  avvia() {
    const proc = Bun.spawn([this.programma], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
    this.proc = proc;
    this.attivo = true;
    void this.leggi(proc.stdout as ReadableStream<Uint8Array>);
    void proc.exited.then((c) => {
      if (this.proc !== proc) return;
      this.attivo = false;
      this.proc = null;
      this.emit("morto", `jarvis-audio terminato (${c})`);
    });
  }

  private async leggi(s: ReadableStream<Uint8Array>) {
    for await (const pezzo of s) {
      const b = new Uint8Array(this.resto.length + pezzo.length);
      b.set(this.resto); b.set(pezzo, this.resto.length);
      let i = 0;
      while (b.length - i >= 5) {
        const n = new DataView(b.buffer, b.byteOffset + i + 1, 4).getUint32(0, true);
        if (b.length - i - 5 < n) break;
        const tipo = String.fromCharCode(b[i]!);
        const dati = b.slice(i + 5, i + 5 + n);
        i += 5 + n;
        if (tipo === "A") this.emit("pcm", new Int16Array(dati.buffer, 0, dati.length >> 1));
        else if (tipo === "R") {
          const t = new TextDecoder().decode(dati);
          try { const u = Number(JSON.parse(t).uscita); if (u >= 0 && u < 1) this.latenza = u; } catch {}
          this.emit("pronto", t);
        }
        else if (tipo === "E") console.error(`jarvis-audio: ${new TextDecoder().decode(dati)}`);
      }
      this.resto = b.slice(i);
    }
  }

  private manda(tipo: string, dati: Uint8Array = new Uint8Array(0)) {
    const stdin = this.proc?.stdin;
    if (!stdin || typeof stdin === "number") return;
    const testa = new Uint8Array(5);
    testa[0] = tipo.charCodeAt(0);
    new DataView(testa.buffer).setUint32(1, dati.length, true);
    stdin.write(testa);
    if (dati.length) stdin.write(dati);
    stdin.flush();
  }

  mic(acceso: boolean) { this.manda("M", new Uint8Array([acceso ? 1 : 0])); }
  /** PCM Int16 mono a 24 kHz: va in coda dopo quello già mandato. */
  /** Secondi tra la scrittura e l'altoparlante (dal sistema; 0 finché non si sa). */
  latenza = 0;
  suona(pcm: Int16Array) { this.manda("P", new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)); }
  zitto() { this.manda("S"); }
}

let istanza: VoceIO | null | undefined;

/** L'audio con cancellazione dell'eco, se c'è su questa piattaforma; altrimenti null. */
export function voceIO(): VoceIO | null {
  if (istanza !== undefined) return istanza?.attivo ? istanza : null;
  const p = trovaProgramma();
  if (!p) return (istanza = null);
  istanza = new VoceIO(p);
  istanza.avvia();
  istanza.on("morto", (m) => console.error(`voceio: ${m}; torno a PvRecorder/PvSpeaker`));
  return istanza;
}
