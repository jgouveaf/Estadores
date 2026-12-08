import type { CompetitionRecord, FormResult, PlayedMatch, Regulation, StandingRow } from "./types";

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
    winRate: 0,
    form: [],
  };
}

function buildRows(
  participantIds: readonly string[],
  records: readonly CompetitionRecord[],
  regulation: Regulation,
): Map<string, StandingRow> {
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

    let homeResult: FormResult;
    let awayResult: FormResult;

    if (match.homeScore > match.awayScore) {
      home.wins += 1;
      away.losses += 1;
      home.points += regulation.points.win;
      away.points += regulation.points.loss;
      homeResult = "W";
      awayResult = "L";
    } else if (match.homeScore < match.awayScore) {
      away.wins += 1;
      home.losses += 1;
      away.points += regulation.points.win;
      home.points += regulation.points.loss;
      homeResult = "L";
      awayResult = "W";
    } else {
      home.draws += 1;
      away.draws += 1;
      home.points += regulation.points.draw;
      away.points += regulation.points.draw;
      homeResult = "D";
      awayResult = "D";
    }

    home.form.push(homeResult);
    away.form.push(awayResult);
  }

  for (const row of rows.values()) {
    row.goalDifference = row.goalsFor - row.goalsAgainst;
    const maxPoints = row.played * Math.max(regulation.points.win, 1);
    row.winRate = row.played > 0 ? Math.round((row.points / maxPoints) * 1000) / 10 : 0;
    if (row.form.length > 5) row.form = row.form.slice(-5);
  }

  return rows;
}

function compareBasic(a: StandingRow, b: StandingRow, criterion: string): number {
  switch (criterion) {
    case "points":
      return b.points - a.points;
    case "wins":
      return b.wins - a.wins;
    case "goal_difference":
      return b.goalDifference - a.goalDifference;
    case "goals_for":
      return b.goalsFor - a.goalsFor;
    case "goals_against":
      return a.goalsAgainst - b.goalsAgainst;
    default:
      return 0;
  }
}

function compareHeadToHead(
  aId: string,
  bId: string,
  playedMatches: readonly PlayedMatch[],
  regulation: Regulation,
): number {
  const h2h = playedMatches.filter(
    (m) => (m.homeId === aId && m.awayId === bId) || (m.homeId === bId && m.awayId === aId),
  );
  if (h2h.length === 0) return 0;
  const mini = buildRows([aId, bId], h2h, regulation);
  const rowA = mini.get(aId)!;
  const rowB = mini.get(bId)!;
  if (rowB.points !== rowA.points) return rowB.points - rowA.points;
  if (rowB.goalDifference !== rowA.goalDifference) return rowB.goalDifference - rowA.goalDifference;
  return rowB.goalsFor - rowA.goalsFor;
}

export function calculateStandings(
  participantIds: readonly string[],
  records: readonly CompetitionRecord[],
  regulation: Regulation,
): StandingRow[] {
  const rows = buildRows(participantIds, records, regulation);
  const playedMatches = records.filter((r): r is PlayedMatch => r.status !== "bye");

  const ordered = [...rows.values()].sort((a, b) => {
    for (const criterion of regulation.tieBreakers) {
      const result =
        criterion === "head_to_head"
          ? compareHeadToHead(a.participantId, b.participantId, playedMatches, regulation)
          : compareBasic(a, b, criterion);
      if (result !== 0) return result;
    }
    return a.participantId.localeCompare(b.participantId);
  });

  return ordered.map((row, index) => ({ ...row, position: index + 1 }));
}
