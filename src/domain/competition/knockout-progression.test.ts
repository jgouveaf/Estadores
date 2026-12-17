import { describe, expect, it } from "vitest";
import type { UniverseSeason } from "@/lib/universe-data";
import { advanceCompletedKnockout, matchRequiresPenalties, normalizeKnockoutPenalties } from "./knockout-progression";

describe("progressão do mata-mata", () => {
  it("cria a rodada seguinte somente após todos os confrontos terminarem", () => {
    const ids = ["a", "b", "c", "d"];
    const season: UniverseSeason = {
      id: "cup-ko", competitionKey: "cup", competitionName: "Cup", scope: "international",
      federationCode: null, label: "Cup 2027 — Mata-Mata", divisionName: null,
      format: "knockout", twoLegged: false, zones: { first: 0, first2: 0, last: 0, last2: 0 },
      participants: ids.map((id) => ({ teamExternalId: id, clubId: id, name: id, group: null, badgeUrl: null })),
      rounds: [{ id: "r1", name: "Semifinal", number: 1 }],
      matches: [["a", "b", 2, 0], ["c", "d", 1, 0]].map(([home, away, hs, as], index) => ({
        id: `m${index}`, roundId: "r1", roundName: "Semifinal", group: null,
        homeTeamId: String(home), awayTeamId: String(away), homeClubId: String(home), awayClubId: String(away),
        homeScore: Number(hs), awayScore: Number(as), homePenalties: null, awayPenalties: null,
        status: "played" as const, title: `Confronto ${index + 1}`,
      })),
    };
    const advanced = advanceCompletedKnockout(season);
    expect(advanced?.rounds.at(-1)?.name).toBe("Final");
    expect(advanced?.matches.at(-1)).toMatchObject({ homeTeamId: "a", awayTeamId: "c", status: "scheduled" });
  });

  it("só permite pênaltis no último jogo quando o agregado termina empatado", () => {
    const base = {
      id: "cup-ko-2", competitionKey: "cup", competitionName: "Cup", scope: "international" as const,
      federationCode: null, label: "Cup 2027 — Mata-Mata", divisionName: null,
      format: "knockout" as const, twoLegged: true, zones: { first: 0, first2: 0, last: 0, last2: 0 },
      participants: ["a", "b"].map((id) => ({ teamExternalId: id, clubId: id, name: id, group: null, badgeUrl: null })),
      rounds: [{ id: "r1", name: "Final", number: 1 }],
    };
    const matches = [
      { id: "m1", roundId: "r1", roundName: "Final", group: null, homeTeamId: "a", awayTeamId: "b", homeClubId: "a", awayClubId: "b", homeScore: 1, awayScore: 0, homePenalties: 5, awayPenalties: 4, status: "played" as const, title: "Confronto 1 · Jogo 1" },
      { id: "m2", roundId: "r1", roundName: "Final", group: null, homeTeamId: "b", awayTeamId: "a", homeClubId: "b", awayClubId: "a", homeScore: 2, awayScore: 1, homePenalties: null, awayPenalties: null, status: "played" as const, title: "Confronto 1 · Jogo 2" },
    ];
    const season: UniverseSeason = { ...base, matches };
    expect(matchRequiresPenalties(season, matches, "m1")).toBe(false);
    expect(matchRequiresPenalties(season, matches, "m2")).toBe(true);
    const normalized = normalizeKnockoutPenalties(season, matches, () => ({ homePenalties: 4, awayPenalties: 5 }));
    expect(normalized[0].homePenalties).toBeNull();
    expect(normalized[1]).toMatchObject({ homePenalties: 4, awayPenalties: 5 });
    expect(advanceCompletedKnockout({ ...season, matches: normalized })).toBeNull();
  });
});
