import { expect, test } from "bun:test";
import { CHIEDE_APPUNTI, CHIEDE_SCHERMO, comandiAppunti, comandiFoto } from "./vedere.ts";

test("capisce quando l'utente chiede di guardare lo schermo o gli appunti", () => {
  for (const s of ["cosa vedi sullo schermo?", "Guarda questo errore", "leggimi questa pagina", "che ne pensi di questo grafico?"]) expect(CHIEDE_SCHERMO.test(s)).toBe(true);
  for (const s of ["che tempo fa?", "riassumi la giornata"]) expect(CHIEDE_SCHERMO.test(s)).toBe(false);
  for (const s of ["leggi quello che ho copiato", "riassumi il testo negli appunti"]) expect(CHIEDE_APPUNTI.test(s)).toBe(true);
  expect(CHIEDE_APPUNTI.test("apri il file")).toBe(false);
});

test("un comando per sistema, fuori dalla cartella di lavoro", () => {
  expect(comandiFoto("/tmp/x.jpg", "darwin")).toEqual([["screencapture", "-x", "-m", "-t", "jpg", "/tmp/x.jpg"]]);
  expect(comandiFoto("/tmp/x.png", "linux").map((c) => c[0])).toEqual(["grim", "gnome-screenshot", "spectacle", "import", "scrot"]);
  const win = comandiFoto("C:\\Temp\\it's.jpg", "win32")[0]!;
  expect(win[0]).toBe("powershell");
  expect(win.at(-1)).toContain("Save('C:\\Temp\\it''s.jpg'");
  expect(comandiAppunti("darwin")).toEqual([["pbpaste"]]);
  expect(comandiAppunti("linux")[0]).toEqual(["wl-paste", "-n"]);
});
