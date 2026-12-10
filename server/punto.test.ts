import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Agenda } from "./agenda.ts";
import { classifica } from "./direttore.ts";
import { normalizza } from "./orecchie/nome.ts";
import { puntoChiesto, richiestaPunto } from "./punto.ts";

test("fai il punto: le frasi che lo chiedono, e quelle che no", () => {
  for (const f of ["Fai il punto.", "fammi il punto della giornata", "Jarvis, facciamo un punto", "punto della situazione", "riepilogo della giornata", "Riassumimi la giornata", "Com'è andata oggi?", "come andata oggi"])
    expect(puntoChiesto(normalizza(f))).toBe(true); // "come andata": Whisper perde l'apostrofo
  for (const f of ["ogni sera alle sette riassumimi la giornata", "ogni mattina alle otto fai il punto", "metti un punto alla fine della frase", "il punto vendita di Milano è chiuso?", "scrivi un riassunto del libro"])
    expect(puntoChiesto(normalizza(f))).toBe(false);
  // va all'agente, non è un comando locale
  expect(classifica("fai il punto")).toBeNull();
});

test("fai il punto: il blocco con diario, domani e squadre", () => {
  const r = richiestaPunto({ diario: "Diario del 2026-12-09:\n10:00 Utente: prepara il report", domani: ["09:00 Call con Rossi"], squadre: "Nessuna squadra." });
  expect(r).toContain("<punto della giornata>");
  expect(r).toContain("10:00 Utente: prepara il report");
  expect(r).toContain("- 09:00 Call con Rossi");
  expect(r).toContain("Nessuna squadra.");
  expect(richiestaPunto({ diario: "", domani: [], squadre: "" })).toContain("nessuno in agenda");
});

test("agenda: gli impegni di domani, in ordine", () => {
  const file = join(mkdtempSync(join(tmpdir(), "jv-punto-")), "agenda.json");
  const a = new Agenda(file, () => new Date(2026, 11, 9, 22, 0)); // mercoledì sera: domani è giovedì 10
  a.aggiungi({ tipo: "abitudine", azione: "fai", testo: "Riassumi la giornata", ora: "19:00" });
  a.aggiungi({ tipo: "abitudine", azione: "di", testo: "Palestra", ora: "07:30", giorni: [4] });
  a.aggiungi({ tipo: "abitudine", azione: "di", testo: "Solo il lunedì", ora: "08:00", giorni: [1] });
  a.aggiungi({ tipo: "promemoria", azione: "di", testo: "Chiamare il dentista", quando: "2026-12-10T11:15" });
  a.aggiungi({ tipo: "promemoria", azione: "di", testo: "Dopodomani", quando: "2026-12-11T11:15" });
  a.aggiungi({ tipo: "intervallo", azione: "fai", testo: "Controlla la posta", ogni: 60, dalle: "09:00", alle: "18:00" });
  expect(a.domani()).toEqual([
    "07:30 Palestra",
    "ogni ora dalle 09:00 alle 18:00: Controlla la posta",
    "11:15 Chiamare il dentista",
    "19:00 Riassumi la giornata",
  ]);
});
