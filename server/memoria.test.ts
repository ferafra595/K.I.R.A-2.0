import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Diario, radici, richiamo } from "./memoria.ts";
import { salvaProcedura } from "./procedure.ts";

test("radici: niente parole vuote, niente accenti, prime cinque lettere", () => {
  expect([...radici("Signore, che tempo fa a Bologna? Le campagne pubblicitarie!")]).toEqual(["tempo", "bolog", "campa", "pubbl"]);
});

test("con poca memoria passa tutto, con tanta solo quello che c'entra", () => {
  const c = mkdtempSync(join(tmpdir(), "jv-mem-"));
  expect(richiamo(c, "ciao")).toBe("");
  mkdirSync(join(c, "memoria"));
  writeFileSync(join(c, "memoria", "2026-12-01-sorella.md"), "La sorella dell'utente si chiama Giulia e vive a Torino.\n");
  writeFileSync(join(c, "memoria", "INDICE.md"), "# Memoria\n");
  salvaProcedura(c, { titolo: "Report delle campagne", quando: "quando chiede come vanno le campagne Meta", passi: "1. apri" });
  const poca = richiamo(c, "che ore sono");
  expect(poca).toContain("Giulia");
  expect(poca).toContain("procedura: Report delle campagne (procedure/report-delle-campagne.md)");
  expect(poca).not.toContain("# Memoria");

  for (let i = 0; i < 40; i++) writeFileSync(join(c, "memoria", `2026-11-${String(i).padStart(2, "0")}-x.md`), `Un fatto qualunque numero ${i} sulle abitudini di lettura e sul caffè.\n`);
  const tanta = richiamo(c, "come vanno le campagne su Meta?");
  expect(tanta).toContain("Report delle campagne");
  expect(tanta).not.toContain("Giulia");
  expect(richiamo(c, "chiama mia sorella Giulia")).toContain("Torino");
  expect(richiamo(c, "accendi la luce")).toBe("");
});

test("diario: annota per giorno, legge oggi e ieri, butta i giorni vecchi", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "jv-diario-")), "diario");
  const d = new Diario(dir);
  const oggi = new Date(2026, 11, 8, 18, 5);
  const ieri = new Date(2026, 11, 7, 9, 30);
  d.annota("utente", "Che tempo fa?", ieri);
  d.annota("jarvis", "Sole, signore.", ieri);
  d.annota("utente", "Ricordami   il dentista", oggi);
  expect(d.testo("ieri", 12_000, oggi)).toBe("Diario del 2026-12-07:\n09:30 Utente: Che tempo fa?\n09:30 Jarvis: Sole, signore.");
  expect(d.testo("oggi", 12_000, oggi)).toBe("Diario del 2026-12-08:\n18:05 Utente: Ricordami il dentista");
  expect(d.testo("2026-01-01", 12_000, oggi)).toBe("Niente nel diario del 2026-01-01.");
  expect(() => d.leggi("domani")).toThrow();
  expect(d.testo("ieri", 40, oggi)).toContain("solo le ultime righe");

  writeFileSync(join(dir, "2026-10-01.jsonl"), "");
  new Diario(dir).annota("utente", "nuovo giorno", oggi);
  expect(existsSync(join(dir, "2026-10-01.jsonl"))).toBe(false);
  expect(existsSync(join(dir, "2026-12-07.jsonl"))).toBe(true);
});
