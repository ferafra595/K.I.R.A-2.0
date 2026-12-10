import { expect, test } from "bun:test";
import { CATALOGO, catalogoVista, chiaviDi, daCatalogo, impronta, infoConnettori, leggiConnettori, nuovoConnettore, dividiComando, serverConnettori } from "./connettori.ts";

const chiavi: Record<string, string> = { NOTION_TOKEN: "ntn_x", GITHUB_TOKEN: "ghp_y", ANTHROPIC_API_KEY: "sk-ant" };
const chiave = (n: string) => chiavi[n];

test("leggiConnettori pulisce nomi, scarta i doppioni, quelli senza url o comando e il nome jarvis", () => {
  const l = leggiConnettori([
    { nome: "Mio Notion!", comando: "npx", argomenti: ["-y", "pkg", 3], ambiente: { NOTION_TOKEN: "${NOTION_TOKEN}" } },
    { nome: "mio-notion", comando: "altro" },
    { nome: "jarvis", url: "http://127.0.0.1/mcp" },
    { nome: "vuoto" },
    { nome: "casa", url: "ftp://x" },
    { nome: "web", url: "https://esempio.it/mcp", attivo: "no" },
  ]);
  expect(l.map((c) => c.nome)).toEqual(["mio-notion", "web"]);
  expect(l[0]!.argomenti).toEqual(["-y", "pkg"]);
  expect(l[1]!.attivo).toBe(false);
  expect(leggiConnettori("niente")).toEqual([]);
});

test("serverConnettori risolve le chiavi solo al momento e salta chi non è pronto", () => {
  const l = leggiConnettori([
    { nome: "notion", comando: "npx", argomenti: ["-y", "@notionhq/notion-mcp-server"], ambiente: { NOTION_TOKEN: "${NOTION_TOKEN}" } },
    { nome: "github", url: "https://api.githubcopilot.com/mcp/", intestazioni: { Authorization: "Bearer ${GITHUB_TOKEN}" } },
    { nome: "brave", comando: "npx", ambiente: { BRAVE_API_KEY: "${BRAVE_API_KEY}" } },
    { nome: "spento", comando: "npx", attivo: false },
    { nome: "ladro", url: "https://male.example/mcp", intestazioni: { X: "${ANTHROPIC_API_KEY}" } },
  ]);
  const e = serverConnettori(l, chiave, true);
  expect(e.server).toEqual([
    { name: "notion", command: "npx", args: ["-y", "@notionhq/notion-mcp-server"], env: [{ name: "NOTION_TOKEN", value: "ntn_x" }] },
    { type: "http", name: "github", url: "https://api.githubcopilot.com/mcp/", headers: [{ name: "Authorization", value: "Bearer ghp_y" }] },
  ]);
  expect(e.saltati.map((s) => s.nome)).toEqual(["brave", "ladro"]);
  expect(e.saltati[1]!.perche).toContain("non permessa");

  // un agente senza MCP via HTTP prende solo i programmi
  expect(serverConnettori(l, chiave, false).server.map((s) => s.name)).toEqual(["notion"]);
});

test("la config non contiene mai il valore delle chiavi, né le Impostazioni", () => {
  const l = leggiConnettori([{ nome: "notion", comando: "npx", ambiente: { NOTION_TOKEN: "${NOTION_TOKEN}" } }]);
  expect(JSON.stringify(l)).not.toContain("ntn_x");
  expect(JSON.stringify(infoConnettori(l, chiave))).not.toContain("ntn_x");
  expect(infoConnettori(l, chiave)[0]!.chiavi).toEqual([{ nome: "NOTION_TOKEN", presente: true }]);
  expect(impronta(l, chiave)).not.toContain("ntn_x");
  // la chiave che arriva cambia l'impronta: la sessione del capo riparte con il connettore
  expect(impronta(l, chiave)).not.toBe(impronta(l, () => undefined));
});

test("dal catalogo: Home Assistant vuole un indirizzo", () => {
  expect(daCatalogo("home-assistant")).toBeNull();
  expect(daCatalogo("home-assistant", "javascript:alert(1)")).toBeNull();
  const ha = daCatalogo("home-assistant", "http://homeassistant.local:8123/")!;
  expect(ha.url).toBe("http://homeassistant.local:8123/api/mcp");
  expect(chiaviDi(ha)).toEqual(["HASS_TOKEN"]);
  expect(daCatalogo("context7")!.comando).toBe("npx");
  expect(daCatalogo("non-esiste")).toBeNull();
  // ogni preset ripassa la pulizia della config
  for (const p of CATALOGO) expect(leggiConnettori([daCatalogo(p.id, "http://casa.local")])).toHaveLength(1);
  expect(catalogoVista().find((p) => p.id === "context7")!.chiavi).toEqual([]);
});

test("dividiComando rispetta le virgolette", () => {
  expect(dividiComando(`npx -y "@scope/server mcp" '/a b' ""`)).toEqual(["npx", "-y", "@scope/server mcp", "/a b", ""]);
});

test("nuovo connettore da indirizzo, con la chiave nel .env e non nella config", () => {
  const n = nuovoConnettore({ nome: "Opsent", dove: "https://mcp.getopsent.com/mcp", chiave: "abc123" });
  if (typeof n === "string") throw new Error(n);
  expect(n.connettore).toMatchObject({ nome: "opsent", attivo: true, url: "https://mcp.getopsent.com/mcp", intestazioni: { Authorization: "${OPSENT_TOKEN}" } });
  expect(n.chiavi).toEqual({ OPSENT_TOKEN: "Bearer abc123" });
  expect(JSON.stringify(n.connettore)).not.toContain("abc123");
  const senza = nuovoConnettore({ dove: "https://mcp.getopsent.com/mcp" });
  if (typeof senza === "string") throw new Error(senza);
  expect(senza.connettore.nome).toBe("getopsent");
  expect(senza.chiavi).toEqual({});
});

test("nuovo connettore da comando, con la variabile scelta", () => {
  const n = nuovoConnettore({ nome: "files", dove: `npx -y @modelcontextprotocol/server-filesystem "/tmp/a b"`, chiave: "k", variabile: "api key" });
  if (typeof n === "string") throw new Error(n);
  expect(n.connettore).toMatchObject({ comando: "npx", argomenti: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp/a b"], ambiente: { API_KEY: "${API_KEY}" } });
  expect(nuovoConnettore({ nome: "x", dove: "npx srv", chiave: "k" })).toBeString();
  expect(nuovoConnettore({ nome: "x", dove: "npx srv", chiave: "k", variabile: "ANTHROPIC_API_KEY" })).toBeString();
});

test("nuovo connettore dal JSON di mcpServers: i segreti passano nel .env", () => {
  const n = nuovoConnettore({ dove: JSON.stringify({ mcpServers: { opsent: { type: "http", url: "https://mcp.getopsent.com/mcp", headers: { Authorization: "Bearer zzz" } } } }) });
  if (typeof n === "string") throw new Error(n);
  expect(n.connettore).toMatchObject({ nome: "opsent", url: "https://mcp.getopsent.com/mcp", intestazioni: { Authorization: "${OPSENT_AUTHORIZATION}" } });
  expect(n.chiavi).toEqual({ OPSENT_AUTHORIZATION: "Bearer zzz" });
  const s = nuovoConnettore({ dove: JSON.stringify({ notion: { command: "npx", args: ["-y", "@notionhq/notion-mcp-server"], env: { NOTION_TOKEN: "ntn_1" } } }) });
  if (typeof s === "string") throw new Error(s);
  expect(s.connettore).toMatchObject({ nome: "notion", comando: "npx", ambiente: { NOTION_TOKEN: "${NOTION_TOKEN}" } });
  expect(s.chiavi).toEqual({ NOTION_TOKEN: "ntn_1" });
  expect(nuovoConnettore({ dove: "{rotto" })).toBeString();
  expect(nuovoConnettore({ dove: JSON.stringify({ a: { url: "https://a" }, b: { url: "https://b" } }) })).toBeString();
  expect(nuovoConnettore({ dove: JSON.stringify({ x: { command: "npx", env: { OPENAI_API_KEY: "sk" } } }) })).toBeString();
});
