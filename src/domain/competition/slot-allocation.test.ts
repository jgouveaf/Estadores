import { describe, expect, it } from "vitest";
import { allocateInternationalSlots, buildRecopaParticipants, type SlotClub } from "./slot-allocation";

function clubs(count: number): SlotClub[] {
  return Array.from({ length: count }, (_, index) => ({
    clubId: `club-${index + 1}`,
    federationCode: `F${index % 27}`,
    divisionLevel: index < 80 ? 1 : index < 120 ? 2 : 3,
    position: (index % 20) + 1,
    active: true,
    performanceScore: 80 - index,
    coefficient: 10,
  }));
}

describe("automatic international allocation", () => {
  it("produces exact final totals", () => {
    const allocation = allocateInternationalSlots(clubs(170));
    expect(allocation.estadoresFinal).toHaveLength(56);
    expect(allocation.copaPrataFinal).toHaveLength(48);
    expect(allocation.copaBronzeFinal).toHaveLength(32);
    expect(allocation.preToEstadores).toHaveLength(19);
    expect(allocation.preToCopaPrata).toHaveLength(13);
  });

  it("builds Recopa only from three distinct champions", () => {
    const [a, b, c] = clubs(3);
    expect(buildRecopaParticipants(a, b, c)).toHaveLength(3);
    expect(buildRecopaParticipants(a, b, a)).toHaveLength(2);
  });
});
