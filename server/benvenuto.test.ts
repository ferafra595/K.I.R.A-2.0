// Configurazione guidata: profilo consigliato, cosa manca da scaricare, agenti che non ci sono.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { consigliato, macchina, modelliPer, profili, provaCervello, vociBenvenuto } from "./benvenuto.ts";
import { impostaCartellaModelli } from "./modelli.ts";
import type { InfoMacchina } from "./protocollo.ts";

const mac = (x: Partial<InfoMacchina> = {}): InfoMacchina => ({ sistema: "Mac", processore: "Apple M3", appleSilicon: true, memoriaGb: 16, liberoGb: 200, ollama: false, nvidia: false, ...x });

test("profilo consigliato: Leggero sui computer piccoli, altrimenti Equilibrato", () => {
  expect(consigliato(mac())).toBe("equilibrato");
  expect(consigliato(mac({ memoriaGb: 4 }))).toBe("leggero");
  expect(consigliato(mac({ appleSilicon: false, processore: "Intel Core i5" }))).toBe("leggero");
  expect(consigliato(mac({ sistema: "Linux", appleSilicon: false, memoriaGb: 32 }))).toBe("equilibrato");
});

test("ascolto dei profili: Cohere Nano, il 2B nel Migliore, Whisper base nel Leggero", () => {
  const a = (id: string) => profili(mac()).find((x) => x.id === id)!.whisper;
  expect(a("equilibrato")).toBe("cohere-nano");
  expect(a("migliore")).toBe("cohere-2b");
  expect(a("leggero")).toBe("base");
  expect(a("locale")).toBe("cohere-nano");
});

test("cosa manca da scaricare dipende da quello che c'è già", () => {
  const dir = mkdtempSync(join(tmpdir(), "jv-benvenuto-"));
  impostaCartellaModelli(dir);
  expect(modelliPer("small", "sistema")).toEqual({ servono: ["vad", "whisper-small"], mancano: ["vad", "whisper-small"], mb: 372 });
  writeFileSync(join(dir, "silero_vad_v5.onnx"), "x");
  mkdirSync(join(dir, "whisper-small"));
  for (const f of ["encoder.int8.onnx", "decoder.int8.onnx", "tokens.txt"]) writeFileSync(join(dir, "whisper-small", `small-${f}`), "x");
  expect(modelliPer("small", "kokoro").mancano).toEqual(["kokoro"]);

  const p = profili(mac());
  expect(p.map((x) => x.id)).toEqual(["equilibrato", "migliore", "leggero", "locale"]);
  expect(p.find((x) => x.id === "equilibrato")!.mancano).toEqual(["cohere-nano", "kokoro"]);
  expect(modelliPer("cohere-nano", "sistema")).toEqual({ servono: ["vad", "cohere-nano"], mancano: ["cohere-nano"], mb: 690 });
  mkdirSync(join(dir, "cohere-nano"));
  for (const f of ["encoder.onnx", "encoder.onnx.data", "decoder.onnx", "decoder.onnx.data", "tokens.txt"]) writeFileSync(join(dir, "cohere-nano", f), "x");
  expect(modelliPer("cohere-nano", "sistema").mancano).toEqual([]);
  // Tutto in locale solo con Ollama
  expect(p.find((x) => x.id === "locale")!.disponibile).toBe(false);
  expect(p.find((x) => x.id === "locale")!.motivo).toBe("serve Ollama");
});

test("Qwen solo dove va veloce: Mac Apple Silicon o scheda NVIDIA", () => {
  impostaCartellaModelli(mkdtempSync(join(tmpdir(), "jv-voci-")));
  const migliore = (m: InfoMacchina) => profili(m).find((x) => x.id === "migliore")!;
  expect(migliore(mac()).voce).toBe("qwen");
  expect(migliore(mac()).mancano).toContain("qwen-create");
  const pc = mac({ sistema: "Linux", appleSilicon: false });
  expect(migliore(pc).voce).toBe("kokoro");
  expect(migliore({ ...pc, nvidia: true }).voce).toBe("qwen");
  expect(vociBenvenuto(pc).find((v) => v.id === "qwen")!.disponibile).toBe(false);
  expect(profili(mac()).find((x) => x.id === "leggero")!.voce).toBe("supertonic");
});

test("voci da ascoltare: ogni voce con un campione ha il suo file", () => {
  const voci = vociBenvenuto(mac());
  expect(voci.map((v) => v.id)).toEqual(["kokoro", "supertonic", "qwen"]);
  const campioni = voci.flatMap((m) => m.voci).filter((v) => v.campione);
  expect(campioni.map((v) => v.nome)).toEqual(["Nicola", "Donna", "Maggiordomo", "Assistente", "Aiden", "Dylan", "Eric", "Serena", "Uncle Fu"]);
  for (const v of campioni) expect(existsSync(join(import.meta.dir, "../web/campioni", v.campione!))).toBe(true);
  // le voci pronte di Qwen usano il modello "voci", quelle descritte l'altro
  const qwen = voci.find((m) => m.id === "qwen")!.voci;
  expect(qwen.find((v) => v.id === "Aiden")!.modello).toBe("qwen-voci");
  expect(qwen.find((v) => v.id === "maggiordomo")!.modello).toBe("qwen-create");
});

test("il computer: memoria e spazio libero", () => {
  const m = macchina(tmpdir());
  expect(m.memoriaGb).toBeGreaterThan(0);
  expect(m.processore.length).toBeGreaterThan(0);
});

test("un agente senza CLI risulta non installato, senza avviare niente", async () => {
  const prima = process.env.PATH;
  process.env.PATH = "/nessuna-cartella";
  try {
    expect(await provaCervello("grok", tmpdir())).toEqual({ id: "grok", stato: "manca" });
  } finally { process.env.PATH = prima; }
});

test("guida: solo le sezioni note, nel README della lingua; comandi per sistema", async () => {
  const { aiutoAgenti, indirizzoGuida } = await import("./benvenuto.ts");
  expect(indirizzoGuida("claude-code", "it")).toBe("https://github.com/castedev-oss/jarvis/blob/main/README.md#claude-code");
  expect(indirizzoGuida("collegare-un-agente", "en")).toBe("https://github.com/castedev-oss/jarvis/blob/main/README.en.md#connecting-an-agent");
  expect(indirizzoGuida("javascript:alert(1)", "it")).toBeNull();
  expect(aiutoAgenti("win32").claude.installa).toContain("install.ps1");
  expect(aiutoAgenti("win32").claude.dove).toBe("in PowerShell");
  expect(aiutoAgenti("linux").opencode.installa).toContain("opencode.ai/install");
  expect(aiutoAgenti("darwin").codex.installa).toBe("npm install -g @openai/codex");
});
