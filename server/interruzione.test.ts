import { expect, test } from "bun:test";
import { dopoInterruzione } from "./interruzione.ts";
import { normalizza } from "./orecchie/nome.ts";

const d = (t: string) => dopoInterruzione(normalizza(t));

test("riprende dopo un riempitivo, una scusa o niente", () => {
  for (const t of ["", "Continua.", "vai avanti", "Vai pure.", "Ok.", "Sì, sì.", "Scusa, continua.", "No, niente.", "Mh.", "Niente, vai.", "Prosegua pure", "ok va bene"]) {
    expect(d(t)).toBe("riprendi");
  }
});

test("aspetta: resta zitto e ascolta", () => {
  for (const t of ["Aspetta.", "Un attimo.", "Aspetta un secondo", "fammi pensare"]) expect(d(t)).toBe("aspetta");
});

test("stop: si ferma", () => {
  for (const t of ["Basta.", "Stop!", "Zitto un attimo", "ok basta così", "lascia perdere"]) expect(d(t)).toBe("stop");
});

test("tutto il resto è un comando nuovo", () => {
  for (const t of ["No, intendevo quello di ieri.", "Che ore sono?", "No.", "Aspetta, e domani?", "Apri la posta", "vai sul sito della pizzeria"]) {
    expect(d(t)).toBe("comando");
  }
});
