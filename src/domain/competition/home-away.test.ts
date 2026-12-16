import { describe, expect, it } from "vitest";
import type { UniverseSeason } from "@/lib/universe-data";
import { computeDivisionStandings } from "./season-plan";
import { isCompleteDoubleRoundRobin, mirrorLeagueSeason } from "./home-away";

const season: UniverseSeason = {
  id: "test-serie-a-2026",
  competitionKey: "test",
  competitionName: "Teste",
  scope: "domestic",
  federationCode: "TS",
  label: "Série A - 2026",
  divisionName: "Série A",
  format: "league",
  twoLegged: false,
  zones: { first: 1, first2: 0, last: 0, last2: 1 },
  participants: ["a", "b", "c"].map((id) => ({
    teamExternalId: id,
    clubId: id,
    name: id.toUpperCase(),
    group: null,
    badgeUrl: null,
  })),
  rounds: [
    { id: "r1", name: "1ª Rodada", number: 1 },
    { id: "r2", name: "2ª Rodada", number: 2 },
    { id: "r3", name: "3ª Rodada", number: 3 },
  ],
  matches: [
    ["m1", "r1", "a", "b", 2, 0],
    ["m2", "r2", "b", "c", 1, 1],
    ["m3", "r3", "c", "a", 0, 1],
  ].map(([id, roundId, home, away, homeScore, awayScore]) => ({
    id: String(id),
    roundId: String(roundId),
    roundName: null,
    group: null,
    homeTeamId: String(home),
    awayTeamId: String(away),
    homeClubId: String(home),
    awayClubId: String(away),
    homeScore: Number(homeScore),
    awayScore: Number(awayScore),
    homePenalties: null,
    awayPenalties: null,
    status: "played" as const,
    title: null,
  })),
};

describe("Série A em turno e returno", () => {
  it("espelha mandos e resultados e mantém exatamente a mesma ordem", () => {
    const before = computeDivisionStandings(season, season.matches);
    const doubled = mirrorLeagueSeason(season);
    const after = computeDivisionStandings(doubled, doubled.matches);

    expect(doubled.matches).toHaveLength(season.matches.length * 2);
    expect(doubled.rounds).toHaveLength(season.rounds.length * 2);
    expect(doubled.matches[3]).toMatchObject({
      homeClubId: "b",
      awayClubId: "a",
      homeScore: 0,
      awayScore: 2,
    });
    expect(after.map((row) => row.clubId)).toEqual(before.map((row) => row.clubId));
    for (let index = 0; index < before.length; index += 1) {
      expect(after[index].points).toBe(before[index].points * 2);
      expect(after[index].played).toBe(before[index].played * 2);
      expect(after[index].goalDifference).toBe(before[index].goalDifference * 2);
    }
    expect(isCompleteDoubleRoundRobin(doubled)).toBe(true);
  });

  it("é idempotente e não cria uma terceira perna", () => {
    const doubled = mirrorLeagueSeason(season);
    expect(mirrorLeagueSeason(doubled).matches).toHaveLength(doubled.matches.length);
  });

  it("remove uma duplicação acidental de quatro turnos", () => {
    const doubled = mirrorLeagueSeason(season);
    const quadrupled = {
      ...doubled,
      rounds: [
        ...doubled.rounds,
        ...doubled.rounds.map((round) => ({ ...round, id: `${round.id}-again`, number: round.number + 6 })),
      ],
      matches: [
        ...doubled.matches,
        ...doubled.matches.map((match) => ({
          ...match,
          id: `${match.id}-again`,
          roundId: match.roundId ? `${match.roundId}-again` : null,
        })),
      ],
    };
    const repaired = mirrorLeagueSeason(quadrupled);
    expect(repaired.matches).toHaveLength(doubled.matches.length);
    expect(computeDivisionStandings(repaired, repaired.matches).map((row) => row.clubId))
      .toEqual(computeDivisionStandings(quadrupled, quadrupled.matches).map((row) => row.clubId));
  });

  it("completa confrontos ausentes sem alterar a ordem", () => {
    const doubled = mirrorLeagueSeason(season);
    const incomplete = { ...doubled, matches: doubled.matches.filter((match) => !match.id.startsWith("m1")) };
    const before = computeDivisionStandings(incomplete, incomplete.matches).map((row) => row.clubId);
    const repaired = mirrorLeagueSeason(incomplete);
    expect(isCompleteDoubleRoundRobin(repaired)).toBe(true);
    expect(computeDivisionStandings(repaired, repaired.matches).map((row) => row.clubId)).toEqual(before);
  });

});
