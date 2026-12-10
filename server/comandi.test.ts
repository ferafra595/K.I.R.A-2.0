// La batteria dei comandi parlati, a livello di testo: nome, comando locale o agente.
import { expect, test } from "bun:test";
import { classifica } from "./direttore.ts";
import { normalizza, trovaNome } from "./orecchie/nome.ts";
import { CASI, SENTITE_MALE, type Caso } from "./prove/frasi.ts";
import { puntoChiesto } from "./punto.ts";

function esito(c: Caso) {
  const n = trovaNome(c.frase, "Jarvis");
  const comando = n.trovato ? n.comando : c.frase;
  return { nome: n.trovato, locale: classifica(comando), comando: normalizza(comando) };
}

for (const c of [...CASI, ...SENTITE_MALE]) {
  test(`«${c.frase}»`, () => {
    const e = esito(c);
    expect({ nome: e.nome, locale: e.locale }).toEqual({ nome: c.nome, locale: c.locale });
    for (const p of c.parole ?? []) expect(e.comando).toContain(p);
    expect(puntoChiesto(e.comando)).toBe(c.punto === true);
  });
}
