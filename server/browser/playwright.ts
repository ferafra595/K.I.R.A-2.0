// La libreria che guida Chrome (playwright-core, Apache-2.0) non è dentro l'app: è il componente
// facoltativo "Controllo del browser", che l'utente scarica dalla configurazione guidata o dalle
// Impostazioni (mai da solo). Dentro l'eseguibile non funzionava comunque: cerca il suo
// package.json con un percorso calcolato, che `bun build --compile` lascia com'era sul computer
// che ha fatto il pacchetto, e su un altro Mac il server si fermava all'avvio.
//
// Versione fissata, e il file si controlla con lo sha512 pubblicato da npm (lo stesso di bun.lock)
// prima di estrarlo. Sta nei dati dell'app, fuori dalla cartella di lavoro: gli agenti non devono
// poter cambiare codice che gira dentro Jarvis.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { $ } from "bun";
import { datiApp } from "../config.ts";

type Playwright = typeof import("playwright-core");

export const VERSIONE_PLAYWRIGHT = "1.65.2";
export const PLAYWRIGHT = {
  url: `https://registry.npmjs.org/playwright-core/-/playwright-core-${VERSIONE_PLAYWRIGHT}.tgz`,
  integrita: "sha512-aHu9F46Mx5ha9iiB+VLZMUUtex3PBw4am9MHptc0IXaJhz++6YXsH96eEyThwCwMkIUiB8TdZcwXqnb3xKDzmA==",
  mb: 3.1,
};

export const MANCA_PLAYWRIGHT = "Il controllo del browser non è installato: si scarica dalle Impostazioni, sezione Modelli (circa 3 MB). Dillo all'utente.";

/** Nell'app (eseguibile compilato) solo il componente scaricato; in sviluppo anche node_modules. */
const nellApp = () => process.env.JARVIS_SIDECAR === "1";

export const cartellaPlaywright = () => join(datiApp(), "componenti", `playwright-core-${VERSIONE_PLAYWRIGHT}`);
const pacchetto = () => join(cartellaPlaywright(), "package");

export function playwrightScaricato() {
  return existsSync(join(pacchetto(), "package.json"));
}

/** Pronto da usare: scaricato, o (in sviluppo) in node_modules. */
export function playwrightPronto() {
  if (playwrightScaricato()) return true;
  if (nellApp()) return false;
  try { createRequire(import.meta.url).resolve("playwright-core"); return true; } catch { return false; }
}

let modulo: Playwright | null = null;

/** La libreria, o null se manca. */
export async function caricaPlaywright(): Promise<Playwright | null> {
  if (modulo) return modulo;
  if (playwrightScaricato()) modulo = createRequire(import.meta.url)(pacchetto()) as Playwright;
  else if (!nellApp()) modulo = await import("playwright-core").catch(() => null);
  return modulo;
}

/** Il file scaricato è quello pubblicato? (SRI: algoritmo-base64) */
export function integritaGiusta(file: string, attesa = PLAYWRIGHT.integrita) {
  const [algoritmo, valore] = attesa.split("-", 2) as [string, string];
  return createHash(algoritmo).update(readFileSync(file)).digest("base64") === valore;
}

/** Estrae il pacchetto già scaricato e controllato in `tgz`, poi lo mette al suo posto in un colpo solo. */
export async function installaPlaywright(tgz: string) {
  if (!integritaGiusta(tgz)) throw new Error("il file scaricato non è quello pubblicato su npm (sha512 diverso)");
  const dest = cartellaPlaywright(), nuova = `${dest}.nuova`;
  rmSync(nuova, { recursive: true, force: true });
  mkdirSync(nuova, { recursive: true });
  // tar c'è su macOS, Linux e Windows 10+ (bsdtar)
  await $`tar -xzf ${tgz} -C ${nuova}`.quiet();
  if (!existsSync(join(nuova, "package", "package.json"))) throw new Error("pacchetto incompleto");
  rmSync(dest, { recursive: true, force: true });
  renameSync(nuova, dest);
  rmSync(tgz, { force: true });
}
