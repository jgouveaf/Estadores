import type { CompetitionRecord, Regulation, StandingRow } from "./types";

function emptyRow(participantId: string): StandingRow {
  return {
    participantId,
    position: 0,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    goalDifference: 0,
    points: 0,
  };
}

export function calculateStandings(
  participantIds: readonly string[],
  records: readonly CompetitionRecord[],
  regulation: Regulation,
): StandingRow[] {
  const rows = new Map(participantIds.map((id) => [id, emptyRow(id)]));

  for (const match of records) {
    if (match.status === "bye") continue;
    const home = rows.get(match.homeId);
    const away = rows.get(match.awayId);
    if (!home || !away) throw new Error(`Partida ${match.id} referencia participante inexistente`);
    if (match.homeId === match.awayId) throw new Error(`Partida ${match.id} repete o mesmo participante; registre como BYE`);
    if (match.homeScore < 0 || match.awayScore < 0) throw new Error(`Partida ${match.id} possui placar negativo`);

    home.played += 1;
    away.played += 1;
    home.goalsFor += match.homeScore;
    home.goalsAgainst += match.awayScore;
    away.goalsFor += match.awayScore;
    away.goalsAgainst += match.homeScore;

    if (match.homeScore > match.awayScore) {
      home.wins += 1;
      away.losses += 1;
      home.points += regulation.points.win;
      away.points += regulation.points.loss;
    } else if (match.homeScore < match.awayScore) {
      away.wins += 1;
      home.losses += 1;
      away.points += regulation.points.win;
      home.points += regulation.points.loss;
    } else {
      home.draws += 1;
      away.draws += 1;
      home.points += regulation.points.draw;
      away.points += regulation.points.draw;
    }
  }

  for (const row of rows.values()) row.goalDifference = row.goalsFor - row.goalsAgainst;

  const supportedComparators = {
    points: (a: StandingRow, b: StandingRow) => b.points - a.points,
    wins: (a: StandingRow, b: StandingRow) => b.wins - a.wins,
    goal_difference: (a: StandingRow, b: StandingRow) => b.goalDifference - a.goalDifference,
    goals_for: (a: StandingRow, b: StandingRow) => b.goalsFor - a.goalsFor,
  } as const;

  const ordered = [...rows.values()].sort((a, b) => {
    for (const criterion of regulation.tieBreakers) {
      if (criterion in supportedComparators) {
        const result = supportedComparators[criterion as keyof typeof supportedComparators](a, b);
        if (result !== 0) return result;
      }
    }
    return a.participantId.localeCompare(b.participantId);
  });

  return ordered.map((row, index) => ({ ...row, position: index + 1 }));
}

