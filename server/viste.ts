// Viste pronte sulla lavagna, chieste a voce senza passare dall'agente:
// "mostrami la memoria" (cosa ricorda Jarvis, con l'entità a forma di cervello) e
// "mostrami le squadre" (il quartier generale: ogni squadra con i suoi membri e cosa fanno).
// Sono widget normali della lavagna, con id che iniziano per "memoria-" o "squadre-".

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { radici } from "./memoria.ts";
import type { InfoMembro, InfoOperaio, InfoSquadra } from "./protocollo.ts";

export type DefWidget = Record<string, unknown>;

/** Comandi a voce per le viste. */
export function vistaChiesta(t: string): "memoria" | "squadre" | null {
  // "ok, allora puoi mostrarmi...": le parole di cortesia davanti non contano
  t = t.replace(/[,.!?;:]/g, " ").replace(/\s+/g, " ").trim();
  for (let prima = ""; prima !== t;) { prima = t; t = t.replace(/^(ok|okay|allora|e|bene|perfetto|grazie|jarvis|per favore|puoi|potresti|mi|nel frattempo) /, ""); }
  if (t.split(" ").length > 9) return null;
  const apri = /^(mostra|mostrami|mostrarmi|mostri|fammi vedere|farmi vedere|fai vedere|apri|vediamo|voglio vedere|fammi un giro)\b/;
  if (!apri.test(t)) return null;
  if (/\b(memoria|ricordi|cervello)$/.test(t)) return "memoria";
  // le squadre e gli operai al lavoro (non quello che hanno fatto: il sito, un file)
  if (/\b(sito|file|pagina|codice|progetto|risultato)\b/.test(t)) return null;
  if (/\b(squadre|squadra|agenti|team|operai|operaio|quartier generale|headquarter)( (come|che) (sta|stanno|lavora|lavorano)( lavorando)?| al lavoro| lavorare)?$/.test(t)) return "squadre";
  if (/\b(il )?lavoro (dell'?|degli |delle |della )?(operai|operaio|squadre|squadra|agenti)$/.test(t)) return "squadre";
  return null;
}

interface FileMemoria { nome: string; righe: number; parole: number; quando: number; testo: string }

function leggiCartella(base: string, cartella: string, out: FileMemoria[], profondita = 0) {
  if (!existsSync(cartella) || profondita > 3) return;
  for (const voce of readdirSync(cartella, { withFileTypes: true })) {
    if (voce.name.startsWith(".")) continue;
    const p = join(cartella, voce.name);
    if (voce.isDirectory()) { leggiCartella(base, p, out, profondita + 1); continue; }
    if (!voce.isFile() || !/\.(md|txt)$/i.test(voce.name)) continue;
    try {
      const st = statSync(p);
      if (st.size > 2_000_000) continue;
      const testo = readFileSync(p, "utf8");
      out.push({ nome: relative(base, p), righe: testo.split("\n").filter((r) => r.trim()).length, parole: testo.split(/\s+/).filter(Boolean).length, quando: st.mtimeMs, testo });
    } catch { /* file sparito o illeggibile */ }
  }
}

function quandoUmano(ms: number, adesso = Date.now()) {
  const g = Math.floor((adesso - ms) / 86_400_000);
  if (g <= 0) return "oggi";
  if (g === 1) return "ieri";
  if (g < 30) return `${g} giorni fa`;
  return new Date(ms).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
}

const MAX_NODI = 60;
const LEGAMI_PER_NODO = 4;

/**
 * Il "secondo cervello": ogni file di memoria/ e di procedure/ è un nodo, grande quanto il testo,
 * e due file sono collegati quando hanno parole in comune (le stesse radici di `richiamo`).
 * Ogni nodo tiene i suoi legami più forti, così il grafo resta leggibile.
 */
export function grafoMemoria(ricordi: FileMemoria[], procedure: FileMemoria[]) {
  const tutti = [...ricordi.map((f) => ({ f, gruppo: "ricordo" })), ...procedure.map((f) => ({ f, gruppo: "procedura" }))]
    .sort((a, b) => b.f.quando - a.f.quando).slice(0, MAX_NODI);
  const etichetta = (nome: string) => nome.replace(/\.(md|txt)$/i, "").split(/[\\/]/).filter((x) => !/^(memoria|procedure)$/.test(x)).join("/") || nome;
  const parole = tutti.map(({ f }) => radici(`${etichetta(f.nome)} ${f.testo}`));
  const candidati: [number, number, number][] = [];
  for (let i = 0; i < tutti.length; i++) {
    for (let j = i + 1; j < tutti.length; j++) {
      let comuni = 0;
      for (const r of parole[i]!) if (parole[j]!.has(r)) comuni++;
      if (comuni >= 2) candidati.push([i, j, comuni]);
    }
  }
  // per ogni nodo i legami più forti; un legame resta se è tra i migliori di almeno uno dei due
  const tenuti = new Set<string>();
  for (let i = 0; i < tutti.length; i++) {
    candidati.filter(([a, b]) => a === i || b === i).sort((x, y) => y[2] - x[2]).slice(0, LEGAMI_PER_NODO)
      .forEach(([a, b]) => tenuti.add(`${a}-${b}`));
  }
  return {
    nodi: tutti.map(({ f, gruppo }) => ({ id: f.nome, etichetta: etichetta(f.nome), gruppo, peso: Math.max(1, f.parole) })),
    archi: candidati.filter(([a, b]) => tenuti.has(`${a}-${b}`)).map(([da, a, peso]) => ({ da, a, peso })),
  };
}

/** I widget della memoria: numeri, l'elenco dei file e l'ultimo ricordo. */
export function vistaMemoria(cartella: string, dirDiario: string, adesso = Date.now()): DefWidget[] {
  const ricordi: FileMemoria[] = [];
  leggiCartella(cartella, join(cartella, "memoria"), ricordi);
  const procedure: FileMemoria[] = [];
  leggiCartella(cartella, join(cartella, "procedure"), procedure);
  const veri = ricordi.filter((f) => !/INDICE\.md$/i.test(f.nome));
  const proc = procedure.filter((f) => !/INDICE\.md$/i.test(f.nome));
  const giorni = existsSync(dirDiario) ? readdirSync(dirDiario).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).length : 0;
  const parole = [...veri, ...proc].reduce((s, f) => s + f.parole, 0);
  const tutti = [...veri, ...proc].sort((a, b) => b.quando - a.quando);

  const w: DefWidget[] = [
    { id: "memoria-ricordi", tipo: "numero", titolo: "Ricordi", larghezza: 3, altezza: 1, dati: { valore: String(veri.length), unita: veri.length === 1 ? "file" : "file", nota: "in memoria/" } },
    { id: "memoria-procedure", tipo: "numero", titolo: "Procedure", larghezza: 3, altezza: 1, dati: { valore: String(proc.length), nota: "cose che so fare" } },
    { id: "memoria-diario", tipo: "numero", titolo: "Diario", larghezza: 3, altezza: 1, dati: { valore: String(giorni), unita: giorni === 1 ? "giorno" : "giorni", nota: "di conversazioni" } },
    { id: "memoria-parole", tipo: "numero", titolo: "Parole", larghezza: 3, altezza: 1, dati: { valore: parole >= 10000 ? `${(parole / 1000).toFixed(1)} k` : String(parole), nota: "scritte da me" } },
  ];
  if (tutti.length) {
    w.push({
      id: "memoria-grafo", tipo: "grafo", titolo: "Cosa ricordo", sottotitolo: "collegati dalle parole in comune", larghezza: 8, altezza: 3,
      dati: grafoMemoria(veri, proc),
    });
    const ultimo = tutti[0]!;
    const estratto = ultimo.testo.replace(/^#.*$/gm, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 600);
    w.push({ id: "memoria-ultimo", tipo: "nota", titolo: `Ultimo: ${ultimo.nome}`, sottotitolo: quandoUmano(ultimo.quando, adesso), larghezza: 4, altezza: 3, dati: { testo: estratto || "(vuoto)" } });
  } else {
    w.push({ id: "memoria-vuota", tipo: "nota", titolo: "Ancora niente", larghezza: 6, altezza: 2, dati: { testo: "Non ho ancora ricordi. Dimmi \"ricordati che...\" e li scrivo in memoria/; \"ricordati come si fa\" salva una procedura." } });
  }
  return w;
}

const STATO_DETTO: Record<string, string> = { lavora: "al lavoro", permesso: "aspetta un permesso", aspetta: "aspetta un collega", in_coda: "in coda", fermo: "libero", errore: "si è fermato" };

const STATO_OPERAIO: Record<InfoOperaio["stato"], InfoMembro["stato"]> = { lavora: "lavora", permesso: "permesso", finito: "fermo", errore: "errore" };

/** Gli operai come un gruppo in più del quartier generale: quelli al lavoro, e gli ultimi finiti. */
function gruppoOperai(operai: InfoOperaio[]): InfoSquadra | null {
  const vivi = operai.filter((o) => o.stato !== "finito");
  const scelti = [...vivi, ...operai.filter((o) => o.stato === "finito").slice(-Math.max(0, 4 - vivi.length))].slice(0, 8);
  if (!scelti.length) return null;
  return {
    id: "operai", nome: "Operai",
    membri: scelti.map((o) => {
      const fatti = o.passi.filter((p) => p === "fatto").length;
      const passo = o.nomiPassi?.[o.passi.indexOf("in_corso")];
      const compito = [`progetti/${o.nome}`, o.passi.length ? `${fatti}/${o.passi.length} passi` : "", passo ?? o.ultimo ?? ""].filter(Boolean).join(", ");
      return { id: `operaio/${o.id}`, nome: `#${o.id} ${o.nome}`, ruolo: "operaio", colore: "#F59E0B", stato: STATO_OPERAIO[o.stato], fa: o.fa, compito: o.stato === "finito" ? `ha finito ${compito}` : compito, coda: 0 };
    }),
  } as InfoSquadra;
}

/** Il quartier generale: Jarvis al centro, i membri delle squadre e gli operai intorno, come nuvole di punti che si muovono quando lavorano. */
export function vistaSquadre(tutte: InfoSquadra[], nome = "Jarvis", operai: InfoOperaio[] = []): DefWidget[] {
  const op = gruppoOperai(operai);
  const squadre = op ? [...tutte, op] : tutte;
  if (!squadre.length) {
    return [{ id: "squadre-vuote", tipo: "nota", titolo: "Nessuna squadra", larghezza: 6, altezza: 2, dati: { testo: "Non ci sono ancora squadre né operai al lavoro. Chiedimi per esempio: \"crea una squadra vendite con uno che controlla le ads e uno che scrive i post\"." } }];
  }
  const membri = squadre.flatMap((s) => s.membri);
  const quante = [tutte.length ? `${tutte.length} ${tutte.length === 1 ? "squadra" : "squadre"}` : "", op ? `${op.membri.length} ${op.membri.length === 1 ? "operaio" : "operai"}` : ""].filter(Boolean).join(", ");
  const al = membri.filter((m) => m.stato !== "fermo").length;
  // il quartier generale per primo e grande: le sfere dei membri devono leggersi da lontano
  const w: DefWidget[] = [{
    id: "squadre-arena", tipo: "arena", titolo: "Quartier generale", sottotitolo: tutte.length === 1 && !op && tutte[0]!.obiettivo ? `obiettivo: ${tutte[0]!.obiettivo}` : quante, larghezza: 12, altezza: 4, centro: true,
    dati: {
      centro: nome,
      gruppi: squadre.slice(0, 8).map((s) => ({
        nome: s.nome, obiettivo: s.obiettivo,
        membri: s.membri.map((m) => ({ nome: m.nome, ruolo: m.ruolo, stato: m.stato, fa: m.fa, colore: m.colore, compito: m.compito ? `${STATO_DETTO[m.stato] ?? m.stato}: ${m.compito}` : undefined, coda: m.coda })),
      })),
    },
  }, { id: "squadre-lavoro", tipo: "numero", titolo: "Al lavoro", larghezza: 3, altezza: 1, dati: { valore: String(al), nota: al ? `su ${membri.length}: ${quante}` : `tutti liberi: ${quante}` } }];
  // sotto, gli operai attivi: il loro piano, passo per passo (al massimo tre carte)
  const conPiano = operai.filter((x) => x.nomiPassi?.length);
  for (const o of [...conPiano.filter((x) => x.stato !== "finito"), ...conPiano.filter((x) => x.stato === "finito").reverse()].slice(0, 3)) {
    w.push({
      id: `squadre-operaio-${o.id}`, tipo: "compiti", titolo: `Operaio #${o.id}${o.stato === "finito" ? ", finito" : ""}`, sottotitolo: `progetti/${o.nome}`, larghezza: 3, altezza: 1,
      dati: { voci: o.nomiPassi!.slice(0, 30).map((t, i) => ({ testo: t, stato: o.passi[i] ?? "da_fare" })) },
    });
  }
  return w;
}
