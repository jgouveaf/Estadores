import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";

function playedPairKey(match: UniverseMatch): string {
  return [match.homeClubId, match.awayClubId].sort().join("|");
}

export function isCompleteDoubleRoundRobin(season: UniverseSeason): boolean {
  if (season.format !== "league") return false;
  const matches = season.matches.filter((match) => match.status !== "bye");
  const expected = season.participants.length * (season.participants.length - 1);
  if (matches.length !== expected) return false;
  const pairings = new Map<string, UniverseMatch[]>();
  for (const match of matches) {
    const key = playedPairKey(match);
    pairings.set(key, [...(pairings.get(key) ?? []), match]);
  }
  return [...pairings.values()].every(
    (pair) => pair.length >= 2 && pair.some((match) =>
      pair.some(
        (other) => match.homeClubId === other.awayClubId && match.awayClubId === other.homeClubId,
      ),
    ),
  );
}

function trimRepeatedDoubleRoundRobin(season: UniverseSeason): UniverseSeason {
  const expected = season.participants.length * (season.participants.length - 1);
  const nonByeCount = season.matches.filter((match) => match.status !== "bye").length;
  if (nonByeCount <= expected) return season;
  let seen = 0;
  let end = 0;
  for (; end < season.matches.length && seen < expected; end += 1) {
    if (season.matches[end].status !== "bye") seen += 1;
  }
  const matches = season.matches.slice(0, end);
  const roundIds = new Set(matches.map((match) => match.roundId).filter(Boolean));
  const candidate = {
    ...season,
    twoLegged: true,
    rounds: season.rounds.filter((round) => roundIds.has(round.id)),
    matches,
  };
  return isCompleteDoubleRoundRobin(candidate) ? candidate : season;
}

/**
 * Adds a mirrored return leg. Played scores are swapped with the home/away
 * teams, so every club repeats exactly its first-leg sporting record.
 */
export function mirrorLeagueSeason(season: UniverseSeason): UniverseSeason {
  season = trimRepeatedDoubleRoundRobin(season);
  if (season.format !== "league" || isCompleteDoubleRoundRobin(season)) {
    return { ...season, twoLegged: season.format === "league" ? true : season.twoLegged };
  }

  const maxRound = Math.max(0, ...season.rounds.map((round) => round.number));
  const roundIdMap = new Map(
    season.rounds.map((round) => [round.id, `${round.id}-return`] as const),
  );
  const returnRounds = season.rounds.map((round) => ({
    ...round,
    id: roundIdMap.get(round.id)!,
    number: round.number + maxRound,
    name: `${round.number + maxRound}ª Rodada`,
  }));
  const returnMatches = season.matches.map((match, index) => {
    const mappedRoundId = match.roundId ? roundIdMap.get(match.roundId) : null;
    const round = mappedRoundId
      ? returnRounds.find((item) => item.id === mappedRoundId)
      : null;
    return {
      ...match,
      id: `${match.id}-return`,
      roundId: mappedRoundId ?? match.roundId,
      roundName: round?.name ?? match.roundName,
      homeTeamId: match.awayTeamId,
      awayTeamId: match.homeTeamId,
      homeClubId: match.awayClubId,
      awayClubId: match.homeClubId,
      homeScore: match.awayScore,
      awayScore: match.homeScore,
      homePenalties: match.awayPenalties,
      awayPenalties: match.homePenalties,
      title: match.title ? `${match.title} — Volta` : null,
      // Keep stable uniqueness even for legacy rows without round metadata.
      ...(mappedRoundId ? {} : { id: `${match.id}-return-${index + 1}` }),
    } satisfies UniverseMatch;
  });

  return {
    ...season,
    twoLegged: true,
    rounds: [...season.rounds, ...returnRounds],
    matches: [...season.matches, ...returnMatches],
  };
}
