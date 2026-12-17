import { describe, expect, it } from "vitest";
import { applyClubStrengthFloors } from "./strength-corrections";

describe("applyClubStrengthFloors", () => {
  it("corrige clubes subestimados sem reduzir ratings já maiores", () => {
    const corrected = applyClubStrengthFloors(new Map([
      ["mt-mixto", 72],
      ["mt-operario-ms", 84],
      ["outro-clube", 67],
    ]));

    expect(corrected.get("mt-mixto")).toBe(80);
    expect(corrected.get("mt-operario-ms")).toBe(84);
    expect(corrected.get("outro-clube")).toBe(67);
  });
});
