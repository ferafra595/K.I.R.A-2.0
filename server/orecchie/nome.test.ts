import { expect, test } from "bun:test";
import { inventata, sempre, senzaRipetizioni, siNo, quasiNome, trovaNome } from "./nome.ts";

test("trova il nome e il comando tutto di fila", () => {
  expect(trovaNome("Jarvis, apri Spotify.", "Jarvis")).toEqual({ trovato: true, comando: "apri Spotify." });
  expect(trovaNome("Ehi Giarvis apri la posta", "Jarvis")).toEqual({ trovato: true, comando: "apri la posta" });
  // lettere scambiate e parole simili (dalla prova con le voci sintetiche italiane)
  expect(trovaNome("Giavris, che ore sono?", "Jarvis").trovato).toBe(true);
  expect(trovaNome("Javis, che ore sono?", "Jarvis").trovato).toBe(true);
  expect(trovaNome("E.Jarvis, a priori browser.", "Jarvis")).toEqual({ trovato: true, comando: "a priori browser." });
  expect(trovaNome("Davis ha vinto la partita", "Jarvis").trovato).toBe(false);
  expect(trovaNome("Il servizio è sul canale due", "Jarvis").trovato).toBe(false);
  expect(trovaNome("Jervis che ore sono?", "Jarvis").trovato).toBe(true);
  expect(trovaNome("apri Spotify, Jarvis", "Jarvis")).toEqual({ trovato: true, comando: "apri spotify" });
});

test("non scambia parole simili", () => {
  expect(trovaNome("Travis Scott ha fatto un concerto", "Jarvis").trovato).toBe(false);
  expect(trovaNome("ho visto Davis ieri", "Jarvis").trovato).toBe(false);
  expect(trovaNome("domani piove", "Jarvis").trovato).toBe(false);
});

test("nomi corti e composti", () => {
  expect(trovaNome("Max accendi la luce", "Max").trovato).toBe(true);
  expect(trovaNome("Mix accendi la luce", "Max").trovato).toBe(false);
  expect(trovaNome("ok Friday, schermo intero", "Friday")).toEqual({ trovato: true, comando: "schermo intero" });
});

test("solo il nome", () => {
  expect(trovaNome("Jarvis?", "Jarvis")).toEqual({ trovato: true, comando: "" });
});

test("frasi inventate da Whisper", () => {
  expect(inventata("Sottotitoli creati dalla comunità Amara.org")).toBe(true);
  expect(inventata("Grazie per la visione!")).toBe(true);
  expect(inventata("...")).toBe(true);
  expect(inventata("Jarvis, grazie a tutti per il lavoro di oggi")).toBe(false);
});

test("sì e no", () => {
  expect(siNo("Sì, vai pure")).toBe(true);
  expect(siNo("No, lascia stare")).toBe(false);
  expect(siNo("non farlo")).toBe(false);
  expect(siNo("che tempo fa")).toBe(null);
});

test("saluti spezzati da Whisper prima del nome", () => {
  expect(trovaNome("e i jarvis", "Jarvis")).toEqual({ trovato: true, comando: "" });
  expect(trovaNome("Oh, ok Jarvis, che ore sono?", "Jarvis")).toEqual({ trovato: true, comando: "che ore sono?" });
  expect(trovaNome("domani Jarvis mi ricordi il latte", "Jarvis")).toEqual({ trovato: true, comando: "domani mi ricordi il latte" });
});

test("sì, sempre: il permesso vale anche le prossime volte", () => {
  expect(sempre("Sì, sempre")).toBe(true);
  expect(sempre("sempre")).toBe(true);
  expect(sempre("d'ora in poi sì")).toBe(true);
  expect(sempre("Sì")).toBe(false);
  expect(sempre("No, sempre no")).toBe(false);
});

test("ripetizioni di Whisper: resta una frase sola", () => {
  expect(senzaRipetizioni("Riduciti. Riduciti. Riduciti.")).toBe("Riduciti.");
  expect(senzaRipetizioni("Pulisci lo schermo. pulisci lo schermo!")).toBe("Pulisci lo schermo.");
  expect(senzaRipetizioni("No no no, aspetta.")).toBe("No no no, aspetta.");
  expect(senzaRipetizioni("Apri la posta. Poi leggimi l'ultima.")).toBe("Apri la posta. Poi leggimi l'ultima.");
});

test("nome attaccato alla parola dopo, detto di corsa", () => {
  expect(trovaNome("Jarvischiudi", "Jarvis")).toEqual({ trovato: true, comando: "chiudi" });
  expect(trovaNome("Jarvischio e sono.", "Jarvis")).toEqual({ trovato: true, comando: "chio e sono." });
  expect(trovaNome("Ehi Jarvisapri il browser", "Jarvis").trovato).toBe(true);
  // solo all'inizio e con il suono esatto
  expect(trovaNome("Gravissimo errore", "Jarvis").trovato).toBe(false);
  expect(trovaNome("ho visto Jarvisone", "Jarvis").trovato).toBe(false);
  expect(trovaNome("Jarvi", "Jarvis").trovato).toBe(true);
});

test("una parola che è il nome sentito male", () => {
  expect(quasiNome("Cervis", "Jarvis")).toBe(true);
  expect(quasiNome("Gervis.", "Jarvis")).toBe(true);
  expect(quasiNome("cervello", "Jarvis")).toBe(false);
  expect(quasiNome("schermo", "Jarvis")).toBe(false);
  expect(quasiNome("che ore", "Jarvis")).toBe(false);
});
