import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adesso, Agenda } from "./agenda.ts";

function conOrologio(inizio: Date) {
  let t = inizio.getTime();
  const file = join(mkdtempSync(join(tmpdir(), "jv-agenda-")), "agenda.json");
  const a = new Agenda(file, () => new Date(t));
  return { a, file, vai: (d: Date) => { t = d.getTime(); } };
}

test("promemoria: parte una volta all'ora giusta, aspetta se Jarvis è occupato", () => {
  const { a, file, vai } = conOrologio(new Date(2026, 11, 8, 16, 0));
  expect(() => a.aggiungi({ tipo: "promemoria", azione: "di", testo: "x", quando: "2026-12-08T15:00" })).toThrow(/già passato/);
  expect(() => a.aggiungi({ tipo: "promemoria", azione: "di", testo: "x", quando: "domani" })).toThrow();
  expect(a.aggiungi({ tipo: "promemoria", azione: "di", testo: "Signore, il dentista.", quando: "2026-12-08 17:00" })).toContain("martedì 8/12 alle 17:00");
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 8, 17, 0, 30));
  expect(a.scadute(false)).toEqual([]);
  expect(a.scadute(true).map((i) => i.testo)).toEqual(["Signore, il dentista."]);
  expect(a.scadute(true)).toEqual([]);
  expect(new Agenda(file).elenco()).toEqual([]);
});

test("abitudine: certi giorni, una volta al giorno; persa da più di mezz'ora non parte", () => {
  const { a, file, vai } = conOrologio(new Date(2026, 11, 8, 20, 0)); // martedì sera
  a.aggiungi({ tipo: "abitudine", azione: "fai", testo: "Riassumi la giornata", ora: "19:00" });
  a.aggiungi({ tipo: "abitudine", azione: "di", testo: "Signore, la palestra.", ora: "7.30", giorni: [1, 3, 9] });
  expect(a.scadute(true)).toEqual([]); // creata dopo le 19: da domani
  vai(new Date(2026, 11, 9, 7, 31)); // mercoledì
  expect(a.scadute(true).map((i) => i.testo)).toEqual(["Signore, la palestra."]);
  vai(new Date(2026, 11, 9, 19, 5));
  expect(a.scadute(true).map((i) => i.testo)).toEqual(["Riassumi la giornata"]);
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 10, 7, 31)); // giovedì: niente palestra
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 10, 20, 0)); // computer addormentato alle 19
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 11, 19, 0));
  expect(a.scadute(true)).toHaveLength(1);

  const elenco = new Agenda(file, () => new Date(2026, 11, 11, 19, 1));
  expect(elenco.testoElenco()).toContain("ogni giorno alle 19:00 faccio: \"Riassumi la giornata\"");
  expect(elenco.testoElenco()).toContain("lunedì, mercoledì alle 07:30 ti dico");
  const id = elenco.elenco()[0]!.id;
  expect(elenco.togli(`[${id}]`)).toContain("Tolto");
  expect(() => elenco.togli("zzz")).toThrow();
});

test("adesso dice giorno, data e ora", () => {
  expect(adesso(new Date(2026, 11, 8, 9, 5))).toBe("martedì 8 dicembre 2026, 09:05 (2026-12-08T09:05)");
});

test("intervallo: subito, poi ogni N minuti, solo nella finestra e nei giorni scelti", () => {
  const { a, file, vai } = conOrologio(new Date(2026, 11, 8, 8, 50)); // martedì
  expect(() => a.aggiungi({ tipo: "intervallo", azione: "fai", testo: "x", ogni: 2 })).toThrow(/ogni/);
  expect(() => a.aggiungi({ tipo: "intervallo", azione: "fai", testo: "x", ogni: 10, dalle: "9:00" })).toThrow(/dalle e alle/);
  expect(a.aggiungi({ tipo: "intervallo", azione: "fai", testo: "Controlla i messaggi", ogni: 10, dalle: "9:00", alle: "19:00", giorni: [1, 2, 3, 4, 5] }))
    .toContain("ogni 10 minuti dalle 09:00 alle 19:00, lunedì, martedì, mercoledì, giovedì, venerdì faccio");
  expect(a.scadute(true)).toEqual([]); // prima delle 9
  vai(new Date(2026, 11, 8, 9, 0, 10));
  expect(a.scadute(true).length).toBe(1);
  vai(new Date(2026, 11, 8, 9, 5));
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 8, 9, 10, 10));
  expect(a.scadute(false)).toEqual([]); // occupato: aspetta, non si perde
  vai(new Date(2026, 11, 8, 9, 14));
  expect(a.scadute(true).length).toBe(1);
  // il computer dormiva per ore: parte una volta sola
  vai(new Date(2026, 11, 8, 15, 0));
  expect(a.scadute(true).length).toBe(1);
  expect(a.scadute(true)).toEqual([]);
  vai(new Date(2026, 11, 8, 19, 30));
  expect(a.scadute(true)).toEqual([]); // dopo le 19
  vai(new Date(2026, 11, 13, 10, 0)); // domenica
  expect(a.scadute(true)).toEqual([]);
  expect(new Agenda(file).elenco()[0]!.ultimaVolta).toBe(new Date(2026, 11, 8, 15, 0).getTime());
});

test("intervallo a cavallo della mezzanotte, e per ore", () => {
  const { a, vai } = conOrologio(new Date(2026, 11, 8, 23, 0));
  expect(a.aggiungi({ tipo: "intervallo", azione: "di", testo: "x", ogni: 120, dalle: "22:00", alle: "06:00" })).toContain("ogni 2 ore dalle 22:00 alle 06:00 ti dico");
  expect(a.scadute(true).length).toBe(1);
  vai(new Date(2026, 11, 9, 1, 0));
  expect(a.scadute(true).length).toBe(1);
  vai(new Date(2026, 11, 9, 7, 0));
  expect(a.scadute(true)).toEqual([]);
});

test("compiti per un membro: solo 'fai', partono quando quel membro è libero, si tolgono con lui", () => {
  const { a } = conOrologio(new Date(2026, 11, 8, 10, 0));
  expect(() => a.aggiungi({ tipo: "intervallo", azione: "fai", testo: "x", ogni: 10, membro: "Ada" })).toThrow(/squadra/);
  expect(() => a.aggiungi({ tipo: "intervallo", azione: "di", testo: "x", ogni: 10, squadra: "vendite", membro: "Ada" })).toThrow(/fai/);
  expect(a.aggiungi({ tipo: "intervallo", azione: "fai", testo: "Controlla WhatsApp", ogni: 10, squadra: "vendite", membro: "Ada" })).toContain("Ada (squadra vendite) fa: \"Controlla WhatsApp\"");
  a.aggiungi({ tipo: "abitudine", azione: "fai", testo: "Riassunto", ora: "18:00" });
  const libero = new Map([["Ada", false]]);
  expect(a.scadute((i) => (i.membro ? libero.get(i.membro)! : true))).toEqual([]);
  libero.set("Ada", true);
  expect(a.scadute((i) => (i.membro ? libero.get(i.membro)! : true)).map((i) => i.membro)).toEqual(["Ada"]);
  expect(a.pulisci((_, m) => m !== "Ada").map((i) => i.testo)).toEqual(["Controlla WhatsApp"]);
  expect(a.elenco().map((i) => i.testo)).toEqual(["Riassunto"]);
});

test("prossimo impegno di oggi, per il saluto", () => {
  const f = join(mkdtempSync(join(tmpdir(), "jarvis-agenda-")), "a.json");
  const a = new Agenda(f, () => new Date(2026, 11, 9, 10, 0));
  expect(a.prossimo()).toBeUndefined();
  a.aggiungi({ tipo: "abitudine", azione: "di", testo: "Palestra!", ora: "18:00" });
  a.aggiungi({ tipo: "promemoria", azione: "di", testo: "Call con Rossi.", quando: "2026-12-09T15:30" });
  a.aggiungi({ tipo: "abitudine", azione: "di", testo: "caffè", ora: "08:00" });
  expect(a.prossimo()).toBe("alle 15:30, Call con Rossi");
});
