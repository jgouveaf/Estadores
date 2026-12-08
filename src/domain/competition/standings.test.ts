import { describe, expect, it } from "vitest";
import { calculateStandings } from "./standings";
import type { Regulation } from "./types";

const regulation: Regulation = {
  format: "league",
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: ["points", "wins", "goal_difference", "goals_for"],
  legs: "double",
  homeAdvantage: 0.1,
  penalties: true,
  extraTime: false,
  thirdPlace: false,
  awayGoals: false,
  zones: { qualificationDirect: 0, qualificationPlayoff: 0, promotion: 0, relegation: 0 },
};

describe("calculateStandings", () => {
  it("calcula pontos, vitórias, gols e saldo", () => {
    const table = calculateStandings(
      ["a", "b", "c"],
      [
        { id: "1", homeId: "a", awayId: "b", homeScore: 2, awayScore: 0, status: "played" },
        { id: "2", homeId: "c", awayId: "a", homeScore: 1, awayScore: 1, status: "played" },
      ],
      regulation,
    );
    expect(table[0]).toMatchObject({ participantId: "a", points: 4, played: 2, goalsFor: 3, goalsAgainst: 1 });
  });

  it("ignora BYE nas estatísticas", () => {
    const table = calculateStandings(["a", "b"], [{ id: "bye", participantId: "a", status: "bye" }], regulation);
    expect(table.every((row) => row.played === 0 && row.points === 0)).toBe(true);
  });

  it("rejeita confronto do participante contra ele mesmo", () => {
    expect(() => calculateStandings(
      ["a"],
      [{ id: "bad", homeId: "a", awayId: "a", homeScore: 0, awayScore: 0, status: "played" }],
      regulation,
    )).toThrow(/BYE/);
  });

  it("usa critérios na ordem configurada", () => {
    const table = calculateStandings(
      ["a", "b", "c"],
      [
        { id: "1", homeId: "a", awayId: "c", homeScore: 1, awayScore: 0, status: "played" },
        { id: "2", homeId: "b", awayId: "c", homeScore: 3, awayScore: 0, status: "played" },
      ],
      regulation,
    );
    expect(table.slice(0, 2).map((row) => row.participantId)).toEqual(["b", "a"]);
  });
});

