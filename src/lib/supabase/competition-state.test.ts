import { describe, expect, it } from "vitest";
import type { UniverseSeason } from "@/lib/universe-data";
import { applyResultOverrides, type ResultOverride } from "./competition-state";

describe("applyResultOverrides", () => {
  it("restores a saved score in a generated managed phase", () => {
    const season: UniverseSeason = {
      id: "generated-2026",
      competitionKey: "copa-da-federacao",
      competitionName: "Copa da Federação",
      scope: "international",
      federationCode: null,
      label: "Copa da Federação 2026 — GRUPOS",
      divisionName: null,
      format: "groups",
      twoLegged: false,
      zones: { first: 0, first2: 0, last: 0, last2: 0 },
      participants: [],
      rounds: [],
      matches: [{
        id: "match-1",
        roundId: "round-1",
        roundName: "Rodada 1",
        group: "A",
        homeTeamId: "home",
        awayTeamId: "away",
        homeClubId: "home",
        awayClubId: "away",
        homeScore: null,
        awayScore: null,
        homePenalties: null,
        awayPenalties: null,
        status: "scheduled",
        title: null,
      }],
    };
    const override: ResultOverride = {
      external_match_id: "match-1",
      status: "played",
      home_score: 1,
      away_score: 0,
      home_penalties: null,
      away_penalties: null,
    };

    const restored = applyResultOverrides(season, new Map([[override.external_match_id, override]]));

    expect(restored.matches[0]).toMatchObject({ status: "played", homeScore: 1, awayScore: 0 });
  });
});
