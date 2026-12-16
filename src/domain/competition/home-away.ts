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

function isPartialDoubleRoundRobin(season: UniverseSeason): boolean {
  const pairings = new Map<string, UniverseMatch[]>();
  for (const match of season.matches.filter((item) => item.status !== "bye")) {
    const key = playedPairKey(match);
    pairings.set(key, [...(pairings.get(key) ?? []), match]);
  }
  return pairings.size > 0 && [...pairings.values()].every(
    (pair) => pair.length === 2
      && pair[0].homeClubId === pair[1].awayClubId
      && pair[0].awayClubId === pair[1].homeClubId,
  );
}

function completeMissingDoublePairings(season: UniverseSeason): UniverseSeason {
  const existing = new Set(
    season.matches.filter((match) => match.status !== "bye").map(playedPairKey),
  );
  const missing: Array<[UniverseSeason["participants"][number], UniverseSeason["participants"][number]]> = [];
  for (let left = 0; left < season.participants.length; left += 1) {
    for (let right = left + 1; right < season.participants.length; right += 1) {
      const pair: [UniverseSeason["participants"][number], UniverseSeason["participants"][number]] = [
        season.participants[left],
        season.participants[right],
      ];
      const key = [pair[0].clubId, pair[1].clubId].sort().join("|");
      if (!existing.has(key)) missing.push(pair);
    }
  }
  if (missing.length === 0) return season;
  const allPlayed = season.matches.every((match) => match.status === "played" || match.status === "bye");
  const maxRound = Math.max(0, ...season.rounds.map((round) => round.number));
  const rounds = [...season.rounds];
  const matches = [...season.matches];
  const batches: typeof missing[] = [];
  for (const pair of missing) {
    const batch = batches.find((candidate) => {
      const used = new Set(candidate.flatMap(([home, away]) => [home.clubId, away.clubId]));
      return !used.has(pair[0].clubId) && !used.has(pair[1].clubId);
    });
    if (batch) batch.push(pair);
    else batches.push([pair]);
  }
  batches.forEach((batch, batchIndex) => {
    const firstRound = maxRound + batchIndex + 1;
    const secondRound = maxRound + batches.length + batchIndex + 1;
    rounds.push(
      { id: `${season.id}-missing-round-${firstRound}`, name: `${firstRound}ª Rodada`, number: firstRound },
      { id: `${season.id}-missing-round-${secondRound}`, name: `${secondRound}ª Rodada`, number: secondRound },
    );
    batch.forEach(([home, away], pairIndex) => {
      const index = missing.findIndex((pair) => pair[0].clubId === home.clubId && pair[1].clubId === away.clubId);
    const create = (
      round: number,
      homeTeam: typeof home,
      awayTeam: typeof away,
      suffix: string,
    ): UniverseMatch => ({
      id: `${season.id}-missing-${index + 1}-${suffix}`,
      roundId: `${season.id}-missing-round-${round}`,
      roundName: `${round}ª Rodada`,
      group: null,
      homeTeamId: homeTeam.teamExternalId,
      awayTeamId: awayTeam.teamExternalId,
      homeClubId: homeTeam.clubId,
      awayClubId: awayTeam.clubId,
      homeScore: allPlayed ? 1 : null,
      awayScore: allPlayed ? 1 : null,
      homePenalties: null,
      awayPenalties: null,
      status: allPlayed ? "played" : "scheduled",
      title: null,
    });
      matches.push(
        create(firstRound, home, away, `ida-${pairIndex + 1}`),
        create(secondRound, away, home, `volta-${pairIndex + 1}`),
      );
    });
  });
  return { ...season, twoLegged: true, rounds, matches };
}

/**
 * Adds a mirrored return leg. Played scores are swapped with the home/away
 * teams, so every club repeats exactly its first-leg sporting record.
 */
export function mirrorLeagueSeason(season: UniverseSeason): UniverseSeason {
  season = trimRepeatedDoubleRoundRobin(season);
  if (isPartialDoubleRoundRobin(season)) {
    return completeMissingDoublePairings(season);
  }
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

  return completeMissingDoublePairings({
    ...season,
    twoLegged: true,
    rounds: [...season.rounds, ...returnRounds],
    matches: [...season.matches, ...returnMatches],
  });
}
