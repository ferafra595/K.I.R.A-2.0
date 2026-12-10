import { expect, test } from "bun:test";
import { inParole, perLaVoce } from "./leggibile.ts";

test("numeri in parole", () => {
  const casi: [number, string][] = [
    [0, "zero"], [1, "uno"], [3, "tre"], [17, "diciassette"], [21, "ventuno"], [23, "ventitré"], [28, "ventotto"], [40, "quaranta"],
    [100, "cento"], [108, "centotto"], [180, "centottanta"], [203, "duecentotré"], [999, "novecentonovantanove"],
    [1000, "mille"], [1250, "milleduecentocinquanta"], [2026, "duemilaventisei"], [21000, "ventunomila"],
    [1_000_000, "un milione"], [2_500_000, "due milioni cinquecentomila"], [1_200_300, "un milione duecentomilatrecento"],
  ];
  for (const [n, p] of casi) expect(inParole(n)).toBe(p);
});

test("il testo degli agenti come va detto", () => {
  const casi: [string, string][] = [
    ["Alle 10:30 ha la call con Rossi, alle 15:00 il dentista.", "Alle dieci e trenta ha la call con Rossi, alle quindici il dentista."],
    ["Il volo parte il 09/12 alle 7.45 dal T1.", "Il volo parte il nove dicembre alle sette e quarantacinque dal T1."],
    ["Il report è salito del 12,5% (€1.250 in più).", "Il report è salito del dodici virgola cinque per cento (milleduecentocinquanta euro in più)."],
    ["Costa 30 € o $15.", "Costa trenta euro o quindici dollari."],
    ["Ho aggiornato 3 file: index.html, menu.js e README.md.", "Ho aggiornato tre file: index punto acca ti emme elle, menu punto gei esse e README punto emme di."],
    ["Ci sono 2 email, ecc. Vedi es. quella di Marco.", "Ci sono due email, eccetera Vedi per esempio quella di Marco."],
    ["La temperatura è di 4°C, vento a 20 km/h.", "La temperatura è di quattro gradi, vento a venti chilometri orari."],
    ["Pesa 2,50 kg e occupa 300 MB.", "Pesa due virgola cinquanta chili e occupa trecento mega."],
    ["Aggiornato alla versione 1.2.3 il 1/1/2027.", "Aggiornato alla versione uno punto due punto tre il primo gennaio duemilaventisette."],
    ["Alle 9:05 e alle 13:00.", "Alle nove e zero cinque e alle tredici."],
    ["Il codice è 0423.", "Il codice è zero quattro due tre."],
    ["Vendite: 1.250.000 euro.", "Vendite: un milione duecentocinquantamila euro."],
    ["Rossi & Bianchi, sì/no.", "Rossi e Bianchi, sì o no."],
    ["Nessun numero qui.", "Nessun numero qui."],
    ["Il report è in progetti/report-novembre.md.", "Il report è in progetti, report novembre punto emme di."],
  ];
  for (const [a, b] of casi) expect(perLaVoce(a)).toBe(b);
});

test("le altre lingue passano com'erano", () => {
  expect(perLaVoce("Meeting at 10:30, 12% up.", "en")).toBe("Meeting at 10:30, 12% up.");
});
