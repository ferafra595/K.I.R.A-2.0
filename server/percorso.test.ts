import { expect, test } from "bun:test";
import { leggiShell, scriptShell } from "./percorso.ts";

test("percorso: dalla shell il PATH e le cartelle dei comandi trovati, prima di tutto", () => {
  const uscita = [
    "Benvenuto nel tuo terminale!", // un file rc che scrive qualcosa
    "__jarvis_path__/usr/bin:/bin:/opt/mio/bin__jarvis_path__",
    "/Users/a/.nvm/versions/node/v24.1.0/bin/npx",
    "/Users/a/strano/posto/claude",
    "codex", // una funzione o un alias: niente percorso
    "/usr/bin/ls", // non è un comando che serve
  ].join("\n");
  expect(leggiShell(uscita)).toEqual(["/Users/a/.nvm/versions/node/v24.1.0/bin", "/Users/a/strano/posto", "/usr/bin", "/bin", "/opt/mio/bin"]);
  expect(leggiShell("niente segni")).toEqual([]);
});

test("percorso: lo script parla la lingua della shell (fish è diversa)", () => {
  expect(scriptShell("/bin/zsh")).toContain('do command -v "$c"');
  expect(scriptShell("/opt/homebrew/bin/fish")).toContain("(string join : $PATH)");
  expect(scriptShell("/opt/homebrew/bin/fish")).toContain("; end");
});
