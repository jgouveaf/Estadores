import { generateKnockoutOpeningRound } from "./scheduler";
import { calculateStandings } from "./standings";
import type { CompetitionRecord, Regulation, StandingRow } from "./types";

export interface GroupParticipant {
  id: string;
  group: string | null;
}

export interface GroupMatch {
  id: string;
  group: string | null;
  homeId: string;
  awayId: string;
  homeScore: number | null;
  awayScore: number | null;
  status: "played" | "scheduled" | "bye";
}

export interface GroupQualifier {
  participantId: string;
  group: string;
  position: number;
}

interface RankedGroupRow extends StandingRow {
  group: string;
}

function compareRatio(aValue: number, aPlayed: number, bValue: number, bPlayed: number) {
  return bValue * Math.max(1, aPlayed) - aValue * Math.max(1, bPlayed);
}

export function selectGroupQualifiers(
  participants: readonly GroupParticipant[],
  matches: readonly GroupMatch[],
  qualifiersPerGroup: number,
  regulation: Regulation,
): GroupQualifier[] {
  if (!Number.isInteger(qualifiersPerGroup) || qualifiersPerGroup < 1) {
    throw new Error("A quantidade de classificados por grupo deve ser maior que zero.");
  }

  const pending = matches.filter((match) => match.status === "scheduled");
  if (pending.length > 0) {
    throw new Error(`A fase de grupos ainda tem ${pending.length} partida(s) pendente(s).`);
  }

  const groups = [...new Set(participants.map((participant) => participant.group).filter(Boolean))] as string[];
  if (groups.length < 2) throw new Error("São necessários pelo menos dois grupos para gerar o mata-mata.");

  const standingsByGroup = groups.sort().map((group) => {
    const groupIds = participants
      .filter((participant) => participant.group === group)
      .map((participant) => participant.id);
    if (groupIds.length < qualifiersPerGroup) {
      throw new Error(`O grupo ${group} não possui ${qualifiersPerGroup} participantes.`);
    }
    const groupSet = new Set(groupIds);
    const records: CompetitionRecord[] = matches
      .filter((match) => match.group === group)
      .filter((match) => groupSet.has(match.homeId) && (match.status === "bye" || groupSet.has(match.awayId)))
      .map((match) =>
        match.status === "bye"
          ? { id: match.id, participantId: match.homeId, status: "bye" as const }
          : {
              id: match.id,
              homeId: match.homeId,
              awayId: match.awayId,
              homeScore: match.homeScore ?? 0,
              awayScore: match.awayScore ?? 0,
              status: "played" as const,
            },
      );

    return calculateStandings(groupIds, records, regulation).map((row) => ({ ...row, group }));
  });

  const fixed = standingsByGroup.flatMap((standings) => standings
    .slice(0, qualifiersPerGroup)
    .map((row) => ({ participantId: row.participantId, group: row.group, position: row.position })));

  let bracketSize = 2;
  while (bracketSize < fixed.length) bracketSize *= 2;
  const remainingSlots = bracketSize - fixed.length;
  if (remainingSlots === 0) return fixed;

  // Só considera a posição imediatamente seguinte. Se ela não completar a
  // chave, os melhores cabeças recebem BYE em vez de puxar clubes ainda piores.
  const bestNextPlaced = standingsByGroup
    .map((standings) => standings[qualifiersPerGroup])
    .filter((row): row is RankedGroupRow => Boolean(row))
    .sort((a, b) =>
      compareRatio(a.points, a.played, b.points, b.played)
      || compareRatio(a.wins, a.played, b.wins, b.played)
      || compareRatio(a.goalDifference, a.played, b.goalDifference, b.played)
      || compareRatio(a.goalsFor, a.played, b.goalsFor, b.played)
      || a.group.localeCompare(b.group),
    )
    .slice(0, remainingSlots)
    .map((row) => ({ participantId: row.participantId, group: row.group, position: row.position }));

  return [...fixed, ...bestNextPlaced];
}

export function createSeededKnockoutOpening(
  qualifiers: readonly GroupQualifier[],
  options: { twoLegged: boolean; seed: number },
) {
  // Posição primeiro mantém vencedores de grupo separados no sorteio inicial.
  const seeded = [...qualifiers]
    .sort((a, b) => a.position - b.position || a.group.localeCompare(b.group))
    .map((qualifier) => qualifier.participantId);
  return generateKnockoutOpeningRound(seeded, {
    twoLegged: options.twoLegged,
    shuffle: false,
    seed: options.seed,
  });
}
