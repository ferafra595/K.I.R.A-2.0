import { expect, test } from "bun:test";
import { cielo, leggiPmset } from "./sistema.ts";

test("pmset: percentuale e corrente", () => {
  expect(leggiPmset("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t80%; AC attached; not charging present: true")).toEqual({ percento: 80, carica: true });
  expect(leggiPmset("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t42%; discharging; 3:10 remaining present: true")).toEqual({ percento: 42, carica: false });
  expect(leggiPmset(" -InternalBattery-0 (id=1)\t97%; charging; 0:20 remaining")).toEqual({ percento: 97, carica: true });
  expect(leggiPmset("Now drawing from 'AC Power'")).toBeUndefined();
});

test("codici meteo", () => {
  expect(cielo(0)).toBe("sereno");
  expect(cielo(3)).toBe("nuvoloso");
  expect(cielo(63)).toBe("pioggia");
  expect(cielo(95)).toBe("temporale");
});
