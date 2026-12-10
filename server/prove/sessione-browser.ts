// Prova: un accesso fatto nel browser di Jarvis sopravvive al passaggio tra dietro le quinte e
// finestra e alla chiusura (cookie di sessione, cookie con scadenza, localStorage).
// Uso: bun server/prove/sessione-browser.ts
import { mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
import { Browser, CAPO } from "../browser/index.ts";
const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/login") return new Response("<title>ok</title><script>localStorage.setItem('ls','si')</script>logged", { headers: { "content-type": "text/html", "set-cookie": "sess=1; Path=/" } });
  if (u.pathname === "/login2") return new Response("x", { headers: { "content-type": "text/html", "set-cookie": "pers=1; Path=/; Max-Age=86400" } });
  return new Response(`<title>${r.headers.get("cookie") ?? "nessuno"}</title><script>document.title += ' ls=' + localStorage.getItem('ls')</script>`, { headers: { "content-type": "text/html" } });
} });
const url = `http://127.0.0.1:${srv.port}`;
const d = mkdtempSync(join(tmpdir(), "jv-sess-"));
const nuovo = (dietro: boolean) => new Browser(join(d, "profilo"), join(d, "dl"), () => ({ nome: "J", colore: "#fff" }), { azione() {}, chiuso() {}, mostra() {}, permesso: async () => false, dietro: () => dietro });
let b = nuovo(true);
await b.apri(CAPO, `${url}/login`); await b.apri(CAPO, `${url}/login2`);
console.log("stessa sessione:", (await b.apri(CAPO, `${url}/`)).split("\n")[0]);
await b.inVista(CAPO);
console.log("dopo inVista:", (await b.leggi(CAPO)).split("\n")[0]);
await b.chiudi();
b = nuovo(true);
console.log("riaperto dietro:", (await b.apri(CAPO, `${url}/`)).split("\n")[0]);
const ok = /sess=1/.test((await b.leggi(CAPO)).split("\n")[0]!);
const mode = (await import("node:fs")).statSync(join(d, "profilo", "jarvis-cookie-sessione.json")).mode & 0o777;
console.log(ok && mode === 0o600 ? "ok: la sessione sopravvive, file a 600" : `NO (file ${mode.toString(8)})`);
await b.chiudi(); srv.stop(true); process.exit(ok && mode === 0o600 ? 0 : 1);
