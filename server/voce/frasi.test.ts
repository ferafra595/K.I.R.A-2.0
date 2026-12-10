import { expect, test } from "bun:test";
import { Frasi } from "./frasi.ts";

function tutto(pezzi: string[]) {
  const f = new Frasi(), out: string[] = [];
  for (const p of pezzi) out.push(...f.aggiungi(p));
  return [...out, ...f.fine()];
}

test("spezza le frasi mentre arrivano", () => {
  const f = new Frasi();
  expect(f.aggiungi("Ciao signore")).toEqual([]);
  expect(f.aggiungi(". Ho aperto")).toEqual(["Ciao signore."]);
  expect(f.aggiungi(" Spotify! Altro")).toEqual(["Ho aperto Spotify!"]);
  expect(f.fine()).toEqual(["Altro"]);
});

test("non spezza i numeri decimali", () => {
  expect(tutto(["Costa 3", ".5 euro. Fine"])).toEqual(["Costa 3.5 euro.", "Fine"]);
});

test("toglie markdown e salta il codice", () => {
  expect(tutto(["Ecco **fatto**:\n```js\nconst x = 1;\n```\nHo scritto `index.html`. Vedi [qui](http://x.y)."]))
    .toEqual(["Ecco fatto:", "Ho scritto index.html.", "Vedi qui."]);
});

test("la prima frase lunga si ferma a una virgola", () => {
  const f = new Frasi();
  expect(f.aggiungi("Ho controllato tutti i file della cartella progetti, e ")).toEqual(["Ho controllato tutti i file della cartella progetti,"]);
});

test("un a capo tra due messaggi chiude la frase anche senza spazio dopo il punto", () => {
  const f = new Frasi();
  expect(f.aggiungi("Verifico il codice di stato, signore.")).toEqual([]);
  expect(f.aggiungi("\n")).toEqual(["Verifico il codice di stato, signore."]);
  expect([...f.aggiungi("200"), ...f.fine()]).toEqual(["200"]);
});
