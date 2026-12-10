import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";
import { computeDivisionStandings } from "./season-plan";
import { isPhaseComplete, type SlotClub } from "./slot-allocation";

export interface InternationalChampions {
  estadores: SlotClub | null;
  prata: SlotClub | null;
  bronze: SlotClub | null;
}

export interface PhaseChampion extends SlotClub {
  participant: UniverseSeason["participants"][number];
}

export function isPhaseChampion(value: unknown): value is PhaseChampion {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PhaseChampion>;
  const participant = candidate.participant;
  return typeof candidate.clubId === "string"
    && typeof candidate.federationCode === "string"
    && typeof candidate.divisionLevel === "number"
    && typeof candidate.position === "number"
    && typeof candidate.active === "boolean"
    && typeof candidate.performanceScore === "number"
    && typeof candidate.coefficient === "number"
    && Boolean(participant)
    && typeof participant?.teamExternalId === "string"
    && typeof participant.clubId === "string"
    && typeof participant.name === "string"
    && (participant.badgeUrl === null || typeof participant.badgeUrl === "string");
}

export interface PreEstadoresProgression {
  rankedClubIds: string[];
  estadores: string[];
  copaPrata: string[];
}

export interface RecopaBracket {
  participants: SlotClub[];
  semifinal: { copaPrata: string; copaBronze: string };
  final: { estadores: string; opponent: "semifinal-winner" };
}

function comparePerMatch(
  leftValue: number,
  leftPlayed: number,
  rightValue: number,
  rightPlayed: number,
): number {
  return rightValue * Math.max(1, leftPlayed) - leftValue * Math.max(1, rightPlayed);
}

export function preEstadoresProgression(
  phase: UniverseSeason,
  matches: readonly UniverseMatch[],
): PreEstadoresProgression | null {
  if (!["repescagem", "pre-estadores"].includes(phase.competitionKey)) {
    throw new Error("A distribuição automática só aceita uma fase da Pré-Estadores.");
  }
  if (!isPhaseComplete(matches)) return null;
  if (matches.some((match) =>
    match.status === "played"
    && (match.homeScore === null || match.awayScore === null
      || match.homeScore < 0 || match.awayScore < 0),
  )) {
    throw new Error("A Pré-Estadores possui partida finalizada sem placar válido.");
  }
  if (phase.format === "knockout") {
    throw new Error("A Pré-Estadores eliminatória não possui critérios de classificação configurados.");
  }
  if (phase.participants.length !== 32) {
    throw new Error(`A Pré-Estadores deve conter 32 clubes; encontrados ${phase.participants.length}.`);
  }

  const clubIds = phase.participants.map((participant) => participant.clubId);
  if (new Set(clubIds).size !== clubIds.length) {
    throw new Error("A Pré-Estadores contém clubes duplicados; a distribuição foi interrompida.");
  }
  const teamIds = new Set(phase.participants.map((participant) => participant.teamExternalId));
  if (teamIds.size !== phase.participants.length) {
    throw new Error("A Pré-Estadores contém identificadores de participante duplicados.");
  }
  if (matches.some((match) =>
    !teamIds.has(match.homeTeamId)
    || (match.status !== "bye" && (
      !teamIds.has(match.awayTeamId) || match.homeTeamId === match.awayTeamId
    )),
  )) {
    throw new Error("A Pré-Estadores possui partida vinculada a participante inválido.");
  }

  const standings = computeDivisionStandings(phase, matches);
  if (standings.length !== 32 || new Set(standings.map((row) => row.clubId)).size !== 32) {
    throw new Error("Não foi possível classificar os 32 clubes da Pré-Estadores com segurança.");
  }

  const ranked = standings.sort((left, right) =>
    comparePerMatch(left.points, left.played, right.points, right.played)
    || comparePerMatch(left.wins, left.played, right.wins, right.played)
    || comparePerMatch(left.goalDifference, left.played, right.goalDifference, right.played)
    || comparePerMatch(left.goalsFor, left.played, right.goalsFor, right.played)
    || left.clubId.localeCompare(right.clubId),
  );
  const rankedClubIds = ranked.map((row) => row.clubId);
  return {
    rankedClubIds,
    estadores: rankedClubIds.slice(0, 19),
    copaPrata: rankedClubIds.slice(19),
  };
}

function resolveTieWinner(matches: readonly UniverseMatch[]): string | null {
  if (matches.length === 0 || !isPhaseComplete(matches)) return null;
  if (matches.some((match) =>
    match.status === "played" && (match.homeScore === null || match.awayScore === null),
  )) return null;

  const first = matches[0];
  if (first.status === "bye") return first.homeTeamId;
  const homeId = first.homeTeamId;
  const awayId = first.awayTeamId;
  let homeGoals = 0;
  let awayGoals = 0;
  let lastLeg: UniverseMatch | null = null;

  for (const match of matches) {
    if (match.status !== "played") return null;
    if (match.homeTeamId === homeId && match.awayTeamId === awayId) {
      homeGoals += match.homeScore ?? 0;
      awayGoals += match.awayScore ?? 0;
    } else if (match.homeTeamId === awayId && match.awayTeamId === homeId) {
      homeGoals += match.awayScore ?? 0;
      awayGoals += match.homeScore ?? 0;
    } else {
      return null;
    }
    lastLeg = match;
  }

  if (homeGoals !== awayGoals) return homeGoals > awayGoals ? homeId : awayId;
  if (
    lastLeg?.homePenalties !== null
    && lastLeg?.homePenalties !== undefined
    && lastLeg.awayPenalties !== null
    && lastLeg.awayPenalties !== undefined
    && lastLeg.homePenalties !== lastLeg.awayPenalties
  ) {
    const homeWonPenalties = lastLeg.homePenalties > lastLeg.awayPenalties;
    return lastLeg.homeTeamId === homeId
      ? (homeWonPenalties ? homeId : awayId)
      : (homeWonPenalties ? awayId : homeId);
  }
  return null;
}

export function championForPhase(
  phase: UniverseSeason,
  matches: readonly UniverseMatch[],
): PhaseChampion | null {
  if (!isPhaseComplete(matches)) return null;
  let championClubId: string | null = null;
  let performanceScore = 0;

  if (phase.format === "knockout") {
    const finalRound = [...phase.rounds]
      .sort((left, right) => right.number - left.number)[0];
    if (!finalRound || !/final/i.test(finalRound.name) || /semi/i.test(finalRound.name)) return null;
    const finalMatches = matches.filter((match) => match.roundId === finalRound.id);
    const ties = new Map<string, UniverseMatch[]>();
    for (const match of finalMatches) {
      if (match.title?.toLowerCase().includes("3")) continue;
      const key = match.status === "bye"
        ? `bye:${match.id}`
        : [match.homeTeamId, match.awayTeamId].sort().join("::");
      ties.set(key, [...(ties.get(key) ?? []), match]);
    }
    if (ties.size !== 1) return null;
    const tieWinner = resolveTieWinner([...ties.values()][0]);
    if (!tieWinner) return null;
    championClubId = phase.participants.find(
      (participant) => participant.teamExternalId === tieWinner,
    )?.clubId ?? null;
  } else if (phase.format === "league") {
    const champion = computeDivisionStandings(phase, matches)[0];
    championClubId = champion?.clubId ?? null;
    performanceScore = champion?.points ?? 0;
  }

  const participant = phase.participants.find((item) => item.clubId === championClubId);
  if (!participant) return null;
  return {
    clubId: participant.clubId,
    federationCode: "",
    divisionLevel: 1,
    position: 1,
    active: true,
    performanceScore,
    coefficient: 0,
    participant,
  };
}

export function automaticRecopa(champions: InternationalChampions): RecopaBracket | null {
  const { estadores, prata, bronze } = champions;
  if (!estadores || !prata || !bronze) return null;
  const ids = [estadores.clubId, prata.clubId, bronze.clubId];
  if (new Set(ids).size !== 3) return null;
  return {
    participants: [estadores, prata, bronze],
    semifinal: { copaPrata: prata.clubId, copaBronze: bronze.clubId },
    final: { estadores: estadores.clubId, opponent: "semifinal-winner" },
  };
}

export function buildRecopaSeason(
  champions: {
    estadores: PhaseChampion | null;
    prata: PhaseChampion | null;
    bronze: PhaseChampion | null;
  },
  editionYear: number,
): UniverseSeason | null {
  if (!Number.isInteger(editionYear) || !automaticRecopa(champions)) return null;
  const { estadores, prata, bronze } = champions;
  if (!estadores || !prata || !bronze) return null;

  const semifinalRoundId = `recopa-auto-${editionYear}-semifinal`;
  const finalRoundId = `recopa-auto-${editionYear}-final`;
  return {
    id: `recopa-auto-${editionYear}`,
    competitionKey: "recopa",
    competitionName: "Recopa",
    scope: "international",
    federationCode: null,
    label: `Recopa ${editionYear}`,
    divisionName: null,
    format: "knockout",
    twoLegged: false,
    zones: { first: 0, first2: 0, last: 0, last2: 0 },
    participants: [estadores, prata, bronze].map(({ participant }) => ({
      ...participant,
      group: null,
    })),
    rounds: [
      { id: semifinalRoundId, name: "Semifinal", number: 1 },
      { id: finalRoundId, name: "Final", number: 2 },
    ],
    matches: [{
      id: `recopa-auto-${editionYear}-semifinal-match`,
      roundId: semifinalRoundId,
      roundName: "Semifinal",
      group: null,
      homeTeamId: prata.participant.teamExternalId,
      awayTeamId: bronze.participant.teamExternalId,
      homeClubId: prata.clubId,
      awayClubId: bronze.clubId,
      homeScore: null,
      awayScore: null,
      homePenalties: null,
      awayPenalties: null,
      status: "scheduled",
      title: "Copa de Prata × Copa de Bronze",
    }],
  };
}

export function addRecopaFinal(
  season: UniverseSeason,
  matches: readonly UniverseMatch[],
): UniverseSeason | null {
  if (season.competitionKey !== "recopa" || season.participants.length !== 3) return null;
  const semifinalRound = season.rounds.find((round) => /semi/i.test(round.name));
  const finalRound = season.rounds.find((round) =>
    /final/i.test(round.name) && !/semi/i.test(round.name),
  );
  if (!semifinalRound || !finalRound) return null;
  if (matches.some((match) => match.roundId === finalRound.id)) return null;

  const semifinalMatches = matches.filter((match) => match.roundId === semifinalRound.id);
  if (!isPhaseComplete(semifinalMatches)) return null;
  const semifinalTeams = new Set(semifinalMatches.flatMap((match) =>
    match.status === "bye" ? [match.homeTeamId] : [match.homeTeamId, match.awayTeamId],
  ));
  if (semifinalTeams.size !== 2) return null;
  const winnerId = resolveTieWinner(semifinalMatches);
  if (!winnerId) return null;
  const estadores = season.participants.find(
    (participant) => !semifinalTeams.has(participant.teamExternalId),
  );
  const winner = season.participants.find(
    (participant) => participant.teamExternalId === winnerId,
  );
  if (!estadores || !winner || winner.clubId === estadores.clubId) return null;

  const finalMatch: UniverseMatch = {
    id: `${season.id}-final-match`,
    roundId: finalRound.id,
    roundName: finalRound.name,
    group: null,
    homeTeamId: estadores.teamExternalId,
    awayTeamId: winner.teamExternalId,
    homeClubId: estadores.clubId,
    awayClubId: winner.clubId,
    homeScore: null,
    awayScore: null,
    homePenalties: null,
    awayPenalties: null,
    status: "scheduled",
    title: "Final",
  };
  return { ...season, matches: [...matches, finalMatch] };
}
