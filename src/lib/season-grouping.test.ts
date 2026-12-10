import { describe, expect, it } from "vitest";
import {
  filterKnockoutParticipants,
  isExcludedCompetitionEdition,
  isExcludedPaulisteiraoEdition,
  normalizeMineiraoSeriesBAsLeague,
} from "./season-grouping";
import type { UniverseSeason } from "./universe-data";

describe("Paulisteirão edition visibility", () => {
  it("excludes the inclusive 2011–2024 range only for Paulisteirão", () => {
    expect(isExcludedPaulisteiraoEdition("paulisteirao", "Série A - 2011")).toBe(true);
    expect(isExcludedPaulisteiraoEdition("paulisteirao", "Série B 2024")).toBe(true);
    expect(isExcludedPaulisteiraoEdition("paulisteirao", "Série A - 2010")).toBe(false);
    expect(isExcludedPaulisteiraoEdition("paulisteirao", "Série A - 2025")).toBe(false);
    expect(isExcludedPaulisteiraoEdition("campineiro", "Série A - 2020")).toBe(false);
    expect(isExcludedPaulisteiraoEdition("paulisteirao", "Série A - Histórico")).toBe(false);
  });
});

describe("Mineirão edition and league normalization", () => {
  it("excludes only the 2027 Mineirão edition", () => {
    expect(isExcludedCompetitionEdition("mineirao", "Série A - 2027")).toBe(true);
    expect(isExcludedCompetitionEdition("mineirao", "Série B 2027")).toBe(true);
    expect(isExcludedCompetitionEdition("mineirao", "Série A - 2026")).toBe(false);
    expect(isExcludedCompetitionEdition("paulisteirao", "Série A - 2027")).toBe(false);
  });

  it("turns Mineirão Série B into one 12-club league and clears group labels", () => {
    const season: UniverseSeason = {
      id: "mineirao::serie-b-2025",
      competitionKey: "mineirao",
      competitionName: "Mineirão",
      scope: "domestic",
      federationCode: "MG",
      label: "Série B - 2025",
      divisionName: "Série B",
      format: "groups",
      twoLegged: false,
      zones: { first: 3, first2: 0, last: 20, last2: 0 },
      participants: Array.from({ length: 12 }, (_, index) => ({
        teamExternalId: `team-${index + 1}`,
        clubId: `club-${index + 1}`,
        name: `Club ${index + 1}`,
        group: index % 2 === 0 ? "A" : "B",
        badgeUrl: null,
      })),
      rounds: [],
      matches: [{
        id: "match-1",
        roundId: null,
        roundName: null,
        group: "A",
        homeTeamId: "team-1",
        awayTeamId: "team-2",
        homeClubId: "club-1",
        awayClubId: "club-2",
        homeScore: 1,
        awayScore: 0,
        homePenalties: null,
        awayPenalties: null,
        status: "played",
        title: null,
      }],
    };

    const normalized = normalizeMineiraoSeriesBAsLeague(season);
    expect(normalized.format).toBe("league");
    expect(normalized.participants).toHaveLength(12);
    expect(normalized.participants.every((participant) => participant.group === null)).toBe(true);
    expect(normalized.matches.every((match) => match.group === null)).toBe(true);
  });

  it("keeps only teams with actual matches in a knockout phase", () => {
    const participants = Array.from({ length: 27 }, (_, index) => ({
      teamExternalId: `team-${index + 1}`,
    }));
    const activeTeams = new Set(Array.from({ length: 12 }, (_, index) => `team-${index + 1}`));

    expect(filterKnockoutParticipants(participants, activeTeams)).toHaveLength(12);
    expect(filterKnockoutParticipants(participants, activeTeams).map((team) => team.teamExternalId))
      .toEqual([...activeTeams]);
    expect(filterKnockoutParticipants(participants, new Set())).toHaveLength(27);
  });
});
