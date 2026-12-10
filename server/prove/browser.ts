// Prova del browser di Jarvis senza agente, su una pagina locale: albero con i ref (anche
// nell'iframe), foto, clic per ref e per coordinate, scrittura, tasti, scorrere, menu,
// indietro, attesa, campo password rifiutato, dietro le quinte e poi in vista; poi due "agenti" insieme, ognuno nella sua finestra.
// Profilo temporaneo. Uso: bun server/prove/browser.ts [cartella per la foto]
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Browser, CAPO } from "../browser/index.ts";

const PAGINA = `<!doctype html><meta charset="utf-8"><title>Prova</title>
<style>body{font:16px sans-serif;margin:24px} #menu{display:none} #voce:hover #menu{display:block} .alto{height:1600px}</style>
<h1>Negozio di prova</h1>
<button onclick="document.getElementById('esito').textContent='cliccato'">Aggiungi</button> <span id="esito"></span>
<p><input id="cerca" placeholder="Cerca un prodotto"> <input type="password" placeholder="Password"></p>
<select aria-label="Taglia"><option>S</option><option>M</option><option>L</option></select>
<div id="voce">Categorie <div id="menu"><a href="#scarpe">Scarpe</a></div></div>
<canvas id="tela" width="200" height="80" style="border:1px solid #888" onclick="this.dataset.preso='si'"></canvas>
<iframe srcdoc="<button onclick=&quot;this.textContent='fatto'&quot;>Dentro</button>" style="height:60px"></iframe>
<p><a href="/due">Vai alla seconda pagina</a></p><div class="alto"></div><p id="fondo">Fine pagina</p>
<script>setTimeout(()=>{const p=document.createElement('p');p.textContent='Caricato dopo';document.body.prepend(p)},1500)</script>`;

const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => new Response(new URL(r.url).pathname === "/due" ? "<title>Due</title><p>Seconda</p>" : new URL(r.url).pathname === "/verifica" ? "<title>DuckDuckGo</title><p>Unfortunately, bots use DuckDuckGo too. Please complete the following challenge to confirm this search was made by a human.</p>" : PAGINA, { headers: { "content-type": "text/html; charset=utf-8" } }) });
const url = `http://127.0.0.1:${srv.port}/`;
const d = mkdtempSync(join(tmpdir(), "jarvis-browser-"));
const b = new Browser(join(d, "profilo"), join(d, "download"), (chi) => (chi === CAPO ? { nome: "Jarvis", colore: "#3B82F6" } : { nome: "Ada", colore: "#F472B6" }), {
  azione: () => {},
  chiuso: () => console.log("chiuso"),
  mostra: () => {},
  permesso: async (t) => { console.log("PERMESSO?", t, "-> no"); return false; },
  dietro: () => true,
  verifica: async () => { verifiche++; return "Pagina messa davanti all'utente."; },
});
let verifiche = 0;
let ok = 0, ko = 0;
const verifica = (nome: string, v: boolean, extra = "") => { v ? ok++ : ko++; console.log(`${v ? "ok " : "NO "} ${nome}${extra ? `: ${extra}` : ""}`); };
const ref = (albero: string, re: RegExp) => albero.split("\n").find((r) => re.test(r))?.match(/\[ref=([\w]+)\]/)?.[1];
const valore = (sel: string, js = "e.textContent") => (b as unknown as { schede: Map<string, import("playwright-core").Page> }).schede.get(CAPO)!.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return ${js}})()`);

const t0 = performance.now();
const albero = await b.apri(CAPO, url);
verifica("apri e albero con i ref", /\[ref=e\d+\]/.test(albero), `${Math.round(performance.now() - t0)} ms, ${albero.length} caratteri`);
verifica("dietro le quinte: nessuna finestra", !b.visibile());
const vivo = await b.dalVivo(CAPO);
verifica("vista dal vivo: un fotogramma jpeg", !!vivo && vivo.img[0] === 0xff && vivo.img[1] === 0xd8 && vivo.url === url);
verifica("vista dal vivo: al massimo una foto ogni 400 ms", (await b.dalVivo(CAPO)) === vivo);
const fotoPagina = await b.foto(CAPO, {});
const fotoBottone = await b.foto(CAPO, { testo: "Aggiungi" });
verifica("foto da tenere: pagina e un solo elemento", fotoPagina.img.length > fotoBottone.img.length && fotoBottone.img.length > 500, `${fotoPagina.img.length} e ${fotoBottone.img.length} byte`);
const piccola = await b.foto(CAPO, { testo: "Fine pagina" });
verifica("foto da tenere: una riga di testo diventa il blocco intorno", piccola.img.length > fotoBottone.img.length, `${piccola.img.length} byte`);
{
  // l'utente usa la pagina dalla lavagna: clic sul bottone e testo nel campo, con le sue mani
  const pg = (b as unknown as { schede: Map<string, import("playwright-core").Page> }).schede.get(CAPO)!;
  await pg.evaluate(() => scrollTo(0, 0)); // la foto di prima ha fatto scorrere la pagina
  const r = await pg.locator("button", { hasText: "Aggiungi" }).boundingBox();
  await b.usa(CAPO, { tipo: "clic", x: r!.x + r!.width / 2, y: r!.y + r!.height / 2 });
  verifica("l'utente clicca dalla lavagna", (await valore("#esito")) === "cliccato");
  await pg.evaluate(() => (document.getElementById("esito")!.textContent = ""));
  const c = await pg.locator("#cerca").boundingBox();
  await b.usa(CAPO, { tipo: "clic", x: c!.x + 5, y: c!.y + 5 });
  await b.usa(CAPO, { tipo: "testo", testo: "ab" });
  await b.usa(CAPO, { tipo: "tasto", tasto: "Backspace" });
  await b.usa(CAPO, { tipo: "tasto", tasto: "rm -rf" });
  verifica("l'utente scrive dalla lavagna, tasti strani ignorati", (await valore("#cerca", "e.value")) === "a");
  await pg.evaluate(() => { (document.getElementById("cerca") as HTMLInputElement).value = ""; });
}
verifica("foto da tenere: pagina intera più alta", (await b.foto(CAPO, { intera: true })).img.length > fotoPagina.img.length);
verifica("iframe nell'albero", /button "Dentro" \[ref=f\d+e\d+\]/.test(albero));
const foto = await b.guarda(CAPO);
if (process.argv[2]) writeFileSync(join(process.argv[2], "browser-guarda.jpg"), Buffer.from(foto.data, "base64"));
verifica("foto della pagina", foto.data.length > 5000, foto.testo.match(/di (\d+ × \d+)/)?.[1]);

console.log("  ", await b.clicca(CAPO, { ref: ref(albero, /button "Aggiungi"/) }));
verifica("clic per ref", (await valore("#esito")) === "cliccato");
const tela = await valore("#tela", "(()=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()") as [number, number];
await b.clicca(CAPO, { x: tela[0], y: tela[1] });
verifica("clic per coordinate (canvas)", (await valore("#tela", "e.dataset.preso")) === "si");
await b.clicca(CAPO, { ref: ref(await b.leggi(CAPO), /button "Dentro"/) });
verifica("clic dentro l'iframe", /button "fatto"/.test(await b.leggi(CAPO)));
await b.scrivi(CAPO, { ref: ref(await b.leggi(CAPO), /textbox "Cerca un prodotto"/), scrivi: "scarpe rosse", invio: false });
verifica("scrivi", (await valore("#cerca", "e.value")) === "scarpe rosse");
await b.tasto(CAPO, "ControlOrMeta+a Backspace");
verifica("tasti", (await valore("#cerca", "e.value")) === "");
const pw = await b.scrivi(CAPO, { ref: ref(await b.leggi(CAPO), /textbox "Password"/), scrivi: "segreta", invio: false });
verifica("password rifiutata", /password/.test(pw) && (await valore("input[type=password]", "e.value")) === "");
await b.scegli(CAPO, { ref: ref(await b.leggi(CAPO), /combobox "Taglia"/), valori: ["L"] });
verifica("menu a tendina", (await valore("select", "e.value")) === "L");
await b.clicca(CAPO, { testo: "Categorie", modo: "sopra" });
const sopra = await b.leggi(CAPO, "interattivi"); verifica("passa sopra", /link "Scarpe"/.test(sopra), /link "Scarpe"/.test(sopra) ? "" : sopra.split("\n").slice(4, 14).join(" / "));
verifica("attendi un testo", /Comparso/.test(await b.attendi(CAPO, "Caricato dopo")));
await b.scorri(CAPO, { direzione: "giu", quanto: 20 });
verifica("scorri", ((await valore("html", "window.scrollY")) as number) > 1000);
await b.clicca(CAPO, { testo: "Vai alla seconda pagina" });
await b.naviga(CAPO, "indietro");
verifica("indietro", /Pagina: Prova/.test(await b.leggi(CAPO)));

// schede: una nuova accanto, si passa dall'una all'altra, si chiude
await b.gestisciSchede(CAPO, "nuova", undefined, `${url}due`);
let el = await b.gestisciSchede(CAPO, "elenco");
verifica("nuova scheda, attiva", /1\. Prova/.test(el) && /2\. Due .*<- attiva/.test(el));
await b.gestisciSchede(CAPO, "vai", 1);
verifica("passa alla scheda 1", /Pagina: Prova/.test(await b.leggi(CAPO)));
await b.gestisciSchede(CAPO, "chiudi", 2);
el = await b.gestisciSchede(CAPO, "elenco");
verifica("chiusa la scheda 2", !/2\./.test(el) && /1\. Prova .*<- attiva/.test(el));
await b.gestisciSchede(CAPO, "nuova", undefined, `${url}due`);
await b.gestisciSchede(CAPO, "vai", 1);

const pw2 = await b.scrivi(CAPO, { ref: ref(await b.leggi(CAPO), /textbox "Password"/), scrivi: "x", invio: false });
verifica("password: la finestra compare sulla stessa pagina", b.visibile() && /davanti/.test(pw2) && /Pagina: Prova/.test(await b.leggi(CAPO)));
verifica("in vista con tutte le schede", /1\. Prova .*<- attiva\n2\. Due/.test(await b.gestisciSchede(CAPO, "elenco")));

// verifica anti-robot: si passa all'utente, e l'agente lo sa
const v1 = await b.apri(CAPO, `${url}verifica`);
verifica("verifica anti-robot passata all'utente", verifiche === 1 && /^ATTENZIONE: .*verifica anti-robot/.test(v1) && /Pagina messa davanti/.test(v1));
const v2 = await b.apri(CAPO, url);
verifica("pagina normale senza avviso", verifiche === 1 && !/ATTENZIONE/.test(v2));

// due insieme: Ada apre un'altra pagina nella sua finestra
const ADA = "vendite/ada";
const a = await b.apri(ADA, `${url}due`);
verifica("seconda finestra", b.finestre().length === 2 && /Pagina: Due/.test(a));
await b.gestisciSchede(ADA, "nuova", undefined, url);
verifica("le schede di Ada sono sue", /2\. Prova/.test(await b.gestisciSchede(ADA, "elenco")) && !/3\./.test(await b.gestisciSchede(CAPO, "elenco")));
await b.chiudi(ADA);
verifica("chiusa la seconda", b.finestre().join() === CAPO);
await b.chiudi();
srv.stop(true);
console.log(`\n${ok} ok, ${ko} no`);
process.exit(ko ? 1 : 0);
