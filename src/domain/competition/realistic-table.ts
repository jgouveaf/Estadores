import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";
import { computeDivisionStandings } from "./season-plan";

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function sameOrder(season: UniverseSeason, matches: readonly UniverseMatch[], order: readonly string[]): boolean {
  return computeDivisionStandings(season, matches).every((row, index) => row.clubId === order[index]);
}

/** Adds draws and occasional upsets while never changing the supplied table order. */
export function diversifyLeagueResults(
  season: UniverseSeason,
  protectedMatchIds: ReadonlySet<string> = new Set(),
): { season: UniverseSeason; changedPairs: number } {
  if (season.format !== "league") return { season, changedPairs: 0 };
  const standings = computeDivisionStandings(season, season.matches);
  if (standings.some((row) => row.played === 0)) return { season, changedPairs: 0 };
  const desiredOrder = standings.map((row) => row.clubId);
  const rank = new Map(desiredOrder.map((clubId, index) => [clubId, index]));
  const pairs = new Map<string, number[]>();
  season.matches.forEach((match, index) => {
    if (match.status !== "played") return;
    const key = [match.homeClubId, match.awayClubId].sort().join("|");
    pairs.set(key, [...(pairs.get(key) ?? []), index]);
  });
  const candidates = [...pairs.entries()]
    .filter(([, indexes]) => indexes.length === 2 && indexes.every((index) => !protectedMatchIds.has(season.matches[index].id)))
    .sort(([left], [right]) => {
      const champion = desiredOrder[0];
      const leftPriority = left.split("|").includes(champion) ? 0 : 1;
      const rightPriority = right.split("|").includes(champion) ? 0 : 1;
      return leftPriority - rightPriority || hash(`${season.id}:${left}`) - hash(`${season.id}:${right}`);
    });
  let matches = [...season.matches];
  let changedPairs = 0;
  const targetChanges = Math.max(2, Math.round(season.participants.length * 0.8));

  for (const [, indexes] of candidates) {
    if (changedPairs >= targetChanges) break;
    const first = matches[indexes[0]];
    const leftRank = rank.get(first.homeClubId) ?? 999;
    const rightRank = rank.get(first.awayClubId) ?? 999;
    const distance = Math.abs(leftRank - rightRank);
    if (distance < 2) continue;
    const proposed = [...matches];
    const makeUpset = distance >= 7 && hash(`${first.id}:upset`) % 5 === 0;
    for (const index of indexes) {
      const match = proposed[index];
      if (!makeUpset) {
        proposed[index] = { ...match, homeScore: 1, awayScore: 1, homePenalties: null, awayPenalties: null };
        continue;
      }
      const weakerClub = leftRank > rightRank ? first.homeClubId : first.awayClubId;
      const weakerAtHome = match.homeClubId === weakerClub;
      proposed[index] = {
        ...match,
        homeScore: weakerAtHome ? 2 : 0,
        awayScore: weakerAtHome ? 0 : 2,
        homePenalties: null,
        awayPenalties: null,
      };
    }
    if (!sameOrder(season, proposed, desiredOrder)) continue;
    matches = proposed;
    changedPairs += 1;
  }

  return { season: { ...season, matches }, changedPairs };
}
