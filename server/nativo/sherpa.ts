// sherpa-onnx (Apache-2.0): VAD, Whisper e Kokoro in locale.
// L'addon .node carica due librerie dinamiche che stanno accanto a lui (onnxruntime e la C API),
// quindi non può vivere dentro l'eseguibile compilato: lo carichiamo da una cartella vera.
//   sviluppo: node_modules/sherpa-onnx-<piattaforma>
//   app:      JARVIS_NATIVO/sherpa-onnx-<piattaforma> (risorse dell'app Tauri)
// Versione fissata a 1.13.x: la 2.x ha tolto espeak-ng, che serve a Kokoro per l'italiano.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";

const piattaforma = `${process.platform === "win32" ? "win" : process.platform}-${process.arch}`;
export const PACCHETTO_SHERPA = `sherpa-onnx-${piattaforma}`;

// Bun può leggere il filesystem con percorsi Win32 estesi, ma require(.node)
// non li risolve sempre. Normalizziamo prima di passare il percorso al loader.
export function percorsoAddonWindows(p: string): string {
  if (p.startsWith("\\\\?\\UNC\\")) return "\\\\" + p.slice(8);
  if (/^\\\\\?\\[A-Za-z]:\\/.test(p)) return p.slice(4);
  return p;
}

function cartellaAddon() {
  if (process.env.JARVIS_NATIVO) {
    const d = join(process.platform === "win32" ? percorsoAddonWindows(process.env.JARVIS_NATIVO) : process.env.JARVIS_NATIVO, PACCHETTO_SHERPA);
    if (existsSync(join(d, "sherpa-onnx.node"))) return d;
  }
  // Anche con avvio manuale del sidecar, cerca le risorse installate accanto all’eseguibile.
  const exe = process.platform === "win32" ? percorsoAddonWindows(process.execPath) : process.execPath;
  const locale = join(dirname(exe), "risorse", "nativo", PACCHETTO_SHERPA);
  if (existsSync(join(locale, "sherpa-onnx.node"))) return locale;
  try {
    // il pacchetto della piattaforma è una dipendenza di sherpa-onnx-node: si cerca da lì
    const daServer = createRequire(join(import.meta.dir, "..", "package.json"));
    const daSherpa = createRequire(daServer.resolve("sherpa-onnx-node/package.json"));
    return dirname(daSherpa.resolve(`${PACCHETTO_SHERPA}/package.json`));
  } catch {
    throw new Error(`sherpa-onnx non trovato per ${piattaforma} (manca ${PACCHETTO_SHERPA})`);
  }
}

type Handle = { readonly __handle: unique symbol };
interface Addon {
  createVoiceActivityDetector(config: unknown, bufferSecondi: number): Handle;
  voiceActivityDetectorAcceptWaveform(h: Handle, samples: Float32Array): void;
  voiceActivityDetectorIsEmpty(h: Handle): boolean;
  voiceActivityDetectorIsDetected(h: Handle): boolean;
  voiceActivityDetectorFront(h: Handle, esterno: boolean): { samples: Float32Array; start: number };
  voiceActivityDetectorPop(h: Handle): void;
  voiceActivityDetectorReset(h: Handle): void;
  voiceActivityDetectorFlush(h: Handle): void;
  createOfflineRecognizerAsync(config: unknown): Promise<Handle>;
  createOfflineStream(h: Handle): Handle;
  acceptWaveformOffline(s: Handle, w: { sampleRate: number; samples: Float32Array }): void;
  decodeOfflineStreamAsync(r: Handle, s: Handle): Promise<void>;
  getOfflineStreamResultAsJson(s: Handle): string;
  createOfflineTtsAsync(config: unknown): Promise<Handle>;
  offlineTtsGenerateAsyncWithConfig(h: Handle, req: { text: string; enableExternalBuffer?: boolean; generationConfig: Record<string, unknown> }): Promise<{ samples: Float32Array; sampleRate: number }>;
  getOfflineTtsSampleRate(h: Handle): number;
  getOfflineTtsNumSpeakers(h: Handle): number;
  offlineTtsGenerateAsync(h: Handle, req: { text: string; sid: number; speed: number; enableExternalBuffer?: boolean }): Promise<{ samples: Float32Array; sampleRate: number }>;
}

let addon: Addon | null = null;
export function sherpa(): Addon {
  if (!addon) addon = require(join(cartellaAddon(), "sherpa-onnx.node")) as Addon;
  return addon;
}

/**
 * Thread per i modelli pesanti (trascrizione): quasi tutti i core, due li lasciamo all'audio,
 * all'HUD e all'agente; oltre 8 non si guadagna. Su un M1 Max Whisper turbo passa da 1,45 s
 * (4 thread) a 1,1 s (6-8 thread) per frase.
 */
export function fili(): number {
  const n = availableParallelism();
  return n <= 4 ? n : Math.min(8, n - 2);
}

export class Vad {
  private h: Handle;
  constructor(modello: string, opz: { sogliaSilenzio: number; minParlato: number; maxParlato: number }) {
    this.h = sherpa().createVoiceActivityDetector({
      sileroVad: {
        model: modello,
        threshold: 0.5,
        minSilenceDuration: opz.sogliaSilenzio,
        minSpeechDuration: opz.minParlato,
        maxSpeechDuration: opz.maxParlato,
        windowSize: 512,
      },
      sampleRate: 16000,
      numThreads: 1,
      provider: "cpu",
      debug: 0,
    }, 60);
  }
  accetta(f: Float32Array) { sherpa().voiceActivityDetectorAcceptWaveform(this.h, f); }
  parla() { return sherpa().voiceActivityDetectorIsDetected(this.h); }
  /** Segmenti di parlato completi (finiti da un silenzio): campioni e indice d'inizio nel flusso. */
  *segmenti() {
    const a = sherpa();
    while (!a.voiceActivityDetectorIsEmpty(this.h)) {
      const s = a.voiceActivityDetectorFront(this.h, false);
      a.voiceActivityDetectorPop(this.h);
      yield { samples: new Float32Array(s.samples), inizio: s.start };
    }
  }
  azzera() { sherpa().voiceActivityDetectorReset(this.h); }
}

export class Whisper {
  private constructor(private h: Handle) {}
  static async crea(cartella: string, modello: string, lingua: string) {
    const pre = join(cartella, `whisper-${modello}`, modello);
    const h = await sherpa().createOfflineRecognizerAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        whisper: { encoder: `${pre}-encoder.int8.onnx`, decoder: `${pre}-decoder.int8.onnx`, language: lingua, task: "transcribe", tailPaddings: -1 },
        tokens: `${pre}-tokens.txt`,
        numThreads: fili(),
        provider: "cpu",
        debug: 0,
      },
    });
    return new Whisper(h);
  }
  async trascrivi(samples: Float32Array, sampleRate = 16000): Promise<string> {
    const a = sherpa();
    const s = a.createOfflineStream(this.h);
    a.acceptWaveformOffline(s, { sampleRate, samples });
    await a.decodeOfflineStreamAsync(this.h, s);
    return (JSON.parse(a.getOfflineStreamResultAsJson(s)).text as string).trim();
  }
}

/**
 * Cohere Transcribe (Apache-2.0, 14 lingue, italiano compreso): encoder e decoder ONNX nella
 * cartella data (2B int8 di sherpa-onnx: `encoder.int8.onnx`; Nano 2.0 della comunità: `encoder.onnx`).
 * La lingua va detta, non la riconosce da solo; mette da sé la punteggiatura.
 */
export class Cohere {
  private constructor(private h: Handle) {}
  /** `pulito`: testo ripulito (useItn, nel Nano 2.0 il prompt <|clean|>); false: parola per parola (<|verbatim|>). */
  static async crea(dir: string, lingua: string, pulito = true) {
    const f = (n: string) => (existsSync(join(dir, `${n}.int8.onnx`)) ? join(dir, `${n}.int8.onnx`) : join(dir, `${n}.onnx`));
    const h = await sherpa().createOfflineRecognizerAsync({
      featConfig: { sampleRate: 16000, featureDim: 128 },
      modelConfig: {
        cohereTranscribe: { encoder: f("encoder"), decoder: f("decoder"), language: lingua, usePunct: 1, useItn: pulito ? 1 : 0 },
        tokens: join(dir, "tokens.txt"),
        numThreads: fili(),
        provider: "cpu",
        debug: 0,
      },
    });
    return new Cohere(h);
  }
  async trascrivi(samples: Float32Array, sampleRate = 16000): Promise<string> {
    const a = sherpa();
    const s = a.createOfflineStream(this.h);
    a.acceptWaveformOffline(s, { sampleRate, samples });
    await a.decodeOfflineStreamAsync(this.h, s);
    return (JSON.parse(a.getOfflineStreamResultAsJson(s)).text as string).trim();
  }
}

/** Cartella di Parakeet TDT v3 (NVIDIA, CC-BY-4.0) dentro la cartella dei modelli. */
export const CARTELLA_PARAKEET = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";

/**
 * Parakeet TDT 0.6B v3: trascrittore a transducer, 25 lingue europee (italiano compreso), riconosce la
 * lingua da solo. Stessa interfaccia di Whisper, così le orecchie usano l'uno o l'altro.
 */
export class Parakeet {
  private constructor(private h: Handle) {}
  static async crea(cartella: string) {
    const d = join(cartella, CARTELLA_PARAKEET);
    const h = await sherpa().createOfflineRecognizerAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: join(d, "encoder.int8.onnx"), decoder: join(d, "decoder.int8.onnx"), joiner: join(d, "joiner.int8.onnx") },
        modelType: "nemo_transducer",
        tokens: join(d, "tokens.txt"),
        numThreads: fili(),
        provider: "cpu",
        debug: 0,
      },
    });
    return new Parakeet(h);
  }
  async trascrivi(samples: Float32Array, sampleRate = 16000): Promise<string> {
    const a = sherpa();
    const s = a.createOfflineStream(this.h);
    a.acceptWaveformOffline(s, { sampleRate, samples });
    await a.decodeOfflineStreamAsync(this.h, s);
    return (JSON.parse(a.getOfflineStreamResultAsJson(s)).text as string).trim();
  }
}

// Voci di Kokoro v1.0 (ordine del file voices.bin, id 0-53).
export const VOCI_KOKORO = [
  "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
  "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
  "ef_dora", "em_alex", "ff_siwis", "hf_alpha", "hf_beta", "hm_omega", "hm_psi", "if_sara", "im_nicola",
  "jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo", "pf_dora", "pm_alex", "pm_santa",
  "zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang", "em_santa",
] as const;

export class Kokoro {
  private constructor(private h: Handle, readonly sampleRate: number) {}
  static async crea(cartella: string, lingua: string) {
    const k = join(cartella, "kokoro-multi-lang-v1_0");
    const h = await sherpa().createOfflineTtsAsync({
      model: {
        kokoro: { model: `${k}/model.onnx`, voices: `${k}/voices.bin`, tokens: `${k}/tokens.txt`, dataDir: `${k}/espeak-ng-data`, lang: lingua },
        numThreads: 4,
        provider: "cpu",
        debug: 0,
      },
      maxNumSentences: 1,
    });
    return new Kokoro(h, sherpa().getOfflineTtsSampleRate(h));
  }
  static idVoce(nome: string) {
    const i = (VOCI_KOKORO as readonly string[]).indexOf(nome);
    return i < 0 ? 36 : i; // im_nicola
  }
  async genera(testo: string, voce: string, velocita: number) {
    const r = await sherpa().offlineTtsGenerateAsync(this.h, { text: testo, sid: Kokoro.idVoce(voce), speed: velocita, enableExternalBuffer: false });
    return { samples: new Float32Array(r.samples), rate: r.sampleRate };
  }
}

/** Cartella di Supertonic 3 (Supertone, OpenRAIL-M) dentro la cartella dei modelli. */
export const CARTELLA_SUPERTONIC = "sherpa-onnx-supertonic-3-tts-int8-2026-05-11";
/** Le 10 voci di Supertonic 3, nell'ordine del file voice.bin (id 0-9): prima le femminili. */
export const VOCI_SUPERTONIC = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"] as const;

/** Supertonic 3: 31 lingue, 10 voci fisse, niente clonazione. */
export class Supertonic {
  private constructor(private h: Handle, private lingua: string) {}
  static async crea(cartella: string, lingua: string) {
    const d = join(cartella, CARTELLA_SUPERTONIC);
    const h = await sherpa().createOfflineTtsAsync({
      model: {
        supertonic: {
          durationPredictor: join(d, "duration_predictor.int8.onnx"), textEncoder: join(d, "text_encoder.int8.onnx"),
          vectorEstimator: join(d, "vector_estimator.int8.onnx"), vocoder: join(d, "vocoder.int8.onnx"),
          ttsJson: join(d, "tts.json"), unicodeIndexer: join(d, "unicode_indexer.bin"), voiceStyle: join(d, "voice.bin"),
        },
        numThreads: 4,
        provider: "cpu",
        debug: 0,
      },
      maxNumSentences: 1,
    });
    return new Supertonic(h, lingua.slice(0, 2));
  }
  async genera(testo: string, voce: string, velocita: number) {
    const sid = Math.max(0, (VOCI_SUPERTONIC as readonly string[]).indexOf(voce));
    const r = await sherpa().offlineTtsGenerateAsyncWithConfig(this.h, {
      text: testo, enableExternalBuffer: false,
      generationConfig: { sid, speed: velocita, numSteps: 8, extra: { lang: this.lingua } },
    });
    return { samples: new Float32Array(r.samples), rate: r.sampleRate };
  }
}

// Prima lettera del nome Kokoro = lingua: a/b inglese, e spagnolo, f francese, h hindi,
// i italiano, j giapponese, p portoghese, z cinese. Seconda lettera: f femminile, m maschile.
const LINGUA_KOKORO: Record<string, string[]> = { en: ["a", "b"], es: ["e"], fr: ["f"], hi: ["h"], it: ["i"], ja: ["j"], pt: ["p"], zh: ["z"] };

/** Solo le voci Kokoro della lingua di Jarvis. */
export function vociKokoroPer(lingua: string) {
  const pref = LINGUA_KOKORO[lingua.slice(0, 2)] ?? [];
  return VOCI_KOKORO.filter((v) => pref.includes(v[0]!));
}
