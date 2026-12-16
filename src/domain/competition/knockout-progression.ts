import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";
import { resolveKnockoutTie } from "./scheduler";

function roundName(teams: number): string {
  if (teams <= 2) return "Final";
  if (teams <= 4) return "Semifinal";
  if (teams <= 8) return "Quartas de Final";
  if (teams <= 16) return "Oitavas de Final";
  return `Fase de ${teams}`;
}

export function advanceCompletedKnockout(season: UniverseSeason): UniverseSeason | null {
  if (season.format !== "knockout" || season.rounds.length === 0) return null;
  const latestRound = [...season.rounds].sort((a, b) => b.number - a.number)[0];
  const current = season.matches.filter((match) => match.roundId === latestRound.id);
  if (current.some((match) => match.status === "scheduled")) return null;
  const ties = new Map<string, UniverseMatch[]>();
  for (const match of current) {
    const key = match.status === "bye"
      ? `bye:${match.homeTeamId}`
      : match.title?.match(/Confronto\s+(\d+)/i)?.[1] ?? [match.homeTeamId, match.awayTeamId].sort().join("|");
    ties.set(key, [...(ties.get(key) ?? []), match]);
  }
  const winners: string[] = [];
  for (const matches of ties.values()) {
    if (matches[0]?.status === "bye") {
      winners.push(matches[0].homeTeamId);
      continue;
    }
    const first = matches[0];
    const second = matches[1] ?? null;
    if (!first || first.homeScore === null || first.awayScore === null) return null;
    const result = resolveKnockoutTie(
      {
        homeId: first.homeTeamId,
        awayId: first.awayTeamId,
        homeScore: first.homeScore,
        awayScore: first.awayScore,
        homePenalties: first.homePenalties,
        awayPenalties: first.awayPenalties,
      },
      second && second.homeScore !== null && second.awayScore !== null ? {
        homeId: second.homeTeamId,
        awayId: second.awayTeamId,
        homeScore: second.homeScore,
        awayScore: second.awayScore,
        homePenalties: second.homePenalties,
        awayPenalties: second.awayPenalties,
      } : null,
    );
    if (!result.winnerId) return null;
    winners.push(result.winnerId);
  }
  if (winners.length <= 1) return null;

  const number = latestRound.number + 1;
  const name = roundName(winners.length);
  const id = `${season.id}-r-${number}`;
  const participants = new Map(season.participants.map((participant) => [participant.teamExternalId, participant]));
  const matches: UniverseMatch[] = [];
  let matchIndex = season.matches.length + 1;
  for (let index = 0; index < winners.length; index += 2) {
    const home = participants.get(winners[index]);
    const away = participants.get(winners[index + 1]);
    if (!home) continue;
    if (!away) {
      matches.push({
        id: `${season.id}-m-${matchIndex++}`,
        roundId: id,
        roundName: name,
        group: null,
        homeTeamId: home.teamExternalId,
        awayTeamId: home.teamExternalId,
        homeClubId: home.clubId,
        awayClubId: home.clubId,
        homeScore: null,
        awayScore: null,
        homePenalties: null,
        awayPenalties: null,
        status: "bye",
        title: "BYE",
      });
      continue;
    }
    const legs = season.twoLegged ? [[home, away], [away, home]] : [[home, away]];
    legs.forEach(([host, visitor], leg) => matches.push({
      id: `${season.id}-m-${matchIndex++}`,
      roundId: id,
      roundName: name,
      group: null,
      homeTeamId: host.teamExternalId,
      awayTeamId: visitor.teamExternalId,
      homeClubId: host.clubId,
      awayClubId: visitor.clubId,
      homeScore: null,
      awayScore: null,
      homePenalties: null,
      awayPenalties: null,
      status: "scheduled",
      title: `Confronto ${Math.floor(index / 2) + 1}${season.twoLegged ? ` · Jogo ${leg + 1}` : ""}`,
    }));
  }
  return {
    ...season,
    rounds: [...season.rounds, { id, name, number }],
    matches: [...season.matches, ...matches],
  };
}
