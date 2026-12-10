// Aspetto dell'HUD scelto dall'utente: colori degli stati, forma a riposo (sfera o un logo SVG
// della cartella di lavoro), pannelli a schermo intero, densità dei punti.
import { existsSync, realpathSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import type { Config } from "./config.ts";
import { FORME_RIPOSO, type FormaRiposo, type InfoAspetto } from "./protocollo.ts";

export const CHIAVI_COLORI = ["riposo", "ascolto", "ragiona", "azione", "permesso", "parla", "errore"] as const;
export type ChiaveColore = (typeof CHIAVI_COLORI)[number];

const TIPI_LOGO: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png" };
const MAX_LOGO = 2 * 1024 * 1024;

/** Solo colori "#RRGGBB" e solo per gli stati noti. */
export function coloriValidi(v: unknown): Partial<Record<ChiaveColore, string>> {
  const out: Partial<Record<ChiaveColore, string>> = {};
  if (typeof v !== "object" || v === null) return out;
  for (const k of CHIAVI_COLORI) {
    const c = (v as Record<string, unknown>)[k];
    if (typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c.trim())) out[k] = c.trim().toUpperCase();
  }
  return out;
}

/** "si", "sì", true, "yes" -> true; tutto il resto che sembra un no -> false; altrimenti il default. */
export function siNo(v: unknown, base: boolean): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v !== "string") return base;
  const s = v.trim().toLowerCase();
  if (["si", "sì", "yes", "true", "on"].includes(s)) return true;
  if (["no", "false", "off"].includes(s)) return false;
  return base;
}

/** Il file del logo, solo dentro la cartella di lavoro (anche seguendo i link), SVG o PNG, al massimo 2 MB. */
export function fileLogo(cartella: string, percorso: string): { percorso: string; tipo: string; versione: number } | null {
  if (!percorso) return null;
  try {
    const base = realpathSync(cartella);
    const p = resolve(base, percorso.replace(/^\/+/, ""));
    if (!existsSync(p)) return null;
    const vero = realpathSync(p);
    if (vero !== base && !vero.startsWith(base + sep)) return null;
    const tipo = TIPI_LOGO[extname(vero).toLowerCase()];
    const st = statSync(vero);
    if (!tipo || !st.isFile() || st.size > MAX_LOGO) return null;
    return { percorso: vero, tipo, versione: Math.round(st.mtimeMs) };
  } catch {
    return null;
  }
}

/** Il messaggio per l'HUD. Se il logo manca o non è valido, resta la sfera. */
export function infoAspetto(config: Config, cartella: string): InfoAspetto {
  const h = config.hud;
  const logo = h.forma_riposo === "logo" ? fileLogo(cartella, h.logo) : null;
  return {
    colori: coloriValidi(h.colori),
    forma: logo ? "logo" : h.forma_riposo === "logo" ? "sfera" : h.forma_riposo,
    logo: logo ? `/hud/logo?v=${logo.versione}` : undefined,
    pannelli: h.pannelli,
    densita: h.densita,
  };
}

/** Aggiorna `hud` dalla pagina delle Impostazioni (solo chiavi note, con i tipi giusti). */
export function applicaHud(h: Config["hud"], mod: unknown): Config["hud"] {
  if (typeof mod !== "object" || mod === null) return h;
  const m = mod as Record<string, unknown>;
  const out = { ...h, colori: { ...h.colori } };
  if (m.colori !== undefined) {
    // un colore vuoto torna al default
    out.colori = { ...out.colori, ...coloriValidi(m.colori) };
    for (const k of CHIAVI_COLORI) if ((m.colori as Record<string, unknown>)?.[k] === "") delete out.colori[k];
  }
  if (FORME_RIPOSO.includes(m.forma_riposo as FormaRiposo)) out.forma_riposo = m.forma_riposo as FormaRiposo;
  if (typeof m.logo === "string") out.logo = m.logo.trim().slice(0, 200);
  if (m.pannelli !== undefined) out.pannelli = siNo(m.pannelli, out.pannelli);
  if (m.densita === "bassa" || m.densita === "media" || m.densita === "alta") out.densita = m.densita;
  return out;
}
