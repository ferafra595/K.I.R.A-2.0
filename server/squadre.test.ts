import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gestisciMcp, STRUMENTI, STRUMENTI_MEMBRO, TOKEN_MCP, type Strumenti } from "./mcp-jarvis.ts";
import { istruzioniMembro, NIENTE, Squadre } from "./squadre.ts";
import type { InfoSquadra } from "./protocollo.ts";

const dir = mkdtempSync(join(tmpdir(), "jarvis-squadre-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function nuove(max = 0) {
  const viste: InfoSquadra[][] = [];
  const s = new Squadre({
    cartella: dir, fileSessioni: join(dir, "squadre.json"), cervello: () => "claude",
    max: () => max, altriAttivi: () => 0, mcp: () => [], strumenti: STRUMENTI_MEMBRO,
    nomeCapo: () => "Jarvis", lingua: () => "it", chiudiFinestra: () => {},
  }, { aggiorna: (l) => viste.push(l), finito: () => {}, permesso: async () => ({ outcome: { outcome: "cancelled" } }), attivita: () => {} });
  return { s, viste };
}

test("crea una squadra: cartelle, istruzioni, memoria", () => {
  const { s } = nuove();
  const r = s.crea("Vendite", [{ nome: "Ada", ruolo: "controlla le Meta Ads", istruzioni: "Ogni volta guarda spesa e CPA." }, { nome: "Bea", ruolo: "scrive i post", istruzioni: "" }]);
  expect(r).toContain("Vendite");
  const ada = join(dir, "squadre/vendite/ada");
  expect(readFileSync(join(ada, "CLAUDE.md"), "utf8")).toContain("controlla le Meta Ads");
  expect(readFileSync(join(ada, "AGENTS.md"), "utf8")).toContain("Ogni volta guarda spesa e CPA.");
  expect(existsSync(join(ada, "memoria.md"))).toBe(true);
  expect(s.info()[0]!.membri.map((m) => m.nome)).toEqual(["Ada", "Bea"]);
});

test("si ricarica dal disco, e lo stesso nome aggiorna il membro", () => {
  const { s } = nuove();
  expect(s.info()[0]!.membri.length).toBe(2);
  s.crea("vendite", [{ nome: "ada", ruolo: "controlla Meta e Google Ads", istruzioni: "" }]);
  expect(s.info()[0]!.membri.map((m) => m.ruolo)).toEqual(["controlla Meta e Google Ads", "scrive i post"]);
});

test("senza posti il compito aspetta in coda (nessun agente parte)", () => {
  const { s } = nuove(0);
  const r = s.assegna("vendite", "Ada", "Com'è andata la settimana?");
  expect(r).toContain("in coda");
  const ada = s.info()[0]!.membri.find((m) => m.nome === "ada" || m.nome === "Ada")!;
  expect(ada.stato).toBe("in_coda");
  expect(ada.coda).toBe(1);
  // anche per ruolo
  expect(s.assegna("vendite", "post", "Scrivi tre post")).toContain("in coda");
  expect(() => s.assegna("marketing", "Ada", "x")).toThrow(/non c'è una squadra/);
  expect(() => s.assegna("vendite", "Zoe", "x")).toThrow(/non c'è «Zoe»/);
});

test("compiti programmati: nomi giusti, libero solo senza coda, NIENTE è silenzio", () => {
  const { s } = nuove(0);
  expect(s.risolvi("Vendite", "post")).toEqual({ squadra: "Vendite", membro: "Bea" });
  expect(() => s.risolvi("vendite", "Zoe")).toThrow();
  expect(s.esiste("vendite", "Bea")).toBe(true);
  expect(s.libero("vendite", "Bea")).toBe(true);
  s.assegna("vendite", "Bea", "Controlla i messaggi", true);
  expect(s.libero("vendite", "Bea")).toBe(false); // in coda: il prossimo giro salta
  expect(s.libero("vendite", "Zoe")).toBe(false);
  for (const t of ["NIENTE", "Niente.", " niente "]) expect(NIENTE.test(t)).toBe(true);
  for (const t of ["Niente di grave, ma un cliente ha scritto", "Due messaggi nuovi"]) expect(NIENTE.test(t)).toBe(false);
});

test("passa a un collega: non a se stessi, non a chi è sconosciuto", async () => {
  const { s } = nuove(0);
  await expect(s.passa("vendite/ada", "Ada", "x", false)).rejects.toThrow(/sei tu/);
  await expect(s.passa("nessuno/x", "Bea", "x", false)).rejects.toThrow();
  expect(await s.passa("vendite/ada", "Bea", "Scrivi un post sulla campagna migliore", false)).toContain("Bea");
});

test("togli: le cartelle vanno in archivio, niente si cancella", async () => {
  const { s } = nuove();
  const ids = s.info()[0]!.membri.map((m) => m.id);
  writeFileSync(join(dir, "squadre.json"), JSON.stringify(Object.fromEntries(ids.map((id) => [id, { sid: "x", firma: "f", cervello: "claude" }]))));
  await s.togli("vendite", "Bea");
  // le sessioni dei tolti si dimenticano: un nuovo membro con lo stesso nome parte da zero
  expect(Object.keys(JSON.parse(readFileSync(join(dir, "squadre.json"), "utf8")))).toEqual(ids.filter((id) => !id.endsWith("/bea")));
  expect(s.info()[0]!.membri.length).toBe(1);
  expect(readdirSync(join(dir, "squadre/.archivio")).some((f) => f.startsWith("vendite-bea-"))).toBe(true);
  await s.togli("vendite");
  expect(s.info()).toEqual([]);
  expect(JSON.parse(readFileSync(join(dir, "squadre.json"), "utf8"))).toEqual({});
  expect(existsSync(join(dir, "squadre/vendite"))).toBe(false);
});

test("MCP: ogni membro ha il suo token e solo i suoi strumenti", async () => {
  const { s } = nuove();
  s.crea("ads", [{ nome: "Ada", ruolo: "ads", istruzioni: "" }]);
  const token = [...(s as unknown as { perToken: Map<string, string> }).perToken.keys()][0]!;
  const chiamate: string[] = [];
  const strumenti = {
    membro: (t: string) => s.diToken(t),
    browser: async (chi: string, x: string) => { chiamate.push(`${chi} ${x}`); return "ok"; },
    lanciaTask: async () => { chiamate.push("lancia"); return "ok"; },
  } as unknown as Strumenti;
  const rpc = (tok: string, method: string, params?: object) => gestisciMcp(new Request("http://127.0.0.1/mcp", {
    method: "POST", headers: { authorization: `Bearer ${tok}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), strumenti);
  const elenco = await (await rpc(token, "tools/list")).json() as { result: { tools: { name: string }[] } };
  const nomi = elenco.result.tools.map((t) => t.name);
  expect(nomi).toContain("passa_a_collega");
  expect(nomi).toContain("browser_apri");
  expect(nomi).not.toContain("lancia_task");
  expect(nomi).not.toContain("squadra_crea");
  const capo = await (await rpc(TOKEN_MCP, "tools/list")).json() as { result: { tools: { name: string }[] } };
  expect(capo.result.tools.length).toBe(STRUMENTI.length);
  await rpc(token, "tools/call", { name: "browser_apri", arguments: { indirizzo: "x" } });
  const vietato = await (await rpc(token, "tools/call", { name: "lancia_task", arguments: {} })).json() as { result: { isError: boolean } };
  expect(vietato.result.isError).toBe(true);
  expect(chiamate).toEqual(["ads/ada apri"]);
  expect((await rpc("sbagliato", "tools/list")).status).toBe(401);
});

test("obiettivo della squadra: nelle istruzioni di ogni membro", () => {
  const t = istruzioniMembro({ nome: "Ada", ruolo: "ads", istruzioni: "" }, "vendite", "Jarvis", "it", "30 clienti nuovi entro marzo");
  expect(t).toContain("obiettivo di tutta la squadra: 30 clienti nuovi entro marzo");
  expect(istruzioniMembro({ nome: "Ada", ruolo: "ads", istruzioni: "" }, "vendite", "Jarvis", "it")).not.toContain("obiettivo");
});
