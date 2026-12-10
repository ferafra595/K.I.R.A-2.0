// PATH dell'utente. Un'app aperta dal Finder (o da un launcher su Linux) riceve un PATH minimo:
// npx e i CLI degli agenti non si troverebbero. Gli utenti installano dove capita (nvm, fnm, Volta,
// asdf, mise, pnpm, Homebrew, npm con un prefisso suo, gli installatori ufficiali...): non si
// indovina una cartella, si chiede alla shell dell'utente, come fa il suo terminale, sia il PATH sia
// dove stanno proprio i comandi che servono a Jarvis. Le cartelle note restano solo di riserva.
// Su Windows le app ricevono già il PATH dell'utente; lo si rilegge dal registro, così un agente
// installato dopo l'avvio si trova con "ricontrolla".
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";

const SEGNO = "__jarvis_path__";

/** I comandi che Jarvis lancia: dove la shell li trova, quella cartella entra nel PATH. */
export const CERCATI = ["npx", "node", "npm", "claude", "codex", "opencode", "grok", "ollama", "ffmpeg", "git", "uvx"];

/** Lo script per la shell dell'utente: il PATH tra due segni, poi una riga per comando trovato. */
export function scriptShell(shell: string): string {
  if (basename(shell) === "fish") {
    return `printf '%s%s%s\\n' ${SEGNO} (string join : $PATH) ${SEGNO}; for c in ${CERCATI.join(" ")}; command -v $c 2>/dev/null; end`;
  }
  return `printf '${SEGNO}%s${SEGNO}\\n' "$PATH"; for c in ${CERCATI.join(" ")}; do command -v "$c" 2>/dev/null; done`;
}

/** Dall'uscita della shell (che può avere righe in più dei file rc): le cartelle da aggiungere, in ordine. */
export function leggiShell(uscita: string): string[] {
  const m = new RegExp(`${SEGNO}(.*?)${SEGNO}`).exec(uscita);
  const dalPath = m?.[1] ? m[1].split(":") : [];
  // `command -v` dà il percorso dei programmi; alias e funzioni (nvm pigro) danno un nome: si saltano
  const dopo = m ? uscita.slice(m.index + m[0].length) : "";
  const deiComandi = dopo.split("\n").map((r) => r.trim()).filter((r) => isAbsolute(r) && CERCATI.includes(basename(r))).map((r) => dirname(r));
  return [...deiComandi, ...dalPath].filter(Boolean);
}

/** Di riserva: dove mettono i comandi i gestori più comuni, se la shell non ha risposto. */
function cartelleNote(casa = homedir()): string[] {
  const nvm = join(casa, ".nvm", "versions", "node");
  // nvm: la versione più recente (la shell, se risponde, dice quella scelta dall'utente)
  const nvmBin = existsSync(nvm)
    ? readdirSync(nvm).filter((v) => /^v\d/.test(v)).sort((a, b) => Bun.semver.order(b.slice(1), a.slice(1))).slice(0, 1).map((v) => join(nvm, v, "bin"))
    : [];
  return [
    "/opt/homebrew/bin", "/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin", "/snap/bin",
    join(casa, ".local/bin"), join(casa, "bin"), join(casa, ".bun/bin"), join(casa, ".volta/bin"),
    join(casa, ".asdf/shims"), join(casa, ".local/share/mise/shims"), join(casa, ".local/share/fnm/aliases/default/bin"),
    join(casa, "Library/Application Support/fnm/aliases/default/bin"), join(casa, "Library/pnpm"), join(casa, ".local/share/pnpm"),
    join(casa, ".npm-global/bin"), join(casa, ".yarn/bin"), join(casa, ".claude/local"), join(casa, ".opencode/bin"), join(casa, ".grok/bin"),
    join(casa, ".cargo/bin"), ...nvmBin,
  ];
}

function cartelleWindows(): string[] {
  const e = process.env;
  const casa = homedir();
  return [
    e.APPDATA && join(e.APPDATA, "npm"), e.ProgramFiles && join(e.ProgramFiles, "nodejs"), e.NVM_SYMLINK, e.VOLTA_HOME && join(e.VOLTA_HOME, "bin"),
    join(casa, ".local", "bin"), join(casa, ".opencode", "bin"), join(casa, ".grok", "bin"), join(casa, ".bun", "bin"),
    e.LOCALAPPDATA && join(e.LOCALAPPDATA, "Programs", "Ollama"),
  ].filter((x): x is string => !!x);
}

/** Mette insieme: prima quello che dice la shell, poi il PATH di adesso, poi le cartelle note. */
function unisci(...gruppi: string[][]) {
  const sep = process.platform === "win32" ? ";" : delimiter;
  const visti = new Set<string>();
  const tutti = gruppi.flat().filter((d) => {
    const k = process.platform === "win32" ? d.toLowerCase() : d;
    if (!d || visti.has(k) || !existsSync(d)) return false;
    visti.add(k);
    return true;
  });
  process.env.PATH = tutti.join(sep);
}

/** La cartella dei pacchetti globali di npm, qualunque prefisso abbia scelto l'utente. */
function prefissoNpm(): string[] {
  const npm = trova("npm");
  if (!npm) return [];
  try {
    const r = Bun.spawnSync([npm, "config", "get", "prefix"], { stdin: "ignore", stderr: "ignore", timeout: 4000, env: process.env });
    const p = r.stdout.toString().trim();
    if (!p || !isAbsolute(p)) return [];
    return [process.platform === "win32" ? p : join(p, "bin")];
  } catch { return []; }
}

function pathDelRegistro(): string[] {
  try {
    const r = Bun.spawnSync(["powershell", "-NoProfile", "-NonInteractive", "-Command",
      "[Environment]::GetEnvironmentVariable('Path','User') + ';' + [Environment]::GetEnvironmentVariable('Path','Machine')"],
      { stdin: "ignore", stderr: "ignore", timeout: 6000 });
    return r.stdout.toString().trim().split(";").map((x) => x.trim()).filter(Boolean);
  } catch { return []; }
}

/**
 * Completa il PATH del processo (a ogni avvio, e a ogni "ricontrolla" della configurazione guidata):
 * gli agenti si trovano dovunque l'utente li abbia installati, se funzionano nel suo terminale.
 */
export function completaPath() {
  const attuale = (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : delimiter).filter(Boolean);
  if (process.platform === "win32") {
    unisci(pathDelRegistro(), attuale, cartelleWindows());
    unisci((process.env.PATH ?? "").split(";"), prefissoNpm());
    return;
  }
  let daShell: string[] = [];
  const shell = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash");
  try {
    // -i -l: carica i file della shell (.zprofile, .zshrc, .bashrc, config.fish), dove stanno nvm e gli altri
    const r = Bun.spawnSync([shell, "-ilc", scriptShell(shell)], {
      stdin: "ignore", stderr: "ignore", timeout: 8000, env: { ...process.env, TERM: "dumb" },
    });
    daShell = leggiShell(r.stdout.toString());
  } catch { /* shell non disponibile: restano le cartelle note */ }
  unisci(daShell, attuale, cartelleNote());
  unisci((process.env.PATH ?? "").split(delimiter), prefissoNpm());
}

/**
 * Dove sta un comando, con il PATH di adesso. `Bun.which` da solo usa quello con cui il processo è
 * partito e non vede quello completato qui sopra: dal Finder gli agenti risultavano "non installati".
 */
export function trova(cmd: string): string | null {
  return Bun.which(cmd, { PATH: process.env.PATH ?? "" });
}
