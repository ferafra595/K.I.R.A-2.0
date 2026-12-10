// Voce Qwen3-TTS (Alibaba Qwen, Apache-2.0), in streaming. Due modelli:
//   "voci": le voci preimpostate (Aiden, Serena...).
//   "create": il maggiordomo e l'assistente. Sono voci inventate da una descrizione (VoiceDesign) una
//   volta sola, salvate in riferimenti/; il modello Base le rifà sempre uguali partendo da lì. È il flusso
//   che Qwen consiglia per un personaggio con una voce costante: la voce descritta, generata a ogni frase,
//   cambia da una frase all'altra. Si parte solo dai nostri riferimenti, mai da voci caricate dall'utente.
// Gira in Python: Jarvis installa con uv un Python tutto suo in .jarvis/modelli/qwen (niente di sistema)
// e tiene acceso un processo (qwen.py) con il modello caricato.
//   Mac con Apple Silicon: MLX, streaming vero (primo pezzo in ~0,3 s).
//   Linux, Windows, Mac Intel: PyTorch; in tempo reale con una scheda NVIDIA, lento sul solo processore.
// Si installa solo dal clic nelle Impostazioni, come gli altri modelli.
import { $ } from "bun";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Clip } from "./audio.ts";

export type TipoQwen = "voci" | "create";

/** Voci preimpostate del modello "voci" (CustomVoice). Parlano tutte italiano, con il loro accento. */
export const VOCI_QWEN = ["Aiden", "Dylan", "Eric", "Ryan", "Serena", "Vivian", "Uncle_Fu", "Ono_Anna", "Sohee"] as const;

/**
 * Le voci del modello "create". Sono nate dal modello VoiceDesign con queste descrizioni (voci inventate,
 * non copie di qualcuno), dicendo `TESTO_RIFERIMENTO`; l'audio sta in riferimenti/<voce>.wav.
 */
export const VOCI_CREATE_QWEN = { maggiordomo: "Maggiordomo", assistente: "Assistente" } as const;
export type VoceCreata = keyof typeof VOCI_CREATE_QWEN;
export const DESCRIZIONI_ORIGINE: Record<VoceCreata, string> = {
  maggiordomo: "Voce maschile italiana adulta, calda e profonda, tono calmo e cortese da maggiordomo, accento italiano neutro.",
  assistente: "Voce femminile italiana giovane, chiara e sicura, tono professionale e cordiale, accento italiano neutro.",
};
export const TESTO_RIFERIMENTO = "Buonasera, signore. Ho finito il lavoro sul sito della pizzeria: vuole che lo apra?";
export const voceCreata = (v: string): v is VoceCreata => v in VOCI_CREATE_QWEN;

/** Il file di riferimento di una voce creata: nelle risorse dell'app o accanto a questo file. */
export function riferimento(v: VoceCreata) {
  const r = process.env.JARVIS_RISORSE && join(process.env.JARVIS_RISORSE, "riferimenti", `${v}.wav`);
  return r && existsSync(r) ? r : join(import.meta.dir, "riferimenti", `${v}.wav`);
}

const UV = "0.13.13";
const PACCHETTI = { mlx: ["mlx-audio==0.6.10"], torch: ["qwen-tts==0.1.1"] };
const REPO: Record<"mlx" | "torch", Record<TipoQwen, string>> = {
  mlx: { voci: "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit", create: "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit" },
  torch: { voci: "Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice", create: "Qwen/Qwen3-TTS-12Hz-1.7B-Base" },
};

/** MLX su Mac con Apple Silicon, PyTorch altrove. JARVIS_QWEN_MOTORE=torch forza PyTorch (per provarlo su un Mac). */
export const motoreQwen = (): "mlx" | "torch" =>
  process.env.JARVIS_QWEN_MOTORE === "torch" ? "torch" : process.platform === "darwin" && process.arch === "arm64" ? "mlx" : "torch";
/** MB da scaricare: modello e, la prima volta, il Python con le librerie. */
export const MB_QWEN = motoreQwen() === "mlx" ? { modello: 3080, python: 650 } : { modello: 4520, python: 2600 };

function cartelle(modelli: string) {
  const base = join(modelli, "qwen");
  const win = process.platform === "win32";
  return {
    base,
    uv: join(base, "uv", win ? "uv.exe" : "uv"),
    venv: join(base, "venv"),
    python: join(base, "venv", win ? "Scripts/python.exe" : "bin/python"),
    modello: (t: TipoQwen) => join(base, t),
    // tutto quello che uv e Hugging Face scrivono resta qui dentro
    env: { ...process.env, UV_CACHE_DIR: join(base, "cache"), UV_PYTHON_INSTALL_DIR: join(base, "python"), HF_HOME: join(base, "hf"), HF_HUB_DISABLE_TELEMETRY: "1", UV_NO_CONFIG: "1" },
  };
}

/** Il Python di Qwen c'è già (serve una volta sola per i due modelli). */
export function pythonQwen(modelli: string) { return existsSync(cartelle(modelli).python); }

export function qwenInstallato(modelli: string, t: TipoQwen) {
  const c = cartelle(modelli);
  return existsSync(c.python) && existsSync(join(c.modello(t), "config.json"));
}

function triple() {
  const a = process.arch === "arm64" ? "aarch64" : "x86_64";
  if (process.platform === "darwin") return `${a}-apple-darwin`;
  if (process.platform === "win32") return `${a}-pc-windows-msvc`;
  return `${a}-unknown-linux-gnu`;
}

/** Byte dentro la cartella (per l'avanzamento). uv e pip creano e tolgono file mentre contiamo: si saltano. */
function peso(d: string): number {
  let n = 0;
  try {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      try { n += f.isDirectory() ? peso(p) : statSync(p).size; } catch {}
    }
  } catch {}
  return n;
}

/** Installa (se manca) il Python di Jarvis e scarica il modello. `avanzamento` va da 0 a 1. */
export async function installaQwen(modelli: string, t: TipoQwen, avanzamento: (p: number, fase: string) => void) {
  const c = cartelle(modelli);
  const m = motoreQwen();
  const mb = MB_QWEN.modello + (existsSync(c.python) ? 0 : MB_QWEN.python);
  mkdirSync(c.base, { recursive: true });
  const prima = peso(c.base);
  const timer = setInterval(() => avanzamento(Math.min(0.99, (peso(c.base) - prima) / (mb * 1e6)), "scarico"), 2000);
  try {
    if (!existsSync(c.python)) {
      if (!existsSync(c.uv)) {
        const nome = `uv-${triple()}`, ext = process.platform === "win32" ? "zip" : "tar.gz";
        const arch = join(c.base, `uv.${ext}`);
        const r = await fetch(`https://github.com/astral-sh/uv/releases/download/${UV}/${nome}.${ext}`, { redirect: "follow" });
        if (!r.ok) throw new Error(`download di uv fallito (${r.status})`);
        await Bun.write(arch, r);
        mkdirSync(join(c.base, "uv"), { recursive: true });
        // tar c'è su macOS, Linux e Windows 10+ (bsdtar, legge anche lo zip)
        await $`tar -xf ${arch} -C ${join(c.base, "uv")} --strip-components ${process.platform === "win32" ? 0 : 1}`.quiet();
        rmSync(arch, { force: true });
      }
      avanzamento(0.02, "preparo Python");
      await $`${c.uv} venv --python 3.12 --managed-python ${c.venv}`.env(c.env).quiet();
      const extra = m === "torch" ? ["--torch-backend", "auto"] : [];
      await $`${c.uv} pip install --python ${c.python} ${extra} ${PACCHETTI[m]}`.env(c.env).quiet();
    }
    const codice = `from huggingface_hub import snapshot_download\nsnapshot_download(${JSON.stringify(REPO[m][t])}, local_dir=${JSON.stringify(c.modello(t))})`;
    await $`${c.python} -I -c ${codice}`.env(c.env).quiet();
    rmSync(join(c.base, "cache"), { recursive: true, force: true });
  } finally {
    clearInterval(timer);
  }
}

/** Dove sta qwen.py: accanto a questo file in sviluppo, nelle risorse dell'app. */
function script() {
  const r = process.env.JARVIS_RISORSE && join(process.env.JARVIS_RISORSE, "qwen.py");
  return r && existsSync(r) ? r : join(import.meta.dir, "qwen.py");
}

type Attesa = { pezzi: Float32Array[]; fine: boolean; errore?: string; sveglia?: () => void };

/** Il processo Python con il modello caricato. Le richieste passano in ordine, una alla volta. */
export class Qwen {
  private attese = new Map<number, Attesa>();
  private n = 0;
  private rate = 24000;
  private proc: ReturnType<typeof Bun.spawn> | null = null;
  private pronto: Promise<void>;

  constructor(modelli: string, readonly tipo: TipoQwen) {
    const c = cartelle(modelli);
    // il giro a vuoto del modello "create" usa il maggiordomo
    const p = Bun.spawn([c.python, "-I", script(), c.modello(tipo), motoreQwen(), tipo, riferimento("maggiordomo"), TESTO_RIFERIMENTO], {
      stdin: "pipe", stdout: "pipe", stderr: "pipe", env: c.env,
    });
    this.proc = p;
    let pronto!: () => void, fallito!: (e: Error) => void;
    this.pronto = new Promise((ok, ko) => { pronto = ok; fallito = ko; });
    void (async () => {
      let resto = "";
      for await (const b of p.stdout as ReadableStream<Uint8Array>) {
        resto += new TextDecoder().decode(b);
        let i: number;
        while ((i = resto.indexOf("\n")) >= 0) {
          const riga = resto.slice(0, i); resto = resto.slice(i + 1);
          let m: { pronto?: boolean; rate?: number; id?: number; pcm?: string; fine?: boolean; errore?: string };
          try { m = JSON.parse(riga); } catch { continue; }
          if (m.pronto) { this.rate = m.rate ?? 24000; pronto(); continue; }
          const a = m.id !== undefined ? this.attese.get(m.id) : undefined;
          if (!a) continue;
          if (m.pcm) {
            const b16 = Buffer.from(m.pcm, "base64");
            const i16 = new Int16Array(b16.buffer, b16.byteOffset, b16.length / 2);
            a.pezzi.push(Float32Array.from(i16, (x) => x / 32768));
          }
          if (m.fine || m.errore) { a.fine = true; a.errore = m.errore; }
          a.sveglia?.();
        }
      }
      fallito(new Error("la voce Qwen si è chiusa"));
      for (const a of this.attese.values()) { a.fine = true; a.errore ??= "la voce Qwen si è chiusa"; a.sveglia?.(); }
    })();
    // gli errori di Python finiscono nel registro, non nell'audio
    void (async () => { for await (const b of p.stderr as ReadableStream<Uint8Array>) { const t = new TextDecoder().decode(b).trim(); if (/Traceback|Error:|Exception/.test(t)) console.error("qwen:", t.slice(0, 500)); } })();
  }

  /** Aspetta che il modello sia caricato (la prima volta può volerci una decina di secondi). */
  avviato() { return this.pronto; }

  /** I pezzi di audio della frase, man mano che escono. */
  async *flusso(testo: string, o: { voce?: string; istruzione?: string; lingua: string; riferimento?: string }): AsyncGenerator<Clip> {
    await this.pronto;
    const id = ++this.n;
    const a: Attesa = { pezzi: [], fine: false };
    this.attese.set(id, a);
    const stdin = this.proc!.stdin as import("bun").FileSink;
    const rif = o.riferimento ? { riferimento: o.riferimento, testoRiferimento: TESTO_RIFERIMENTO } : {};
    stdin.write(JSON.stringify({ id, testo, voce: o.voce ?? "", istruzione: o.istruzione ?? "", lingua: o.lingua, ...rif }) + "\n");
    stdin.flush();
    try {
      while (true) {
        if (a.pezzi.length) { yield { samples: a.pezzi.shift()!, rate: this.rate }; continue; }
        if (a.fine) { if (a.errore) throw new Error(a.errore); return; }
        await new Promise<void>((ok) => { a.sveglia = ok; });
        a.sveglia = undefined;
      }
    } finally {
      // interrotta a metà: Python smette di generarla
      if (!a.fine) { stdin.write(JSON.stringify({ annulla: id }) + "\n"); stdin.flush(); }
      this.attese.delete(id);
    }
  }

  chiudi() { this.proc?.kill(); this.proc = null; }
}

/** Qwen non ha un parametro di velocità: alle voci pronte gliela si chiede a parole (il modello Base non prende istruzioni). */
export function ritmoQwen(velocita: number) {
  if (velocita >= 1.3) return "Parla veloce, a ritmo sostenuto.";
  if (velocita >= 1.08) return "Parla un po' più veloce del normale.";
  if (velocita <= 0.85) return "Parla lentamente.";
  if (velocita <= 0.95) return "Parla con calma, un po' più lento del normale.";
  return "";
}

/** Nome di lingua che capisce Qwen dal codice della config ("it" -> "italian"). */
export function linguaQwen(l: string) {
  const n: Record<string, string> = { it: "italian", en: "english", es: "spanish", fr: "french", de: "german", pt: "portuguese", ru: "russian", ja: "japanese", ko: "korean", zh: "chinese" };
  return n[l.slice(0, 2)] ?? "auto";
}
