import { describe, expect, it } from "vitest";
import { createRecopaLeaguePhase } from "./recopa";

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
});
