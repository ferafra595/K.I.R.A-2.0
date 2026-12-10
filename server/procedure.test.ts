import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { elencoProcedure, salvaProcedura, togliProcedura } from "./procedure.ts";

test("salva una procedura per tutti gli agenti e come skill di Claude, poi la aggiorna e la toglie", () => {
  const c = mkdtempSync(join(tmpdir(), "jv-proc-"));
  expect(() => salvaProcedura(c, { titolo: "  ", quando: "x", passi: "1. a" })).toThrow();
  expect(salvaProcedura(c, { titolo: "Report settimanale delle ads", quando: "quando chiede \"com'è andata la settimana\"", passi: "1. Apri Gestione inserzioni\n2. Leggi spesa e CPA" }))
    .toBe("Salvata la procedura procedure/report-settimanale-delle-ads.md.");
  expect(readFileSync(join(c, "procedure", "report-settimanale-delle-ads.md"), "utf8")).toContain("> quando chiede \"com'è andata la settimana\"");
  expect(readFileSync(join(c, "procedure", "INDICE.md"), "utf8")).toContain("- [Report settimanale delle ads](report-settimanale-delle-ads.md): quando chiede");
  const skill = readFileSync(join(c, ".claude", "skills", "report-settimanale-delle-ads", "SKILL.md"), "utf8");
  expect(skill).toStartWith("---\nname: report-settimanale-delle-ads\ndescription: \"Report settimanale delle ads. Usala quando: quando chiede \\\"com'è andata la settimana\\\"\"\n---");
  expect(Bun.YAML.parse(skill.split("---")[1]!)).toMatchObject({ name: "report-settimanale-delle-ads" });

  expect(salvaProcedura(c, { titolo: "Report settimanale delle ads", quando: "ogni lunedì", passi: "1. nuovo" })).toStartWith("Aggiornata");
  expect(elencoProcedure(c)).toEqual([{ nome: "report-settimanale-delle-ads", titolo: "Report settimanale delle ads", descrizione: "ogni lunedì" }]);

  expect(() => togliProcedura(c, "non-esiste")).toThrow(/report-settimanale/);
  togliProcedura(c, "Report settimanale delle ads");
  expect(elencoProcedure(c)).toEqual([]);
  expect(existsSync(join(c, ".claude", "skills", "report-settimanale-delle-ads"))).toBe(false);
  expect(readdirSync(join(c, "procedure", ".archivio"))).toHaveLength(1);
});
