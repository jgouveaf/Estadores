import { describe, expect, it } from "vitest";
import { matchBelongsToSelectedRound } from "./round-filter";
import type { UniverseMatch } from "@/lib/universe-data";

function match(group: string): UniverseMatch {
  return {
    id: `m-${group}`,
    roundId: `cup-g-${group}-r-1`,
    roundName: "1ª Rodada",
    group,
    homeTeamId: `${group}1`,
    awayTeamId: `${group}2`,
    homeClubId: `${group}1`,
    awayClubId: `${group}2`,
    homeScore: null,
    awayScore: null,
    homePenalties: null,
    awayPenalties: null,
    status: "scheduled",
    title: null,
  };
}

describe("filtro de rodadas por grupo", () => {
  it("mostra a primeira rodada do Grupo B mesmo quando o seletor usa o id do Grupo A", () => {
    expect(matchBelongsToSelectedRound(
      match("B"),
      "groups",
      { id: "cup-g-A-r-1", name: "1ª Rodada" },
    )).toBe(true);
  });

  it("continua usando o id exato no mata-mata", () => {
    expect(matchBelongsToSelectedRound(
      match("B"),
      "knockout",
      { id: "cup-g-A-r-1", name: "1ª Rodada" },
    )).toBe(false);
  });
});
