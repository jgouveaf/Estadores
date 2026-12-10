import { generateKnockoutOpeningRound } from "./scheduler";
import { calculateStandings } from "./standings";
import type { CompetitionRecord, Regulation } from "./types";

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

  return fixed;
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
