import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";
import { generateRoundRobinSchedule } from "./scheduler";
import type { FederationStandingClub } from "./qualification";

export const RECOPA_LEAGUE_TEAMS = 26;
export const RECOPA_LEAGUE_ROUNDS = 6;
export const RECOPA_KNOCKOUT_TEAMS = 16;

export function selectRecopaChampions(
  standings: readonly FederationStandingClub[],
  year: number,
  completedFederations: ReadonlySet<string>,
): FederationStandingClub[] {
  const champions = new Map<string, FederationStandingClub>();
  for (const standing of standings) {
    if (standing.year !== year || !completedFederations.has(standing.federationCode)) continue;
    if (!champions.has(standing.federationCode)) champions.set(standing.federationCode, standing);
  }
  return [...champions.values()];
}

export function createRecopaLeaguePhase(options: {
  year: number;
  participants: UniverseSeason["participants"];
  id?: string;
  label?: string;
}): UniverseSeason {
  if (options.participants.length !== RECOPA_LEAGUE_TEAMS) {
    throw new Error(`A Recopa exige ${RECOPA_LEAGUE_TEAMS} campeões; recebidos ${options.participants.length}.`);
  }
  const id = options.id ?? `auto-recopa-Edição-Principal-${options.year}`;
  const schedule = generateRoundRobinSchedule(
    options.participants.map((participant) => participant.teamExternalId),
    { legs: "single", shuffle: true, seed: options.year },
  ).filter((match) => match.roundNumber <= RECOPA_LEAGUE_ROUNDS);
  const participantById = new Map(
    options.participants.map((participant) => [participant.teamExternalId, participant]),
  );
  const rounds = Array.from({ length: RECOPA_LEAGUE_ROUNDS }, (_, index) => ({
    id: `${id}-r-${index + 1}`,
    name: `${index + 1}ª Rodada`,
    number: index + 1,
  }));
  const matches: UniverseMatch[] = schedule.map((fixture, index) => {
    const home = participantById.get(fixture.homeId)!;
    const away = participantById.get(fixture.awayId!)!;
    return {
      id: `${id}-m-${index + 1}`,
      roundId: `${id}-r-${fixture.roundNumber}`,
      roundName: fixture.roundName,
      group: null,
      homeTeamId: home.teamExternalId,
      awayTeamId: away.teamExternalId,
      homeClubId: home.clubId,
      awayClubId: away.clubId,
      homeScore: null,
      awayScore: null,
      homePenalties: null,
      awayPenalties: null,
      status: "scheduled",
      title: `${fixture.roundNumber}ª Rodada`,
    };
  });
  return {
    id,
    competitionKey: "recopa",
    competitionName: "Recopa",
    scope: "international",
    federationCode: null,
    label: options.label ?? `Recopa ${options.year} — Fase de Liga`,
    divisionName: "Edição Principal",
    format: "league",
    twoLegged: false,
    zones: { first: RECOPA_KNOCKOUT_TEAMS, first2: 0, last: 0, last2: 0 },
    participants: options.participants.map((participant) => ({ ...participant, group: null })),
    rounds,
    matches,
  };
}
