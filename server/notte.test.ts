// Nome al primo avvio, consumi, limiti dell'abbonamento, modelli e ambiente degli agenti.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { limitiClaude, limitiCodex, modelliDa } from "./acp.ts";
import { ambientePulito } from "./agenti.ts";
import { DEFAULT, nomeValido, rinominaIstruzioni, type Config } from "./config.ts";
import { Consumi } from "./consumi.ts";
import { Direttore, estraiNome } from "./direttore.ts";
import type { InfoConsumi } from "./protocollo.ts";
import type { Voce } from "./voce/index.ts";

test("nome: si capisce dalla frase", () => {
  expect(estraiNome("Chiamami Friday.")).toBe("Friday");
  expect(estraiNome("ti chiamerai max")).toBe("Max");
  expect(estraiNome("Il tuo nome è Ada Lovelace")).toBe("Ada Lovelace");
  expect(estraiNome("Friday")).toBe("Friday");
  expect(estraiNome("Edith, grazie")).toBe("Edith");
  expect(estraiNome("non so cosa dire adesso davvero")).toBeNull();
  expect(nomeValido("x")).toBeNull();
  expect(nomeValido("rm -rf")).toBeNull();
  expect(nomeValido("jarvis")).toBe("Jarvis");
});

test("nome: cambia anche nelle istruzioni della cartella di lavoro", async () => {
  const d = mkdtempSync(join(tmpdir(), "jarvis-nome-"));
  writeFileSync(join(d, "CLAUDE.md"), "Ti chiami Jarvis. Jarvisland non cambia.");
  rinominaIstruzioni(d, "Jarvis", "Friday");
  expect(await Bun.file(join(d, "CLAUDE.md")).text()).toBe("Ti chiami Friday. Jarvisland non cambia.");
});

function direttore() {
  const dette: string[] = [];
  const voce = { dette, dici: async (t: string) => { dette.push(t); }, streaming: () => ({ aggiungi() {}, fine: async () => {} }), interrompi() {} } as unknown as Voce;
  const config = structuredClone(DEFAULT) as Config;
  const nomi: string[] = [];
  const d = new Direttore({
    config: () => config, voce: () => voce, cartella: "/tmp", fileSessioni: "/tmp/jarvis-test-sessioni.json",
    mcp: () => [], microfono: () => {}, svuotaOrecchie: () => {},
    rinomina: (n) => { nomi.push(n); config.nome = n; },
  });
  return { d, dette, nomi };
}

test("primo avvio: chiede il nome e lo usa, senza bisogno di dirlo prima", async () => {
  const { d, dette, nomi } = direttore();
  d.chiediNome();
  expect(dette.at(-1)).toContain("Come vuole chiamarmi?");
  d.sentito({ testo: "boh", durata: 0.5, ms: 100 });
  expect(dette.at(-1)).toContain("Me lo ripete?");
  d.sentito({ testo: "Chiamami Friday.", durata: 1, ms: 200 });
  expect(nomi).toEqual(["Friday"]);
  expect(dette.at(-1)).toContain("Da ora mi chiamo Friday");
});

test("primo avvio: «va bene così» tiene il nome", () => {
  const { d, dette, nomi } = direttore();
  d.chiediNome();
  d.sentito({ testo: "Va bene così", durata: 1, ms: 200 });
  expect(nomi).toEqual([]);
  expect(dette.at(-1)).toContain("Allora resto Jarvis");
});

test("consumi: token per giorno e per agente, costo per differenza, limiti", () => {
  const d = mkdtempSync(join(tmpdir(), "jarvis-consumi-"));
  const viste: InfoConsumi[] = [];
  const c = new Consumi(join(d, "consumi.json"), (i) => viste.push(i), () => "claude");
  const ora = new Date();
  c.registra("capo", { cervello: "claude", sessione: "s1", token: { entrata: 10, uscita: 5, cache: 100, totale: 115 } }, ora);
  c.registra("capo", { cervello: "claude", sessione: "s1", costoSessione: 0.18 }, ora);
  c.registra("capo", { cervello: "claude", sessione: "s1", costoSessione: 0.30 }, ora);
  c.registra("Ada · vendite", { cervello: "claude", sessione: "s2", token: { entrata: 1, uscita: 1, cache: 0, totale: 2000 }, costoSessione: 0.05 }, ora);
  c.registra("capo", { cervello: "claude", sessione: "s1", limiti: [{ finestra: "settimana", uso: 0.17, azzera: Date.now() + 3600_000 }] }, ora);
  c.registra("capo", { cervello: "claude", sessione: "s1", limiti: [{ finestra: "5h", uso: 0.04, azzera: Date.now() + 600_000 }] }, ora);
  const i = c.info();
  expect(i.oggi.turni).toBe(2);
  expect(i.oggi.token).toBe(2115);
  expect(i.oggi.costo).toBeCloseTo(0.35);
  expect(i.chi.map((x) => x.nome)).toEqual(["Ada · vendite", "capo"]);
  // la finestra settimanale resta anche quando arriva solo quella di 5 ore
  expect(i.limiti.map((l) => l.finestra).sort()).toEqual(["5h", "settimana"]);
  expect(c.testo()).toContain("settimana 17% usato");
});

test("limiti dell'abbonamento: Claude da usage_update, Codex dal registro della sua sessione", () => {
  const l = limitiClaude({ "_claude/rateLimit": { unifiedWindows: { seven_day: { utilization: 0.17, resetsAt: 1796806800 }, five_hour: { utilization: 0.4, resetsAt: 1796700000 } } } });
  expect(l).toEqual([{ finestra: "settimana", uso: 0.17, azzera: 1796806800000 }, { finestra: "5h", uso: 0.4, azzera: 1796700000000 }]);
  expect(limitiClaude({})).toBeUndefined();

  const base = mkdtempSync(join(tmpdir(), "jarvis-codex-"));
  const d = new Date();
  const cartella = join(base, String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
  mkdirSync(cartella, { recursive: true });
  const riga = { type: "event_msg", payload: { type: "token_count", rate_limits: { primary: { used_percent: 12.5, window_minutes: 300, resets_at: 1796715423 }, secondary: { used_percent: 3, window_minutes: 10080, resets_at: 1797283071 } } } };
  writeFileSync(join(cartella, "rollout-2026-12-08T03-37-01-abc-123.jsonl"), `{"type":"session_meta"}\n${JSON.stringify(riga)}\n`);
  expect(limitiCodex("abc-123", base)).toEqual([{ finestra: "5h", uso: 0.125, azzera: 1796715423000 }, { finestra: "settimana", uso: 0.03, azzera: 1797283071000 }]);
  expect(limitiCodex("altra", base)).toBeUndefined();
  expect(limitiCodex("../../etc", base)).toBeUndefined();
});

test("modelli: dall'opzione di categoria model", () => {
  expect(modelliDa([{ id: "mode", category: "mode", currentValue: "build", options: [] }, { id: "model", category: "model", currentValue: "opencode/big-pickle", options: [{ value: "opencode/big-pickle" }, { group: "g", options: [{ value: "ollama/qwen3:8b" }] }] }]))
    .toEqual({ id: "model", corrente: "opencode/big-pickle", valori: ["opencode/big-pickle", "ollama/qwen3:8b"], nomi: {} });
  expect(modelliDa([{ id: "model", currentValue: "default", options: [{ value: "default", name: "Default (Opus)" }, { value: "sonnet", name: "sonnet" }] }])!.nomi)
    .toEqual({ default: "Default (Opus)" });
  expect(modelliDa(undefined)).toBeNull();
});

test("ambiente degli agenti: via tutte le chiavi di API, non il resto", () => {
  const { env, tolte } = ambientePulito({ PATH: "/usr/bin", HOME: "/x", GEMINI_API_KEY: "a", DASHSCOPE_API_KEY: "b", OPENROUTER_API_KEY: "c", XAI_API_KEY: "d", ANTHROPIC_BASE_URL: "e", LANG: "it" });
  expect(tolte.sort()).toEqual(["ANTHROPIC_BASE_URL", "DASHSCOPE_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "XAI_API_KEY"]);
  expect(env.LANG).toBe("it");
  expect(env.HOME).toBe("/x");
});

test("aspetto dell'HUD: colori, sì/no, logo solo dentro la cartella", async () => {
  const { applicaHud, coloriValidi, fileLogo, infoAspetto, siNo } = await import("./aspetto.ts");
  expect(coloriValidi({ ascolto: "#00ff00", ragiona: "rosso", altro: "#FFFFFF" })).toEqual({ ascolto: "#00FF00" });
  expect(siNo("si", false)).toBe(true);
  expect(siNo("no", true)).toBe(false);
  expect(siNo("boh", true)).toBe(true);

  const dir = mkdtempSync(join(tmpdir(), "jv-aspetto-"));
  const fuori = mkdtempSync(join(tmpdir(), "jv-fuori-"));
  writeFileSync(join(dir, "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><circle cx='5' cy='5' r='4'/></svg>");
  writeFileSync(join(dir, "note.txt"), "x");
  writeFileSync(join(fuori, "altro.svg"), "<svg/>");
  expect(fileLogo(dir, "logo.svg")?.tipo).toBe("image/svg+xml");
  expect(fileLogo(dir, "note.txt")).toBeNull();
  expect(fileLogo(dir, `../${fuori.split("/").pop()}/altro.svg`)).toBeNull();
  expect(fileLogo(dir, join(fuori, "altro.svg"))).toBeNull();

  let hud = applicaHud(DEFAULT.hud, { colori: { ascolto: "#112233" }, forma_riposo: "logo", logo: "logo.svg", pannelli: false, densita: "alta" });
  expect(hud).toEqual({ densita: "alta", colori: { ascolto: "#112233" }, forma_riposo: "logo", logo: "logo.svg", pannelli: false });
  const a = infoAspetto({ ...DEFAULT, hud }, dir);
  expect(a.forma).toBe("logo");
  expect(a.logo).toMatch(/^\/hud\/logo\?v=\d+$/);
  // un colore vuoto torna al default; un logo che non c'è lascia la sfera
  hud = applicaHud(hud, { colori: { ascolto: "" }, logo: "manca.svg", densita: "enorme" });
  expect(hud.colori).toEqual({});
  expect(hud.densita).toBe("alta");
  expect(infoAspetto({ ...DEFAULT, hud }, dir).forma).toBe("sfera");
  expect(DEFAULT.hud.colori).toEqual({}); // il default non cambia
});
