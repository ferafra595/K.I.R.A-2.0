// Procedure: "ricordati come si fa". Il capo scrive come ha fatto un lavoro che tornerà,
// e la volta dopo lo rifà uguale senza ripartire da zero.
//
// Ogni procedura è procedure/<nome>.md nella cartella di lavoro (la leggono tutti gli agenti),
// con un indice; per Claude anche .claude/skills/<nome>/SKILL.md, che Claude Code carica da solo
// come skill del progetto. Togliere una procedura la sposta in procedure/.archivio, non cancella.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Procedura { nome: string; titolo: string; descrizione: string }

export function nomeProcedura(v: string) {
  return v.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

const una = (t: string) => t.replace(/\s+/g, " ").trim();

/** Le procedure salvate, dall'intestazione dei file. */
export function elencoProcedure(cartella: string): Procedura[] {
  const dir = join(cartella, "procedure");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "INDICE.md").sort().map((f) => {
    const righe = readFileSync(join(dir, f), "utf8").split("\n");
    const titolo = (righe.find((r) => r.startsWith("# ")) ?? f).replace(/^# /, "").trim();
    const descrizione = righe.find((r) => r.startsWith("> "))?.slice(2).trim() ?? "";
    return { nome: f.slice(0, -3), titolo, descrizione };
  });
}

function scriviIndice(cartella: string) {
  const lista = elencoProcedure(cartella);
  writeFileSync(join(cartella, "procedure", "INDICE.md"), [
    "# Procedure",
    "",
    "Come si fanno i lavori che tornano. Prima di un compito guarda se ce n'è una che c'entra e seguila.",
    "",
    ...lista.map((p) => `- [${p.titolo}](${p.nome}.md): ${p.descrizione}`),
    "",
  ].join("\n"));
}

export function salvaProcedura(cartella: string, a: { titolo: string; quando: string; passi: string }): string {
  const titolo = una(a.titolo).slice(0, 80);
  const quando = una(a.quando).slice(0, 300);
  const passi = a.passi.trim().slice(0, 20_000);
  const nome = nomeProcedura(titolo);
  if (!nome) throw new Error("serve un titolo");
  if (!quando) throw new Error("serve quando usarla");
  if (!passi) throw new Error("servono i passi");
  const dir = join(cartella, "procedure");
  mkdirSync(dir, { recursive: true });
  const esiste = existsSync(join(dir, `${nome}.md`));
  writeFileSync(join(dir, `${nome}.md`), `# ${titolo}\n\n> ${quando}\n\n${passi}\n`);
  scriviIndice(cartella);
  // la skill di Claude Code: stesso testo, con nome e descrizione che Claude usa per sceglierla
  const skill = join(cartella, ".claude", "skills", nome);
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), [
    "---",
    `name: ${nome}`,
    `description: ${JSON.stringify(`${titolo}. Usala quando: ${quando}`)}`,
    "---",
    "",
    `# ${titolo}`,
    "",
    passi,
    "",
    `<!-- Procedura di Jarvis: la copia per tutti gli agenti è procedure/${nome}.md -->`,
    "",
  ].join("\n"));
  return `${esiste ? "Aggiornata" : "Salvata"} la procedura procedure/${nome}.md.`;
}

export function togliProcedura(cartella: string, nome: string): string {
  const n = nomeProcedura(nome);
  const dir = join(cartella, "procedure");
  const f = join(dir, `${n}.md`);
  if (!n || !existsSync(f)) throw new Error(`nessuna procedura "${nome}": ${elencoProcedure(cartella).map((p) => p.nome).join(", ") || "non ce ne sono"}`);
  const archivio = join(dir, ".archivio");
  mkdirSync(archivio, { recursive: true });
  renameSync(f, join(archivio, `${n}-${Date.now()}.md`));
  // la skill è una copia: il testo resta nell'archivio
  rmSync(join(cartella, ".claude", "skills", n), { recursive: true, force: true });
  scriviIndice(cartella);
  return `Procedura ${n} tolta (resta in procedure/.archivio).`;
}
