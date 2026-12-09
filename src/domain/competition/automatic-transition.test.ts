import { describe, expect, it } from "vitest";
import { automaticRecopa } from "./automatic-transition";
import type { SlotClub } from "./slot-allocation";

function club(clubId: string): SlotClub {
  return {
    clubId,
    federationCode: "SP",
    divisionLevel: 1,
    position: 1,
    active: true,
    performanceScore: 100,
    coefficient: 0,
  };
}

describe("automatic international closing", () => {
  it("creates Recopa from distinct champions", () => {
    expect(automaticRecopa({
      estadores: club("estadores"),
      prata: club("prata"),
      bronze: club("bronze"),
    })).toHaveLength(3);
  });

  it("does not duplicate the Estadores champion", () => {
    expect(automaticRecopa({
      estadores: club("same"),
      prata: club("same"),
      bronze: club("bronze"),
    })).toHaveLength(2);
  });
});
