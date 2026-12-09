import { describe, expect, it } from "vitest";
import {
  distributePreEstadores,
  rankPreEstadoresEliminations,
  validateFinalInternationalTotals,
  type PreEstadoresCandidate,
} from "./international";

function candidate(index: number, firstRoundWinner = index < 16): PreEstadoresCandidate {
  return {
    clubId: `club-${index}`,
    federationCode: "SP",
    divisionLevel: 1,
    position: index + 1,
    active: true,
    firstRoundWinner,
    pointsPerMatch: (32 - index) / 32,
    goalDifference: 10 - index,
    goalsFor: 20 - index,
    previousPhasePerformance: 1 - index / 40,
    overallPerformance: 1 - index / 40,
  };
}

describe("international competition invariants", () => {
  it("sends 19 of the Pre-Estadores to Estadores and 13 to Copa de Prata", () => {
    const ranked = rankPreEstadoresEliminations(
      Array.from({ length: 32 }, (_, index) => candidate(index)),
    );
    const destinations = distributePreEstadores(ranked);
    expect(destinations.estadores).toHaveLength(19);
    expect(destinations.copaPrata).toHaveLength(13);
  });

  it("validates final 56/48/32 totals without duplicate clubs", () => {
    const estadores = Array.from({ length: 56 }, (_, index) => candidate(index));
    const prata = Array.from({ length: 48 }, (_, index) => ({ ...candidate(index + 100), firstRoundWinner: false }));
    const bronze = Array.from({ length: 32 }, (_, index) => ({ ...candidate(index + 200), firstRoundWinner: false }));
    expect(() => validateFinalInternationalTotals(estadores, prata, bronze)).not.toThrow();
  });
});
