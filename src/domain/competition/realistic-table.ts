import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";
import { computeDivisionStandings } from "./season-plan";
import { simulateBatchMatches, type ClubStrengthProfile } from "../simulation/engine";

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

function membershipScore(actual: readonly string[], expected: ReadonlySet<string>, weight: number): number {
  return actual.reduce((score, clubId) => score + (expected.has(clubId) ? weight : 0), 0);
}

function strengthOrderPenalty(
  table: ReturnType<typeof computeDivisionStandings>,
  cuts: readonly number[],
  strengths: ReadonlyMap<string, number>,
): number {
  const boundaries = [0, ...cuts, table.length];
  let penalty = 0;
  for (let bucket = 0; bucket < boundaries.length - 1; bucket += 1) {
    const start = boundaries[bucket];
    const end = boundaries[bucket + 1];
    const actual = table.slice(start, end).map((row) => row.clubId);
    const expected = [...actual].sort(
      (left, right) => (strengths.get(right) ?? 55) - (strengths.get(left) ?? 55),
    );
    const expectedRank = new Map(expected.map((clubId, index) => [clubId, index]));
    actual.forEach((clubId, index) => {
      const displacement = index - (expectedRank.get(clubId) ?? index);
      penalty += displacement * displacement;
    });
  }
  return penalty;
}

/**
 * Re-simulates a synthetic ladder instead of replacing deterministic wins with
 * deterministic draws. It protects manual scores and prioritizes the champion
 * and every configured qualification/relegation band, but allows the middle of
 * the table to move naturally.
 */
export function resimulateArtificialLeague(
  season: UniverseSeason,
  protectedMatchIds: ReadonlySet<string> = new Set(),
  attempts = 360,
  clubStrengths: ReadonlyMap<string, number> = new Map(),
): { season: UniverseSeason; score: number; preservedZones: boolean } {
  const original = computeDivisionStandings(season, season.matches);
  if (season.format !== "league" || original.length < 4 || original.some((row) => row.played === 0)) {
    return { season, score: 0, preservedZones: false };
  }
  const cuts = [
    season.zones.first,
    season.zones.first + season.zones.first2,
  ].filter((cut, index, all) => cut > 0 && cut < original.length && all.indexOf(cut) === index);
  const expectedBands = cuts.map((cut) => new Set(original.slice(0, cut).map((row) => row.clubId)));
  const rank = new Map(original.map((row, index) => [row.clubId, index]));
  const strongest = Math.max(65, ...season.participants.map((participant) => clubStrengths.get(participant.clubId) ?? 55));
  const protectedTop = new Set(
    original.slice(0, Math.max(season.zones.first, season.zones.first + season.zones.first2)).map((row) => row.clubId),
  );
  const profiles = new Map<string, ClubStrengthProfile>();
  for (const participant of season.participants) {
    const position = rank.get(participant.clubId) ?? Math.floor(original.length / 2);
    const measured = clubStrengths.get(participant.clubId) ?? 55;
    const qualificationNudge = protectedTop.has(participant.clubId) ? 3 : 0;
    const championNudge = position === 0 ? Math.max(0, strongest + 1 - measured) : 0;
    const overall = Math.max(38, Math.min(92, measured + qualificationNudge + championNudge));
    profiles.set(participant.teamExternalId, {
      id: participant.teamExternalId,
      overallStrength: overall,
      attackStrength: overall + 1,
      defenseStrength: overall - 1,
    });
  }
  const fixtures = season.matches
    .filter((match) => match.status !== "bye" && !protectedMatchIds.has(match.id))
    .map((match) => ({ id: match.id, homeId: match.homeTeamId, awayId: match.awayTeamId }));
  let best = season;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestPreserved = false;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const simulated = simulateBatchMatches(fixtures, profiles, {
      seed: hash(`${season.id}:${attempt}`),
      homeAdvantage: 0.1,
      randomness: 0.52,
      upsetFactor: 0.3,
      baseGoalsPerTeam: 1.25,
      allowPenalties: false,
    });
    const resultById = new Map(simulated.map((result) => [result.matchId, result]));
    const matches = season.matches.map((match) => {
      const result = resultById.get(match.id);
      return result ? {
        ...match,
        homeScore: result.homeScore,
        awayScore: result.awayScore,
        homePenalties: null,
        awayPenalties: null,
        status: "played" as const,
      } : match;
    });
    const table = computeDivisionStandings(season, matches);
    const champion = table[0]?.clubId === original[0]?.clubId;
    const bandsPreserved = expectedBands.every((expected, index) => {
      const actual = new Set(table.slice(0, cuts[index]).map((row) => row.clubId));
      return actual.size === expected.size && [...actual].every((clubId) => expected.has(clubId));
    });
    const preservedZones = champion && bandsPreserved;
    let score = champion ? 5000 : 0;
    expectedBands.forEach((expected, index) => {
      score += membershipScore(table.slice(0, cuts[index]).map((row) => row.clubId), expected, 120);
    });
    const leaderPpg = table[0].points / Math.max(1, table[0].played);
    const drawRate = table.reduce((sum, row) => sum + row.draws, 0)
      / Math.max(1, table.reduce((sum, row) => sum + row.played, 0));
    score -= Math.abs(leaderPpg - 2.2) * 180;
    score -= Math.abs(drawRate - 0.24) * 120;
    score -= table[0].wins === table[0].played ? 2000 : 0;
    // Dentro de cada faixa protegida, prefira a classificação mais coerente
    // com a força dos clubes. Isso evita um clube forte perdido no fim da tabela.
    score -= strengthOrderPenalty(table, cuts, clubStrengths) * 16;
    if (preservedZones) score += 10000;
    if (score > bestScore) {
      bestScore = score;
      best = { ...season, matches };
      bestPreserved = preservedZones;
    }
  }
  return { season: best, score: bestScore, preservedZones: bestPreserved };
}
