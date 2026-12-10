import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Lavagna } from "./lavagna.ts";
import type { Widget } from "./protocollo.ts";

function prova() {
  const radice = mkdtempSync(join(tmpdir(), "jarvis-lavagna-"));
  const cartella = join(radice, "lavoro");
  mkdirSync(cartella);
  writeFileSync(join(cartella, "foto.png"), "x");
  writeFileSync(join(cartella, "clip.mp4"), "x");
  writeFileSync(join(cartella, "note.txt"), "uno\ndue\ntre\n");
  writeFileSync(join(radice, "segreto.txt"), "non si legge");
  symlinkSync(join(radice, "segreto.txt"), join(cartella, "scorciatoia.txt"));
  let ultimo: Widget[] = [];
  const l = new Lavagna(cartella, (w) => { ultimo = w; });
  return { l, ultimo: () => ultimo };
}

test("lavagna: mette, aggiorna con lo stesso id, toglie, pulisce", () => {
  const { l, ultimo } = prova();
  const id = l.metti({ tipo: "barre", titolo: "A", dati: { etichette: ["x", "y"], valori: [1, 2] } });
  expect(ultimo().length).toBe(1);
  expect(ultimo()[0]!.larghezza).toBe(5); // misura di partenza del tipo
  l.metti({ id, tipo: "nota", titolo: "B", dati: { testo: "ciao" } });
  expect(ultimo().length).toBe(1);
  expect(ultimo()[0]!.tipo).toBe("nota");
  expect(l.togli(id)).toBe(true);
  expect(l.pulisci()).toBe(false);
});

test("lavagna: dati sbagliati e tipi sconosciuti vengono rifiutati", () => {
  const { l } = prova();
  expect(() => l.metti({ tipo: "radar", titolo: "x", dati: {} })).toThrow(/tipo sconosciuto/);
  expect(() => l.metti({ tipo: "barre", titolo: "x", dati: {} })).toThrow(/valori/);
  expect(() => l.metti({ tipo: "linee", titolo: "x", dati: { serie: [] } })).toThrow(/serie/);
});

test("lavagna: immagini e file solo dentro la cartella di lavoro", () => {
  const { l, ultimo } = prova();
  const id = l.metti({ tipo: "immagine", titolo: "foto", dati: { percorso: "foto.png" } });
  expect(l.file(id)?.tipo).toBe("image/png");
  l.metti({ tipo: "file", titolo: "note", dati: { percorso: "note.txt", righe: 2 } });
  expect(ultimo().at(-1)!.dati.contenuto).toBe("uno\ndue");
  expect(() => l.metti({ tipo: "file", titolo: "x", dati: { percorso: "../segreto.txt" } })).toThrow(/cartella di lavoro/);
  expect(() => l.metti({ tipo: "file", titolo: "x", dati: { percorso: "scorciatoia.txt" } })).toThrow(/dentro la cartella/);
  expect(() => l.metti({ tipo: "file", titolo: "x", dati: { percorso: "/etc/hosts" } })).toThrow();
  expect(() => l.metti({ tipo: "immagine", titolo: "x", dati: { percorso: "note.txt" } })).toThrow(/png/);
});

test("lavagna: video, galleria e media dell'html dalla cartella di lavoro", () => {
  const { l, ultimo } = prova();
  const v = l.metti({ tipo: "video", titolo: "clip", dati: { percorso: "clip.mp4", didascalia: "la ad", link: "https://esempio.it/ad" } });
  expect(l.file(v)?.tipo).toBe("video/mp4");
  expect(ultimo().at(-1)!.dati).toMatchObject({ didascalia: "la ad", link: "https://esempio.it/ad", ciclo: true });
  expect(() => l.metti({ tipo: "video", titolo: "x", dati: { percorso: "foto.png" } })).toThrow(/mp4/);
  // un link che non è http resta fuori
  l.metti({ id: v, tipo: "video", titolo: "clip", dati: { percorso: "clip.mp4", link: "javascript:alert(1)" } });
  expect(ultimo().at(-1)!.dati.link).toBeUndefined();

  const g = l.metti({ tipo: "galleria", titolo: "ads", dati: { elementi: [{ percorso: "foto.png", didascalia: "uno" }, "clip.mp4"] } });
  const el = ultimo().at(-1)!.dati.elementi as { src: string; video: boolean }[];
  expect(el.map((e) => e.video)).toEqual([false, true]);
  expect(el[1]!.src).toStartWith(`/lavagna/media/${g}/1`);
  expect(l.file(g, 1)?.tipo).toBe("video/mp4");
  expect(() => l.metti({ id: g, tipo: "galleria", titolo: "x", dati: { elementi: ["../segreto.txt"] } })).toThrow();
  // la galleria di prima resta servita
  expect(l.file(g, 0)?.tipo).toBe("image/png");

  const h = l.metti({ tipo: "html", titolo: "h", dati: { html: '<img src="media:foto"><img src="media:altro">', media: { foto: "foto.png" } } });
  expect(ultimo().at(-1)!.dati.html).toMatch(new RegExp(`src="/lavagna/media/${h}/0\\?v=\\d+"><img src="media:altro"`));
  l.togli(h);
  expect(l.file(h)).toBeNull();
});

test("lavagna: uno solo in evidenza", () => {
  const { l, ultimo } = prova();
  l.metti({ id: "a", tipo: "nota", titolo: "a", centro: true, dati: { testo: "a" } });
  l.metti({ id: "b", tipo: "nota", titolo: "b", centro: true, dati: { testo: "b" } });
  expect(ultimo().filter((w) => w.centro).map((w) => w.id)).toEqual(["b"]);
});

test("lavagna: «togli» e «pulisci lo schermo» la svuotano", async () => {
  const { Direttore } = await import("./direttore.ts");
  const { DEFAULT } = await import("./config.ts");
  let pulita = 0;
  const d = new Direttore({
    config: () => structuredClone(DEFAULT), voce: () => ({ dette: [], dici: async () => {}, interrompi() {} }) as never,
    cartella: "/tmp", fileSessioni: "/tmp/jarvis-test-sessioni.json", mcp: () => [], microfono: () => {}, svuotaOrecchie: () => {},
    pulisciLavagna: () => { pulita++; return true; },
  });
  const loc = (d as unknown as { locale: (c: string) => boolean }).locale.bind(d);
  expect(loc("togli")).toBe(true);
  expect(loc("Pulisci lo schermo")).toBe(true);
  expect(loc("togli il sale dalla lista")).toBe(false);
  expect(pulita).toBe(2);
});

test("compiti, cronologia e progresso: dati puliti, errori chiari", () => {
  let ultimi: unknown[] = [];
  const l = new Lavagna(mkdtempSync(join(tmpdir(), "jv-lav-")), (w) => { ultimi = w; });
  l.metti({ id: "lista", tipo: "compiti", titolo: "Sito", dati: { voci: ["Leggo il brief", { testo: "Scrivo", stato: "in_corso" }, { testo: "Provo", stato: "boh" }, { testo: "" }] } });
  const w = () => (ultimi as { id: string; dati: Record<string, unknown> }[]).find((x) => x.id === "lista")!;
  expect(w().dati.voci).toEqual([
    { testo: "Leggo il brief", stato: "da_fare", nota: undefined },
    { testo: "Scrivo", stato: "in_corso", nota: undefined },
    { testo: "Provo", stato: "da_fare", nota: undefined },
  ]);
  // stesso id: lo stesso widget, aggiornato
  l.metti({ id: "lista", tipo: "compiti", titolo: "Sito", dati: { voci: [{ testo: "Leggo il brief", stato: "fatto" }] } });
  expect(l.elenco()).toHaveLength(1);
  expect(w().dati.voci).toEqual([{ testo: "Leggo il brief", stato: "fatto", nota: undefined }]);
  expect(() => l.metti({ tipo: "compiti", titolo: "x", dati: {} })).toThrow(/voci/);

  l.metti({ id: "giorno", tipo: "cronologia", titolo: "Oggi", dati: { eventi: [{ quando: "9:00", titolo: "Riunione", stato: "adesso" }, { quando: "10", titolo: "" }, { titolo: "Dopo", stato: "mai" }] } });
  expect((l.elenco().find((x) => x.id === "giorno")!.dati.eventi as unknown[])).toEqual([
    { quando: "9:00", titolo: "Riunione", nota: undefined, stato: "adesso" },
    { quando: "", titolo: "Dopo", nota: undefined, stato: undefined },
  ]);

  const prima = Date.now();
  l.metti({ id: "timer", tipo: "progresso", titolo: "Pausa", dati: { secondi: 90 } });
  const t = l.elenco().find((x) => x.id === "timer")!.dati as { fine: number; inizio: number };
  expect(t.fine - t.inizio).toBe(90_000);
  expect(t.inizio).toBeGreaterThanOrEqual(prima);
  l.metti({ id: "barra", tipo: "progresso", titolo: "Disco", dati: { valore: 700, totale: 500, unita: "GB" } });
  expect(l.elenco().find((x) => x.id === "barra")!.dati).toMatchObject({ valore: 500, totale: 500, unita: "GB" });
  expect(() => l.metti({ tipo: "progresso", titolo: "x", dati: { valore: "tanto" } })).toThrow(/secondi/);
  expect(l.elenco().find((x) => x.id === "barra")!.altezza).toBe(1);
});

test("grafo e arena: dati puliti, archi per id o indice, errori chiari", () => {
  const { l, ultimo } = prova();
  l.metti({ tipo: "grafo", id: "g", titolo: "idee", dati: { nodi: ["a", { etichetta: "b", id: "B", peso: 3 }, { etichetta: "c", gruppo: "x" }], archi: [{ da: 0, a: "B" }, [1, 2, 2], { da: 0, a: 0 }, { da: 0, a: "nessuno" }] } });
  const g = ultimo()[0]!.dati as { nodi: { id: string; peso: number }[]; archi: number[][] };
  expect(g.nodi.map((n) => n.id)).toEqual(["a", "B", "c"]);
  expect(g.nodi[1]!.peso).toBe(3);
  expect(g.archi).toEqual([[0, 1, 1], [1, 2, 2]]);
  expect(() => l.metti({ tipo: "grafo", dati: { nodi: [] } })).toThrow(/dati.nodi/);
  l.metti({ tipo: "arena", id: "a", titolo: "hq", dati: { gruppi: [{ nome: "s", membri: [{ nome: "Ada", ruolo: "r", stato: "boh", colore: "red" }, { nome: "Bo", stato: "lavora", colore: "#AABBCC" }] }, { nome: "vuota", membri: [] }] } });
  const a = ultimo().find((w) => w.id === "a")!.dati as { centro: string; gruppi: { membri: { stato: string; colore?: string }[] }[] };
  expect(a.centro).toBe("Jarvis");
  expect(a.gruppi.length).toBe(1);
  expect(a.gruppi[0]!.membri.map((m) => [m.stato, m.colore])).toEqual([["fermo", undefined], ["lavora", "#AABBCC"]]);
});

test("lavagna: un sito della cartella di lavoro si mostra con i file della sua cartella, mai fuori", () => {
  const { l, ultimo } = prova();
  const cartella = (l as unknown as { cartella: string }).cartella;
  mkdirSync(join(cartella, "progetti", "sito", "stile"), { recursive: true });
  writeFileSync(join(cartella, "progetti", "sito", "index.html"), "<link rel=stylesheet href=stile/a.css>");
  writeFileSync(join(cartella, "progetti", "sito", "stile", "a.css"), "body{}");
  writeFileSync(join(cartella, "progetti", "sito", "dati.env"), "X=1");
  writeFileSync(join(cartella, "pagina.html"), "x");
  const id = l.metti({ tipo: "html", dati: { percorso: "progetti/sito/index.html" } });
  const src = String(ultimo()[0]!.dati.src);
  expect(src).toMatch(new RegExp(`^/lavagna/sito/${id}/\\d+/index\\.html$`));
  expect(l.fileSito(id, "index.html")?.tipo).toContain("text/html");
  expect(l.fileSito(id, "stile/a.css")?.tipo).toContain("text/css");
  // fuori dalla cartella del sito, tipi non ammessi, link simbolici che escono: niente
  expect(l.fileSito(id, "../../note.txt")).toBeNull();
  expect(l.fileSito(id, "%2e%2e/%2e%2e/foto.png")).toBeNull();
  expect(l.fileSito(id, "dati.env")).toBeNull();
  expect(l.fileSito("altro", "index.html")).toBeNull();
  // un .html nella radice esporrebbe tutta la cartella di lavoro
  expect(() => l.metti({ tipo: "html", dati: { percorso: "pagina.html" } })).toThrow();
  expect(() => l.metti({ tipo: "html", dati: { percorso: "note.txt" } })).toThrow();
  l.togli(id);
  expect(l.fileSito(id, "index.html")).toBeNull();
});
