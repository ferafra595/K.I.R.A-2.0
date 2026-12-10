import { afterEach, expect, test } from "bun:test";
import { contieneCodice, dividi, leggiUpdate, nomeSicuro, Telegram, type Messaggio } from "./telegram.ts";

test("leggiUpdate: testo, vocale, foto, documento, posizione; il resto no", () => {
  expect(leggiUpdate({ message: { chat: { id: 5 }, from: { first_name: "Ada", username: "ada" }, text: "ciao" } })).toEqual({ chat: 5, da: "Ada @ada", testo: "ciao" });
  expect(leggiUpdate({ message: { chat: { id: 5 }, voice: { file_id: "v1", duration: 7 } } })?.vocale).toEqual({ file: "v1", durata: 7 });
  expect(leggiUpdate({ message: { chat: { id: 5 }, photo: [{ file_id: "p" }, { file_id: "P" }], caption: "guarda" } })).toMatchObject({ testo: "guarda", foto: { file: "P" } });
  expect(leggiUpdate({ message: { chat: { id: 5 }, location: { latitude: 35.9, longitude: 14.5 } } })?.posizione).toEqual({ lat: 35.9, lon: 14.5 });
  expect(leggiUpdate({ message: { chat: { id: 5 }, sticker: {} } })).toBeNull();
  expect(leggiUpdate({ edited_message: {} })).toBeNull();
});

test("dividi taglia ai paragrafi e non perde testo", () => {
  const t = Array.from({ length: 30 }, (_, i) => `Paragrafo ${i} ${"x".repeat(200)}.`).join("\n\n");
  const pezzi = dividi(t, 1000);
  expect(pezzi.every((p) => p.length <= 1000)).toBe(true);
  expect(pezzi.join("").replace(/\s/g, "")).toBe(t.replace(/\s/g, ""));
});

test("codice e nomi dei file", () => {
  expect(contieneCodice("123456", "123456")).toBe(true);
  expect(contieneCodice("/start 123456", "123456")).toBe(true);
  expect(contieneCodice("123 456", "123456")).toBe(true);
  expect(contieneCodice("12345", "123456")).toBe(false);
  expect(nomeSicuro("../../etc/passwd")).not.toContain("/");
  expect(nomeSicuro("...")).toBe("file");
});

const fetchVero = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchVero; });

test("collega solo la chat col codice e ignora le altre", async () => {
  const inviati: { chat: number; text: string }[] = [];
  let giro = 0;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const metodo = String(url).split("/").pop();
    const corpo = JSON.parse(String(init?.body ?? "{}"));
    const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }));
    if (metodo === "getMe") return ok({ username: "prova_bot" });
    if (metodo === "sendMessage") { inviati.push({ chat: corpo.chat_id, text: corpo.text }); return ok({}); }
    if (metodo === "getUpdates") {
      giro++;
      if (giro === 1) return ok([
        { update_id: 1, message: { chat: { id: 9 }, text: "ciao" } },
        { update_id: 2, message: { chat: { id: 7 }, text: "424242" } },
        { update_id: 3, message: { chat: { id: 9 }, text: "424242" } },
        { update_id: 4, message: { chat: { id: 7 }, text: "fai una cosa" } },
      ]);
      await new Promise((r) => setTimeout(r, 50));
      return ok([]);
    }
    return ok({});
  }) as typeof fetch;
  let chat = 0;
  const arrivati: Messaggio[] = [];
  const t = new Telegram({ token: () => "t", chat: () => chat, codice: () => "424242", collega: (c) => { chat = c; }, messaggio: (m) => arrivati.push(m), stato: () => {} });
  await t.avvia();
  await new Promise((r) => setTimeout(r, 120));
  t.ferma();
  expect(chat).toBe(7);
  expect(arrivati.map((m) => m.testo)).toEqual(["fai una cosa"]);
  // la 9 riceve solo la spiegazione del codice, poi niente
  expect(inviati.filter((x) => x.chat === 9)).toHaveLength(1);
  expect(inviati.some((x) => x.chat === 7 && x.text.startsWith("Collegato"))).toBe(true);
});
