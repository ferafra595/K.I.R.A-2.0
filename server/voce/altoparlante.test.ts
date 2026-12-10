import { expect, test } from "bun:test";
import { registraSuonato, sovrapposizione } from "./altoparlante.ts";

test("eco: quanto di una frase registrata cade sulla voce di Jarvis", () => {
  const t = performance.now();
  registraSuonato(t, t + 2000); // Jarvis parla per 2 s
  expect(sovrapposizione(t + 500, t + 1500)).toBe(1);            // tutta sopra la voce
  expect(sovrapposizione(t + 2200, t + 3200)).toBeCloseTo(0.2);  // solo la coda del riverbero
  expect(sovrapposizione(t + 3000, t + 5000)).toBe(0);           // dopo: è l'utente
  expect(sovrapposizione(t - 3000, t - 1000)).toBe(0);           // prima
});
