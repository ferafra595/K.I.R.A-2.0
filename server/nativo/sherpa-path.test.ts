import { describe, expect, test } from "bun:test";
import { percorsoAddonWindows } from "./sherpa.ts";
describe("Percorsi nativi Windows", () => {
  test("rimuove il prefisso Win32 esteso del disco", () => {
    expect(percorsoAddonWindows("\\\\?\\C:\\Users\\test\\risorse")).toBe("C:\\Users\\test\\risorse");
  });
  test("converte UNC esteso", () => {
    expect(percorsoAddonWindows("\\\\?\\UNC\\server\\share")).toBe("\\\\server\\share");
  });
  test("preserva percorsi ordinari e Unix", () => {
    expect(percorsoAddonWindows("C:\\risorse")).toBe("C:\\risorse");
    expect(percorsoAddonWindows("/opt/risorse")).toBe("/opt/risorse");
  });
});
