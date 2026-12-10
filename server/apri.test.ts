import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { comandoApri } from "./apri.ts";

const fuori = mkdtempSync(join(tmpdir(), "jarvis-fuori-"));
const base = mkdtempSync(join(tmpdir(), "jarvis-apri-"));
mkdirSync(join(base, "progetti/opsent"), { recursive: true });
mkdirSync(join(base, "Finta.app"));
writeFileSync(join(base, "progetti/opsent/idee.md"), "# idee");
writeFileSync(join(base, "via.command"), "echo");
writeFileSync(join(fuori, "segreto.txt"), "x");
symlinkSync(join(fuori, "segreto.txt"), join(base, "link.txt"));
afterAll(() => { rmSync(base, { recursive: true }); rmSync(fuori, { recursive: true }); });

test("mostra un file nel Finder", () => {
  const r = comandoApri(base, "progetti/opsent/idee.md", "mostra", "darwin");
  expect(r.cmd[0]).toBe("open");
  expect(r.cmd[1]).toBe("-R");
  expect(r.rel).toBe("progetti/opsent/idee.md");
});

test("una cartella si apre, anche con il percorso assoluto", () => {
  const r = comandoApri(base, join(base, "progetti/opsent"), "mostra", "darwin");
  expect(r.cmd).toEqual(["open", expect.stringContaining(join("progetti", "opsent"))]);
});

test("niente fuori dalla cartella di lavoro", () => {
  expect(() => comandoApri(base, "../", "mostra", "darwin")).toThrow();
  expect(() => comandoApri(base, fuori, "mostra", "darwin")).toThrow();
  expect(() => comandoApri(base, "link.txt", "apri", "darwin")).toThrow(/dentro la cartella/);
});

test("mai programmi o script", () => {
  expect(() => comandoApri(base, "via.command", "apri", "darwin")).toThrow(/non è un documento/);
  expect(comandoApri(base, "via.command", "mostra", "darwin").cmd[1]).toBe("-R");
  expect(comandoApri(base, "Finta.app", "apri", "darwin").cmd[1]).toBe("-R");
  expect(comandoApri(base, "progetti/opsent/idee.md", "apri", "darwin").cmd).toEqual(["open", expect.stringContaining("idee.md")]);
});
