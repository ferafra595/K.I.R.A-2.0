import { describe, expect, test } from "bun:test";
import { istruzioniVoce } from "./direttore.ts";
import { cortesiaDi, frasiDi, momento, personalita, PERSONALITA, stileDi } from "./personalita.ts";

test("personalità: ognuna ha nome, stile e cortesia; la mia usa il testo dell'utente", () => {
  for (const p of PERSONALITA.filter((x) => x.id !== "personalizzata")) {
    expect(p.stile.length).toBeGreaterThan(40);
    expect(p.cortesia.length).toBeGreaterThan(1);
  }
  expect(personalita("inesistente").id).toBe("maggiordomo");
  expect(stileDi("personalizzata", "  come un pirata,\n frasi brevi ")).toBe("come un pirata, frasi brevi");
  expect(stileDi("personalizzata", "x".repeat(900)).length).toBe(600);
  expect(cortesiaDi("cavernicolo", ["Subito, signore."])).toEqual(["Io fare.", "Ugh. Io pensare.", "Subito. Io andare."]);
  expect(cortesiaDi("personalizzata", ["Mie."])).toEqual(["Mie."]);
});

test("lo stile entra nelle istruzioni della voce", () => {
  expect(istruzioniVoce("Jarvis", "it", stileDi("breve"))).toContain("Il tuo modo di parlare: Vai dritto al punto");
  expect(istruzioniVoce("Jarvis", "it")).not.toContain("Il tuo modo di parlare");
});

describe("frasi fisse", () => {
  test("ogni personalità ha tutte le frasi, senza trattini lunghi", () => {
    for (const p of PERSONALITA) {
      const f = frasiDi(p.id);
      const tutte = [f.si, f.schermo, f.impostazioni, f.microfono, f.browserChiuso, f.nuova, f.rifiuto, f.nessunaRisposta,
        f.procedo, f.procedoSempre, f.nonLoFaccio, f.provaVoce, f.nonRisponde("Claude"), f.domanda("Posso?"),
        f.membro("Anna", "vendite", true), f.membro("Anna", "vendite", false), f.operaio("sito", true), f.operaio("sito", false), f.pronto("Friday")];
      for (const t of tutte) { expect(t.trim().length).toBeGreaterThan(0); expect(t).not.toMatch(/[—–]/); }
      expect(f.pronto("Friday")).toContain("Friday");
      expect(f.membro("Anna", "vendite", true)).toContain("Anna");
      expect(f.operaio("sito", false)).toContain("sito");
    }
  });
  test("solo il maggiordomo dice signore", () => {
    expect(frasiDi("maggiordomo").si).toBe("Sì, signore?");
    for (const id of ["breve", "spiega", "cavernicolo", "amico", "personalizzata"]) expect(frasiDi(id).si).not.toMatch(/signore/i);
    expect(frasiDi("sconosciuta").si).toBe(frasiDi("maggiordomo").si);
  });
});

test("saluto: momento della giornata e prossimo impegno, in ogni personalità", () => {
  expect(momento(new Date(2026, 0, 1, 9))).toBe("mattina");
  expect(momento(new Date(2026, 0, 1, 15))).toBe("pomeriggio");
  expect(momento(new Date(2026, 0, 1, 20))).toBe("sera");
  expect(momento(new Date(2026, 0, 1, 2))).toBe("notte");
  expect(frasiDi("maggiordomo").saluto("mattina", "alle 15:30, call con Rossi")).toBe("Buongiorno, signore. Le ricordo: alle 15:30, call con Rossi. Mi dica.");
  for (const p of PERSONALITA) for (const m of ["mattina", "pomeriggio", "sera", "notte"] as const) {
    const t = frasiDi(p.id).saluto(m, "alle 18:00, palestra");
    expect(t).toContain("18:00");
    expect(t).not.toMatch(/[—–]/);
  }
});
