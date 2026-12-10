import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { integritaGiusta, PLAYWRIGHT, VERSIONE_PLAYWRIGHT } from "./playwright.ts";

test("il pacchetto scaricato si accetta solo con lo sha512 pubblicato", () => {
  const f = join(mkdtempSync(join(tmpdir(), "jarvis-pw-")), "p.tgz");
  writeFileSync(f, "contenuto finto");
  const giusta = `sha512-${createHash("sha512").update("contenuto finto").digest("base64")}`;
  expect(integritaGiusta(f, giusta)).toBe(true);
  expect(integritaGiusta(f)).toBe(false); // non è il pacchetto vero
});

test("la versione scaricata è quella del lockfile", async () => {
  const lock = await Bun.file(join(import.meta.dir, "../../bun.lock")).text();
  expect(lock).toContain(`"playwright-core@${VERSIONE_PLAYWRIGHT}"`);
  expect(lock).toContain(PLAYWRIGHT.integrita);
  expect(PLAYWRIGHT.url).toContain(`playwright-core-${VERSIONE_PLAYWRIGHT}.tgz`);
});
