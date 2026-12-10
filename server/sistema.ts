// Barra di stato dello schermo intero: cervello, batteria, meteo, eco.
// La batteria si legge dal sistema; il meteo da Open-Meteo (senza chiave) solo se l'utente
// ha scritto una città nelle Impostazioni. Nessun'altra richiesta in rete.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { InfoSistema } from "./protocollo.ts";

type Meteo = NonNullable<InfoSistema["meteo"]>;

/** Codici WMO di Open-Meteo, in breve. */
export function cielo(codice: number): string {
  if (codice === 0) return "sereno";
  if (codice <= 2) return "poco nuvoloso";
  if (codice === 3) return "nuvoloso";
  if (codice <= 48) return "nebbia";
  if (codice <= 57) return "pioviggine";
  if (codice <= 67) return "pioggia";
  if (codice <= 77) return "neve";
  if (codice <= 82) return "rovesci";
  if (codice <= 86) return "neve";
  return "temporale";
}

/** Percentuale e carica da `pmset -g batt` (macOS). */
export function leggiPmset(testo: string): InfoSistema["batteria"] {
  const m = /(\d+)%;\s*([\w ]+?);/.exec(testo);
  if (!m) return undefined;
  const stato = m[2]!.trim();
  // "AC attached; not charging" vale come attaccata alla corrente
  return { percento: Number(m[1]), carica: stato !== "discharging" };
}

async function batteria(): Promise<InfoSistema["batteria"]> {
  try {
    if (process.platform === "darwin") {
      const p = Bun.spawn(["pmset", "-g", "batt"], { stdout: "pipe", stderr: "ignore" });
      return leggiPmset(await new Response(p.stdout).text());
    }
    if (process.platform === "linux") {
      const base = "/sys/class/power_supply";
      const bat = existsSync(base) ? readdirSync(base).find((d) => d.startsWith("BAT")) : undefined;
      if (!bat) return undefined;
      const percento = Number(readFileSync(`${base}/${bat}/capacity`, "utf8").trim());
      const stato = readFileSync(`${base}/${bat}/status`, "utf8").trim();
      return Number.isFinite(percento) ? { percento, carica: stato !== "Discharging" } : undefined;
    }
  } catch {}
  return undefined;
}

const METEO_OGNI_MS = 15 * 60_000;

export class Sistema {
  private meteo: { citta: string; quando: number; dato?: Meteo } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private leggi: () => { cervello: string; eco: boolean; citta: string; lingua: string }, private invia: (i: InfoSistema) => void) {}

  avvia() {
    void this.aggiorna();
    this.timer = setInterval(() => void this.aggiorna(), 60_000);
  }

  ferma() { if (this.timer) clearInterval(this.timer); }

  async aggiorna() {
    const c = this.leggi();
    const [b, m] = await Promise.all([batteria(), this.tempo(c.citta.trim(), c.lingua)]);
    this.invia({ cervello: c.cervello, eco: c.eco, batteria: b, meteo: m });
  }

  private async tempo(citta: string, lingua: string): Promise<Meteo | undefined> {
    if (!citta) { this.meteo = null; return undefined; }
    if (this.meteo?.citta === citta && Date.now() - this.meteo.quando < METEO_OGNI_MS) return this.meteo.dato;
    this.meteo = { citta, quando: Date.now(), dato: this.meteo?.citta === citta ? this.meteo.dato : undefined };
    try {
      const segnale = AbortSignal.timeout(8000);
      const g = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=${encodeURIComponent(lingua)}&name=${encodeURIComponent(citta)}`, { signal: segnale });
      const luogo = ((await g.json()) as { results?: { latitude: number; longitude: number; name: string }[] }).results?.[0];
      if (!luogo) return undefined;
      const f = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${luogo.latitude}&longitude=${luogo.longitude}&current=temperature_2m,weather_code`, { signal: segnale });
      const ora = ((await f.json()) as { current?: { temperature_2m: number; weather_code: number } }).current;
      if (!ora) return undefined;
      this.meteo.dato = { gradi: Math.round(ora.temperature_2m), cielo: cielo(ora.weather_code), citta: luogo.name };
    } catch (e) {
      console.warn("jarvis: meteo non disponibile:", (e as Error).message);
    }
    return this.meteo.dato;
  }
}
