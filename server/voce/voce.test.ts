// Cambio di voce: finché il motore nuovo si carica, le frasi lo aspettano (mai la voce vecchia).
import { expect, mock, test } from "bun:test";
// niente altoparlante vero (né jarvis-audio): suona finisce subito
mock.module("./altoparlante.ts", () => ({ suona: async () => performance.now(), interrompi: () => {}, prossimoInizio: () => performance.now() }));
const { Voce } = await import("./index.ts");
import type { Motore } from "./motori.ts";
import type { Config } from "../config.ts";

function finto(nome: string, usate: string[], chiuso: string[]): Motore {
  return {
    nome,
    genera: async (t) => { usate.push(`${nome}:${t}`); return { samples: new Float32Array(240), rate: 24000 }; },
    chiudi: () => { chiuso.push(nome); },
  };
}

test("le frasi dette durante il cambio usano la voce nuova, in ordine; la vecchia si chiude una volta", async () => {
  const usate: string[] = [], chiuso: string[] = [];
  const V = Voce as unknown as { new (m: Motore): import("./index.ts").Voce; scegli: (c: Config) => Promise<{ motore: Motore }> };
  const v = new V(finto("vecchia", usate, chiuso));
  let carica!: () => void;
  const caricata = new Promise<void>((ok) => { carica = ok; });
  const scegli = V.scegli;
  V.scegli = async (c) => { await caricata; return { motore: finto(c.voce, usate, chiuso) }; };
  try {
    const cambio = v.cambia({ voce: "qwen", lingua: "it" } as Config, "");
    const a = v.dici("prima"), b = v.dici("seconda");
    await Bun.sleep(20);
    expect(usate).toEqual([]);
    carica();
    expect(await cambio).toBeUndefined();
    await Promise.all([a, b]);
    expect(usate).toEqual(["qwen:prima", "qwen:seconda"]);
    expect(v.nome).toBe("qwen");
    v.chiudi(); v.chiudi();
    expect(chiuso).toEqual(["vecchia", "qwen"]);
  } finally { V.scegli = scegli; }
});

test("più cambi di fila: si carica solo l'ultimo", async () => {
  const usate: string[] = [], chiuso: string[] = [];
  const V = Voce as unknown as { new (m: Motore): import("./index.ts").Voce; scegli: (c: Config) => Promise<{ motore: Motore }> };
  const v = new V(finto("vecchia", usate, chiuso));
  const caricati: string[] = [];
  const scegli = V.scegli;
  V.scegli = async (c) => { caricati.push(c.voce); await Bun.sleep(10); return { motore: finto(c.voce, usate, chiuso) }; };
  try {
    void v.cambia({ voce: "kokoro", lingua: "it" } as Config, "");
    void v.cambia({ voce: "supertonic", lingua: "it" } as Config, "");
    await v.cambia({ voce: "qwen", lingua: "it" } as Config, "");
    await v.dici("ciao");
    expect(caricati).toEqual(["qwen"]);
    expect(usate).toEqual(["qwen:ciao"]);
  } finally { V.scegli = scegli; }
});

test("se la voce nuova ci mette troppo, la frase esce con quella di prima (niente frasi tenute da parte)", async () => {
  const usate: string[] = [], chiuso: string[] = [];
  const V = Voce as unknown as { new (m: Motore): import("./index.ts").Voce; scegli: (c: Config) => Promise<{ motore: Motore }> };
  const v = new V(finto("vecchia", usate, chiuso));
  let carica!: () => void;
  const caricata = new Promise<void>((ok) => { carica = ok; });
  const scegli = V.scegli;
  V.scegli = async (c) => { await caricata; return { motore: finto(c.voce, usate, chiuso) }; };
  try {
    const cambio = v.cambia({ voce: "qwen", lingua: "it" } as Config, "");
    await v.dici("pronto");
    expect(usate).toEqual(["vecchia:pronto"]);
    expect(chiuso).toEqual([]);
    carica();
    await cambio;
    await v.dici("dopo");
    expect(usate).toEqual(["vecchia:pronto", "qwen:dopo"]);
    await Bun.sleep(10);
    expect(chiuso).toEqual(["vecchia"]);
  } finally { V.scegli = scegli; }
}, 10000);
