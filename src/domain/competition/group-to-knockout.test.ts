import { describe, expect, it } from "vitest";
import { selectGroupQualifiers } from "./group-to-knockout";
import type { Regulation } from "./types";

const regulation: Regulation = {
  format: "league",
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: ["points", "wins", "goal_difference", "goals_for"],
  legs: "single",
  homeAdvantage: 0,
  penalties: false,
  extraTime: false,
  thirdPlace: false,
  awayGoals: false,
  zones: { qualificationDirect: 0, qualificationPlayoff: 0, promotion: 0, relegation: 0 },
};

describe("Copa de Prata no formato Copa do Mundo 2026", () => {
  it("classifica 24 times diretamente e os oito melhores terceiros", () => {
    const groups = Array.from({ length: 12 }, (_, index) => String.fromCharCode(65 + index));
    const participants = groups.flatMap((group) =>
      Array.from({ length: 4 }, (_, index) => ({ id: `${group}${index + 1}`, group })),
    );
    const matches = groups.flatMap((group) => {
      const ids = Array.from({ length: 4 }, (_, index) => `${group}${index + 1}`);
      const pairs = [[0, 1], [2, 3], [0, 2], [1, 3], [0, 3], [1, 2]];
      return pairs.map(([home, away], index) => ({
        id: `${group}-${index}`,
        group,
        homeId: ids[home],
        awayId: ids[away],
        homeScore: home < away ? 2 : 0,
        awayScore: home < away ? 0 : 2,
        status: "played" as const,
      }));
    });
    const qualifiers = selectGroupQualifiers(participants, matches, 2, regulation);
    expect(qualifiers).toHaveLength(32);
    expect(qualifiers.filter((entry) => entry.position === 3)).toHaveLength(8);
  });
});
