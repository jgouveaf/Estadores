import { describe, expect, it } from "vitest";
import { createRecopaLeaguePhase, selectRecopaChampions } from "./recopa";

describe("Recopa", () => {
  it("agenda 26 campeões em seis rodadas sem repetir confronto", () => {
    const participants = Array.from({ length: 26 }, (_, index) => ({
      teamExternalId: `t${index + 1}`, clubId: `c${index + 1}`,
      name: `Time ${index + 1}`, badgeUrl: null, group: null,
    }));
    const season = createRecopaLeaguePhase({ year: 2027, participants });
    expect(season.rounds).toHaveLength(6);
    expect(season.matches).toHaveLength(78);
    const appearances = new Map<string, number>();
    const ties = new Set<string>();
    for (const match of season.matches) {
      appearances.set(match.homeTeamId, (appearances.get(match.homeTeamId) ?? 0) + 1);
      appearances.set(match.awayTeamId, (appearances.get(match.awayTeamId) ?? 0) + 1);
      ties.add([match.homeTeamId, match.awayTeamId].sort().join("|"));
    }
    expect([...appearances.values()]).toEqual(Array(26).fill(6));
    expect(ties.size).toBe(78);
    expect(season.zones.first).toBe(16);
  });

  it("usa campeões do mesmo ano da Recopa, nunca da edição anterior", () => {
    const standings = [
      { federationCode: "SP", year: 2025, clubId: "sp-antigo", name: "Antigo", badgeUrl: null },
      { federationCode: "SP", year: 2026, clubId: "sp-campeao", name: "Campeão", badgeUrl: null },
      { federationCode: "SP", year: 2026, clubId: "sp-vice", name: "Vice", badgeUrl: null },
    ];
    expect(selectRecopaChampions(standings, 2026, new Set(["SP"])).map((club) => club.clubId))
      .toEqual(["sp-campeao"]);
  });
});
