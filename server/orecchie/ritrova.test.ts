import { expect, test } from "bun:test";
import { ritrovaNome } from "./index.ts";
import { trovaNome } from "./nome.ts";

const RATE = 16000;
/** Un Whisper finto: dice `testa` per il pezzo iniziale (corto) e ricorda quanto audio ha ricevuto. */
function finto(testa: string) {
  const lunghezze: number[] = [];
  return { lunghezze, trascrivi: async (s: Float32Array) => { lunghezze.push(s.length); return testa; } };
}
const serve = (t: string) => !trovaNome(t, "Jarvis").trovato;
const nomeIn = (t: string) => (trovaNome(t, "Jarvis").trovato ? "Jarvis" : null);

test("nome perso: il primo secondo lo ritrova e lo rimette davanti", async () => {
  const w = finto("Jarvis, scher");
  expect(await ritrovaNome(w, new Float32Array(RATE * 2), "Schermo intero.", serve, nomeIn)).toBe("Jarvis, Schermo intero.");
  expect(w.lunghezze).toEqual([Math.round(RATE * 0.3) + Math.round(RATE * 0.9)]);
});

test("nome perso: niente nome all'inizio, il testo resta com'era", async () => {
  expect(await ritrovaNome(finto("Schermo"), new Float32Array(RATE * 2), "Schermo intero.", serve, nomeIn)).toBe("Schermo intero.");
});

test("nome perso: non si cerca con il nome già scritto, in conversazione o per frasi lunghe", async () => {
  const w = finto("Jarvis");
  expect(await ritrovaNome(w, new Float32Array(RATE * 2), "Jarvis, schermo intero.", serve, nomeIn)).toBe("Jarvis, schermo intero.");
  expect(await ritrovaNome(w, new Float32Array(RATE * 2), "Schermo intero.", () => false, nomeIn)).toBe("Schermo intero.");
  expect(await ritrovaNome(w, new Float32Array(RATE * 8), "Schermo intero.", serve, nomeIn)).toBe("Schermo intero.");
  expect(await ritrovaNome(w, new Float32Array(RATE * 3), "ho parlato con marco del preventivo e poi siamo andati a mangiare", serve, nomeIn)).toBe("ho parlato con marco del preventivo e poi siamo andati a mangiare");
  expect(w.lunghezze).toEqual([]);
});

test("il nome sentito male non diventa un comando", async () => {
  // detto solo "Jarvis": Whisper scrive "Cervis", il primo secondo dà "Gervis"
  expect(await ritrovaNome(finto("Gervis"), new Float32Array(RATE * 1), "Cervis", serve, nomeIn)).toBe("Jarvis");
  expect(await ritrovaNome(finto("Gervis"), new Float32Array(RATE * 2), "Cervis, che ore sono?", serve, nomeIn)).toBe("Jarvis, che ore sono?");
});
