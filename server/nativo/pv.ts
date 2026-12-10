// Binding nativi di PvRecorder e PvSpeaker (Picovoice, Apache-2.0): microfono e altoparlante,
// con binari già compilati per Mac, Windows e Linux. Non serve account né chiave.
// I require hanno percorsi letterali, così `bun build --compile` include il .node giusto
// (non hanno librerie dinamiche accanto, a differenza di sherpa-onnx).

export interface PvNativo {
  version(): string;
  sample_rate(): number;
  get_available_devices(): string[];
  init(frameLength: number, deviceIndex: number, bufferedFrames: number): { handle: unknown; status: number };
  start(h: unknown): number;
  stop(h: unknown): number;
  read(h: unknown, pcm: Int16Array): number;
  get_selected_device(h: unknown): string;
  delete(h: unknown): void;
}

export function caricaPv(): PvNativo {
  const chiave = `${process.platform}-${process.arch}`;
  switch (chiave) {
    case "darwin-arm64": return require("@picovoice/pvrecorder-node/lib/mac/arm64/pv_recorder.node");
    case "darwin-x64": return require("@picovoice/pvrecorder-node/lib/mac/x86_64/pv_recorder.node");
    case "linux-x64": return require("@picovoice/pvrecorder-node/lib/linux/x86_64/pv_recorder.node");
    case "win32-x64": return require("@picovoice/pvrecorder-node/lib/windows/amd64/pv_recorder.node");
    case "win32-arm64": return require("@picovoice/pvrecorder-node/lib/windows/arm64/pv_recorder.node");
    default: throw new Error(`microfono: piattaforma non supportata (${chiave})`);
  }
}

export interface PvSpeakerNativo {
  init(sampleRate: number, bits: number, bufferSecondi: number, dispositivo: number): { handle: unknown; status: number };
  start(h: unknown): number;
  stop(h: unknown): number;
  write(h: unknown, bits: number, pcm: ArrayBuffer): { status: number; written_length: number };
  get_selected_device(h: unknown): string;
  delete(h: unknown): void;
}

export function caricaPvSpeaker(): PvSpeakerNativo {
  const chiave = `${process.platform}-${process.arch}`;
  switch (chiave) {
    case "darwin-arm64": return require("@picovoice/pvspeaker-node/lib/mac/arm64/pv_speaker.node");
    case "darwin-x64": return require("@picovoice/pvspeaker-node/lib/mac/x86_64/pv_speaker.node");
    case "linux-x64": return require("@picovoice/pvspeaker-node/lib/linux/x86_64/pv_speaker.node");
    case "win32-x64": return require("@picovoice/pvspeaker-node/lib/windows/amd64/pv_speaker.node");
    case "win32-arm64": return require("@picovoice/pvspeaker-node/lib/windows/arm64/pv_speaker.node");
    default: throw new Error(`altoparlante: piattaforma non supportata (${chiave})`);
  }
}
