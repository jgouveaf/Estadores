import { describe, expect, it } from "vitest";
import type { UniverseSeason } from "@/lib/universe-data";
import { computeDivisionStandings } from "./season-plan";
import { diversifyLeagueResults, resimulateArtificialLeague } from "./realistic-table";

function ladderSeason(): UniverseSeason {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const matches: UniverseSeason["matches"] = [];
  for (let left = 0; left < ids.length; left += 1) {
    for (let right = left + 1; right < ids.length; right += 1) {
      for (const [home, away] of [[ids[left], ids[right]], [ids[right], ids[left]]]) {
        const strongerHome = ids.indexOf(home) < ids.indexOf(away);
        matches.push({
          id: `m-${home}-${away}`,
          roundId: null,
          roundName: null,
          group: null,
          homeTeamId: home,
          awayTeamId: away,
          homeClubId: home,
          awayClubId: away,
          homeScore: strongerHome ? 1 : 0,
          awayScore: strongerHome ? 0 : 1,
          homePenalties: null,
          awayPenalties: null,
          status: "played",
          title: null,
        });
      }
    }
  }
  return {
    id: "ladder",
    competitionKey: "test",
    competitionName: "Teste",
    scope: "domestic",
    federationCode: "TS",
    label: "Série A - 2027",
    divisionName: "Série A",
    format: "league",
    twoLegged: true,
    zones: { first: 1, first2: 1, last: 0, last2: 1 },
    participants: ids.map((id) => ({ teamExternalId: id, clubId: id, name: id, group: null, badgeUrl: null })),
    rounds: [],
    matches,
  };
}

describe("classificação realista", () => {
  it("introduz variação sem trocar nenhuma posição", () => {
    const season = ladderSeason();
    const before = computeDivisionStandings(season, season.matches);
    const result = diversifyLeagueResults(season);
    const after = computeDivisionStandings(result.season, result.season.matches);
    expect(result.changedPairs).toBeGreaterThan(0);
    expect(after.map((row) => row.clubId)).toEqual(before.map((row) => row.clubId));
    expect(after.reduce((sum, row) => sum + row.draws, 0)).toBeGreaterThan(0);
    expect(after[0].wins).toBeLessThan(after[0].played);
  });
});

describe("ressimulação realista", () => {
  it("remove a escadinha sem trocar o campeão nem as zonas", () => {
    const season = ladderSeason();
    const before = computeDivisionStandings(season, season.matches);
    const result = resimulateArtificialLeague(season, new Set(), 500);
    const after = computeDivisionStandings(result.season, result.season.matches);
    expect(result.preservedZones).toBe(true);
    expect(after[0].clubId).toBe(before[0].clubId);
    expect(after[0].wins).toBeLessThan(after[0].played - 1);
    expect(after.map((row) => row.points)).not.toEqual(before.map((row) => row.points));
  });

  it("ordena cada faixa protegida de forma coerente com a força", () => {
    const season = ladderSeason();
    const strengths = new Map([
      ["a", 90], ["b", 80], ["c", 55], ["d", 60], ["e", 70], ["f", 88],
    ]);
    const result = resimulateArtificialLeague(season, new Set(), 500, strengths);
    const order = computeDivisionStandings(result.season, result.season.matches).map((row) => row.clubId);

    expect(result.preservedZones).toBe(true);
    expect(order.indexOf("f")).toBeLessThan(order.indexOf("c"));
    expect(order.indexOf("e")).toBeLessThan(order.indexOf("c"));
  });
});
