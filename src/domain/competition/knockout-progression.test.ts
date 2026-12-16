import { describe, expect, it } from "vitest";
import type { UniverseSeason } from "@/lib/universe-data";
import { advanceCompletedKnockout } from "./knockout-progression";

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
});
