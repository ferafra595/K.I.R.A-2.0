import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifica } from "./direttore.ts";
import { grafoMemoria, vistaChiesta, vistaMemoria, vistaSquadre } from "./viste.ts";

test("le viste si chiedono a voce, solo con frasi corte", () => {
  expect(vistaChiesta("mostrami la memoria")).toBe("memoria");
  expect(vistaChiesta("fammi vedere la tua memoria")).toBe("memoria");
  expect(vistaChiesta("mostrami le squadre")).toBe("squadre");
  expect(vistaChiesta("fammi vedere gli agenti")).toBe("squadre");
  expect(vistaChiesta("mostrami il quartier generale")).toBe("squadre");
  expect(vistaChiesta("cerca la memoria ram del mac")).toBeNull();
  expect(vistaChiesta("mostrami quanta memoria usa chrome adesso sul mio computer")).toBeNull();
  expect(classifica("Mostrami la memoria.")).toBe("memoria");
  expect(classifica("mostrami le squadre")).toBe("squadre");
});

test("vista della memoria: numeri, il grafo dei file e l'ultimo ricordo", () => {
  const c = mkdtempSync(join(tmpdir(), "jarvis-viste-"));
  mkdirSync(join(c, "memoria"), { recursive: true });
  mkdirSync(join(c, "procedure"), { recursive: true });
  mkdirSync(join(c, "diario"), { recursive: true });
  writeFileSync(join(c, "memoria", "INDICE.md"), "# indice\n");
  writeFileSync(join(c, "memoria", "clienti.md"), "# Clienti\n\nRossi vuole dodici sedie.\n");
  writeFileSync(join(c, "procedure", "fattura.md"), "# Fattura\n1. apri\n2. scrivi\n");
  writeFileSync(join(c, "diario", "2026-12-08.jsonl"), "{}\n");
  const w = vistaMemoria(c, join(c, "diario"));
  const per = (id: string) => w.find((x) => x.id === id) as { dati: Record<string, unknown> } | undefined;
  expect(per("memoria-ricordi")?.dati.valore).toBe("1");
  expect(per("memoria-procedure")?.dati.valore).toBe("1");
  expect(per("memoria-diario")?.dati.valore).toBe("1");
  const g = per("memoria-grafo")?.dati as { nodi: { etichetta: string; gruppo: string }[] };
  expect(g.nodi.map((n) => `${n.gruppo}:${n.etichetta}`).sort()).toEqual(["procedura:fattura", "ricordo:clienti"]);
  expect(w.some((x) => x.id === "memoria-ultimo")).toBe(true);
  const vuota = vistaMemoria(mkdtempSync(join(tmpdir(), "jarvis-viste-")), "/nessuna");
  expect(vuota.some((x) => x.id === "memoria-vuota")).toBe(true);
});

test("grafo della memoria: legami dalle parole in comune, i più forti per nodo", () => {
  const f = (nome: string, testo: string, quando = 0) => ({ nome, righe: 1, parole: testo.split(" ").length, quando, testo });
  const g = grafoMemoria([
    f("memoria/clienti.md", "Rossi compra sedie e tavoli per il negozio di Milano"),
    f("memoria/negozio.md", "Il negozio di Milano vende sedie tavoli e lampade"),
    f("memoria/gatto.md", "Il gatto si chiama Fuffi e mangia alle otto"),
  ], [f("procedure/ordine.md", "Ordine sedie: scrivi a Rossi, conferma i tavoli")]);
  expect(g.nodi.map((n) => n.etichetta)).toEqual(["clienti", "negozio", "gatto", "ordine"]);
  const legami = g.archi.map((a) => [g.nodi[a.da]!.etichetta, g.nodi[a.a]!.etichetta].sort().join("+"));
  expect(legami).toContain("clienti+negozio");
  expect(legami).toContain("clienti+ordine");
  expect(legami.some((l) => l.includes("gatto"))).toBe(false);
});

test("vista delle squadre: l'arena con Jarvis al centro e i membri", () => {
  const w = vistaSquadre([{ id: "vendite", nome: "Vendite", obiettivo: "più clienti", membri: [
    { id: "vendite/anna", nome: "Anna", ruolo: "ads", colore: "#ff8800", stato: "lavora", coda: 0, compito: "controlla le campagne", passi: [] },
    { id: "vendite/bruno", nome: "Bruno", ruolo: "post", colore: "#00ff88", stato: "fermo", coda: 1, passi: [] },
  ] }], "Venerdì");
  const a = w.find((x) => x.id === "squadre-arena") as { tipo: string; sottotitolo: string; dati: { centro: string; gruppi: { membri: { nome: string; stato: string; compito?: string }[] }[] } };
  expect(a.tipo).toBe("arena");
  expect(a.sottotitolo).toContain("più clienti");
  expect(a.dati.centro).toBe("Venerdì");
  expect(a.dati.gruppi[0]!.membri[0]).toMatchObject({ nome: "Anna", stato: "lavora" });
  expect(a.dati.gruppi[0]!.membri[0]!.compito).toContain("controlla le campagne");
  expect(w.find((x) => x.id === "squadre-lavoro")?.dati).toMatchObject({ valore: "1" });
  expect(vistaSquadre([])[0]!.id).toBe("squadre-vuote");
});

test("vistaChiesta: gli operai e il lavoro, anche detto con cortesia davanti", () => {
  for (const t of ["ok puoi mostrarmi la squadra come sta lavorando", "allora mostrami il lavoro dell'operaio", "mostrami gli operai", "fammi vedere gli operai al lavoro", "jarvis, mi mostri le squadre?", "per favore mostrami il lavoro degli operai"]) expect(vistaChiesta(t)).toBe("squadre");
  for (const t of ["mostrami il sito che ha fatto l'operaio", "apri il file dell'operaio", "cerca un operaio edile a milano"]) expect(vistaChiesta(t)).toBeNull();
});

test("vistaSquadre: gli operai entrano nel quartier generale, con il piano di chi lavora", () => {
  const w = vistaSquadre([], "Jarvis", [
    { id: 1, nome: "idraulico-milano", stato: "lavora", passi: ["fatto", "in_corso", "da_fare"], nomiPassi: ["struttura", "stile", "controllo"], inizio: 0 },
    { id: 2, nome: "vecchio", stato: "finito", passi: [], inizio: 0 },
  ]);
  const arena = w.find((x) => x.id === "squadre-arena") as { sottotitolo: string; dati: { gruppi: { nome: string; membri: { nome: string; stato: string; compito?: string }[] }[] } };
  expect(arena.sottotitolo).toBe("2 operai");
  expect(arena.dati.gruppi[0]!.nome).toBe("Operai");
  expect(arena.dati.gruppi[0]!.membri.map((m) => m.stato)).toEqual(["lavora", "fermo"]);
  expect(arena.dati.gruppi[0]!.membri[0]!.compito).toBe("al lavoro: progetti/idraulico-milano, 1/3 passi, stile");
  const piano = w.find((x) => x.id === "squadre-operaio-1") as { tipo: string; dati: { voci: { testo: string; stato: string }[] } };
  expect(piano.tipo).toBe("compiti");
  expect(piano.dati.voci.map((v) => v.stato)).toEqual(["fatto", "in_corso", "da_fare"]);
  expect(vistaSquadre([], "Jarvis", [])[0]!.id).toBe("squadre-vuote");
});
