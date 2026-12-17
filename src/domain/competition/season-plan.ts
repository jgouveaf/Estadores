import type { UniverseClub, UniverseMatch, UniverseSeason } from "../../lib/universe-data";
import { createSeededKnockoutOpening, selectGroupQualifiers } from "./group-to-knockout";
import { createSeededRng, drawIntoGroups, generateRoundRobinSchedule } from "./scheduler";
import { calculateStandings } from "./standings";
import type { Regulation, StandingRow } from "./types";
import { simulateBatchMatches, type ClubStrengthProfile } from "../simulation/engine";
import { applyClubStrengthFloors } from "./strength-corrections";

export interface SlotRule {
  id: string;
  fromPos: number;
  toPos: number;
  destination: string;
  color: string;
}

export type Participant = UniverseSeason["participants"][number];

export interface RankedParticipant extends StandingRow {
  name: string;
  clubId: string;
  badgeUrl: string | null;
  group: string | null;
}

export interface DivisionSnapshot {
  category: string;
  level: number;
  season: UniverseSeason;
  standings: RankedParticipant[];
  rules: SlotRule[];
  format: UniverseSeason["format"];
  legs: "single" | "double";
  groupCount: number | null;
  knockout: {
    twoLegged: boolean;
    qualifiersPerGroup: number;
    leagueQualifiers: number;
  } | null;
}

export interface PlannedDivision {
  category: string;
  participants: Participant[];
  promotedNames: string[];
  relegatedNames: string[];
  format: UniverseSeason["format"];
  legs: "single" | "double";
  groupCount: number | null;
  zones: UniverseSeason["zones"];
  createKnockout: boolean;
  knockout: DivisionSnapshot["knockout"];
  promotionCount: number;
  relegationCount: number;
  warnings: string[];
}

export interface PlannedEdition {
  year: string;
  divisions: PlannedDivision[];
  warnings: string[];
}

export interface EditionContext {
  competitionKey: string;
  competitionName: string;
  scope: UniverseSeason["scope"];
  federationCode: string | null;
}

const LEAGUE_REGULATION: Regulation = {
  format: "league",
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: ["points", "wins", "goal_difference", "goals_for"],
  legs: "double",
  homeAdvantage: 0.12,
  penalties: false,
  extraTime: false,
  thirdPlace: false,
  awayGoals: false,
  zones: { qualificationDirect: 0, qualificationPlayoff: 0, promotion: 0, relegation: 0 },
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * The Copa Fácil export sometimes carries a `last2` larger than a sane relegation
 * zone (for example 20 of 27 clubs). Keeping those values would relegate almost the
 * whole division, so we discard only the clearly impossible counts.
 */
export function sanitizeZones(
  zones: UniverseSeason["zones"],
  totalParticipants: number,
): UniverseSeason["zones"] {
  const first = clamp(Math.trunc(zones.first) || 0, 0, Math.max(0, totalParticipants - 1));
  const first2 = clamp(
    Math.trunc(zones.first2) || 0,
    0,
    Math.max(0, totalParticipants - first - 1),
  );
  const rawLast2 = Math.trunc(zones.last2) || 0;
  const maxRelegation = Math.max(6, Math.floor(totalParticipants / 3));
  const last2 =
    rawLast2 > 0 && rawLast2 < totalParticipants && rawLast2 <= maxRelegation
      ? rawLast2
      : 0;
  return { first, first2, last: 0, last2 };
}

export function isPromotionRule(rule: Pick<SlotRule, "destination">): boolean {
  return rule.destination.toLowerCase().includes("acesso");
}

export function isRelegationRule(rule: Pick<SlotRule, "destination">): boolean {
  return rule.destination.toLowerCase().includes("rebaixamento");
}

export function isInternationalRule(rule: Pick<SlotRule, "destination">): boolean {
  const text = rule.destination.toLowerCase();
  return text.includes("estadores") || text.includes("federação");
}

export function buildSlotRules(
  season: UniverseSeason,
  options: { isTopDivision: boolean },
): SlotRule[] {
  const total = season.participants.length;
  if (total < 2) return [];
  const zones = sanitizeZones(season.zones, total);
  const rules: SlotRule[] = [];

  if (zones.first > 0) {
    rules.push({
      id: "rule-direct",
      fromPos: 1,
      toPos: zones.first,
      destination: options.isTopDivision ? "Estadores (Direto)" : "Acesso",
      color: "var(--zone-direct)",
    });
  }
  if (zones.first2 > 0) {
    rules.push({
      id: "rule-playoff",
      fromPos: zones.first + 1,
      toPos: zones.first + zones.first2,
      destination: options.isTopDivision ? "Pré-Estadores" : "Acesso",
      color: "var(--zone-playoff)",
    });
  }
  if (zones.last2 > 0) {
    rules.push({
      id: "rule-rel",
      fromPos: total - zones.last2 + 1,
      toPos: total,
      destination: "Rebaixamento",
      color: "var(--zone-relegation)",
    });
  }

  return rules;
}

/**
 * Infers the number of legs from the real previous edition instead of guessing from
 * a round count that can be shared by several groups.
 */
export function inferLegs(season: UniverseSeason): "single" | "double" {
  const n = season.participants.length;
  if (n < 2) return season.twoLegged ? "double" : "single";

  if (season.format === "league") {
    const single = (n * (n - 1)) / 2;
    const double = n * (n - 1);
    if (season.matches.length >= double * 0.85) return "double";
    if (season.matches.length <= single * 1.15) return "single";
    return season.twoLegged ? "double" : "single";
  }

  if (season.format === "groups") {
    const sizes = new Map<string, number>();
    for (const participant of season.participants) {
      const group = participant.group ?? "__single__";
      sizes.set(group, (sizes.get(group) ?? 0) + 1);
    }
    const single = [...sizes.values()].reduce(
      (total, size) => total + (size * (size - 1)) / 2,
      0,
    );
    const double = single * 2;
    if (season.matches.length >= double * 0.85) return "double";
    if (season.matches.length <= single * 1.15) return "single";
    return season.twoLegged ? "double" : "single";
  }

  return season.twoLegged ? "double" : "single";
}

export function inferGroupCount(season: UniverseSeason): number | null {
  const groups = new Set(
    season.participants.map((participant) => participant.group).filter(Boolean),
  );
  return groups.size > 1 ? groups.size : null;
}

function knockoutRoundName(remainingTeams: number): string {
  if (remainingTeams <= 2) return "Final";
  if (remainingTeams <= 4) return "Semifinal";
  if (remainingTeams <= 8) return "Quartas de Final";
  if (remainingTeams <= 16) return "Oitavas de Final";
  return `Fase de ${remainingTeams}`;
}

function inferKnockoutConfig(
  season: UniverseSeason,
  allSeasons: readonly UniverseSeason[],
): DivisionSnapshot["knockout"] {
  if (season.format === "knockout") return null;

  const year = season.label.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/)?.[1];
  const knockout = allSeasons.find(
    (candidate) =>
      candidate.format === "knockout"
      && candidate.competitionKey === season.competitionKey
      && (!year || candidate.label.includes(year)),
  );
  if (!knockout) return null;

  const firstRoundMatches = knockout.rounds.length > 0
    ? knockout.matches.filter((match) => match.roundId === knockout.rounds[0]?.id)
    : [];
  const twoLegged = Boolean(knockout.twoLegged);
  const ties = firstRoundMatches.length > 0
    ? firstRoundMatches.length / (twoLegged ? 2 : 1)
    : 0;
  const qualified = ties > 0 ? Math.round(ties * 2) : Math.min(8, season.participants.length);
  const groups = inferGroupCount(season);

  return {
    twoLegged,
    qualifiersPerGroup: groups ? Math.max(1, Math.ceil(qualified / groups)) : 0,
    leagueQualifiers: Math.max(2, Math.min(qualified || 8, season.participants.length)),
  };
}

export function buildDivisionSnapshot(
  season: UniverseSeason,
  level: number,
  matches: readonly UniverseMatch[],
  allSeasons: readonly UniverseSeason[],
  rules?: SlotRule[],
): DivisionSnapshot {
  return {
    category: categoryForSeason(season),
    level,
    season,
    standings: computeDivisionStandings(season, matches),
    rules: rules ?? buildSlotRules(season, { isTopDivision: level === 0 }),
    format: season.format,
    legs: inferLegs(season),
    groupCount: inferGroupCount(season),
    knockout: level === 0 ? inferKnockoutConfig(season, allSeasons) : null,
  };
}

export function countRules(
  rules: readonly SlotRule[],
  predicate: (rule: SlotRule) => boolean,
): number {
  return rules
    .filter(predicate)
    .reduce((total, rule) => total + Math.max(0, rule.toPos - rule.fromPos + 1), 0);
}

export function categoryForSeason(season: UniverseSeason): string {
  const label = season.label.trim();
  const serie = label.match(/^(Série\s+[A-Z0-9]+)\b/i);
  if (serie) return serie[1].replace(/\s+/g, " ").trim();
  return "Edição Principal";
}

export function computeDivisionStandings(
  season: UniverseSeason,
  matches: readonly UniverseMatch[],
): RankedParticipant[] {
  const participantMap = new Map(
    season.participants.map((participant) => [participant.teamExternalId, participant]),
  );
  const participants = [...participantMap.values()];

  if (season.format !== "groups") {
    const ids = participants.map((participant) => participant.teamExternalId);
    const idSet = new Set(ids);
    const records = matches
      .filter((match) => match.status === "played" || match.status === "bye")
      .filter((match) => idSet.has(match.homeTeamId))
      .filter((match) => match.status === "bye" || idSet.has(match.awayTeamId))
      .map((match) =>
        match.status === "bye"
          ? { id: match.id, participantId: match.homeTeamId, status: "bye" as const }
          : {
              id: match.id,
              homeId: match.homeTeamId,
              awayId: match.awayTeamId,
              homeScore: match.homeScore ?? 0,
              awayScore: match.awayScore ?? 0,
              status: "played" as const,
            },
      );
    return calculateStandings(ids, records, LEAGUE_REGULATION).map((row) => {
      const info = participantMap.get(row.participantId);
      return {
        ...row,
        name: info?.name ?? row.participantId,
        clubId: info?.clubId ?? row.participantId,
        badgeUrl: info?.badgeUrl ?? null,
        group: info?.group ?? null,
      };
    });
  }

  const groups = [...new Set(participants.map((participant) => participant.group).filter(Boolean))]
    .sort() as string[];
  const rowsByGroup = groups.map((group) => {
    const groupParticipants = participants.filter((participant) => participant.group === group);
    const ids = groupParticipants.map((participant) => participant.teamExternalId);
    const idSet = new Set(ids);
    const records = matches
      .filter((match) => match.group === group)
      .filter((match) => match.status === "played" || match.status === "bye")
      .filter((match) => idSet.has(match.homeTeamId))
      .filter((match) => match.status === "bye" || idSet.has(match.awayTeamId))
      .map((match) =>
        match.status === "bye"
          ? { id: match.id, participantId: match.homeTeamId, status: "bye" as const }
          : {
              id: match.id,
              homeId: match.homeTeamId,
              awayId: match.awayTeamId,
              homeScore: match.homeScore ?? 0,
              awayScore: match.awayScore ?? 0,
              status: "played" as const,
            },
      );
    return calculateStandings(ids, records, LEAGUE_REGULATION).map((row) => {
      const info = participantMap.get(row.participantId);
      return {
        ...row,
        name: info?.name ?? row.participantId,
        clubId: info?.clubId ?? row.participantId,
        badgeUrl: info?.badgeUrl ?? null,
        group,
      };
    });
  });

  const comparePerGameDesc = (
    leftValue: number,
    rightValue: number,
    leftPlayed: number,
    rightPlayed: number,
  ) => rightValue * Math.max(1, leftPlayed) - leftValue * Math.max(1, rightPlayed);

  const flattened = rowsByGroup.flat().sort((left, right) =>
    comparePerGameDesc(left.points, right.points, left.played, right.played)
    || comparePerGameDesc(left.wins, right.wins, left.played, right.played)
    || comparePerGameDesc(left.goalDifference, right.goalDifference, left.played, right.played)
    || comparePerGameDesc(left.goalsFor, right.goalsFor, left.played, right.played)
    || left.name.localeCompare(right.name),
  );

  return flattened.map((row, index) => ({ ...row, position: index + 1 }));
}

export function movementForDivision(division: DivisionSnapshot): {
  promoted: Participant[];
  relegated: Participant[];
} {
  const participantByClubId = new Map(
    division.season.participants.map((participant) => [participant.clubId, participant]),
  );
  const promoted: Participant[] = [];
  const relegated: Participant[] = [];

  for (const row of division.standings) {
    const participant = participantByClubId.get(row.clubId);
    if (!participant) continue;
    const matched = division.rules.filter(
      (rule) => row.position >= rule.fromPos && row.position <= rule.toPos,
    );
    if (matched.some(isPromotionRule)) promoted.push(participant);
    if (matched.some(isRelegationRule)) relegated.push(participant);
  }

  return { promoted, relegated };
}

function dedupeParticipants(participants: readonly Participant[]): Participant[] {
  const seen = new Set<string>();
  const result: Participant[] = [];
  for (const participant of participants) {
    if (seen.has(participant.clubId)) continue;
    seen.add(participant.clubId);
    result.push({ ...participant, group: null });
  }
  return result;
}

function participantFromClub(club: UniverseClub): Participant {
  return {
    teamExternalId: club.id,
    clubId: club.id,
    name: club.canonicalName,
    group: null,
    badgeUrl: club.badgeUrl,
  };
}

export function planNextEdition(
  context: EditionContext,
  divisions: readonly DivisionSnapshot[],
  targetYear: string,
  pool: readonly UniverseClub[],
): PlannedEdition {
  const ordered = [...divisions].sort((left, right) => left.level - right.level);
  const warnings: string[] = [];
  const movements = ordered.map(movementForDivision);
  const planned: PlannedDivision[] = [];

  // A promotion/relegation is only valid for the season immediately after the
  // one that produced it. When a division is a year behind (for example Série C
  // stopped at 2026 while Série A/B already have 2027), its movement was already
  // consumed by the intermediate season and must not be applied again — otherwise
  // the same club would appear in two divisions at once.
  const targetYearNumber = Number.parseInt(targetYear, 10);
  const movementYear = ordered.map((division) => {
    const match = division.season.label.match(/(\d{4})/);
    return match ? Number.parseInt(match[1], 10) : null;
  });
  const reachesTarget = (index: number) =>
    Number.isFinite(targetYearNumber)
    && movementYear[index] !== null
    && movementYear[index] === targetYearNumber - 1;

  // Every club that already belongs to the pyramid must be protected from being
  // used as a filler, otherwise a lower division could duplicate a club that is
  // still being processed by a division above.
  const pyramidClubIds = new Set(
    ordered.flatMap((division) =>
      division.season.participants.map((participant) => participant.clubId),
    ),
  );

  ordered.forEach((division, index) => {
    const stay = division.season.participants.filter(
      (participant) =>
        !movements[index].promoted.some((moved) => moved.clubId === participant.clubId)
        && !movements[index].relegated.some((moved) => moved.clubId === participant.clubId),
    );
    const fromAbove = index > 0 && reachesTarget(index - 1) ? movements[index - 1].relegated : [];
    const fromBelow = index < ordered.length - 1 && reachesTarget(index + 1)
      ? movements[index + 1].promoted
      : [];
    let participants = dedupeParticipants([...stay, ...fromAbove, ...fromBelow]);

    const targetSize = division.season.participants.length;
    if (participants.length > targetSize) {
      // Movement clubs have priority; the surplus is trimmed from the clubs that
      // simply stayed, keeping the division size stable across seasons.
      const movementIds = new Set(
        [...fromAbove, ...fromBelow].map((participant) => participant.clubId),
      );
      const trimmedStayers = stay
        .filter((participant) => !movementIds.has(participant.clubId))
        .slice(0, Math.max(0, targetSize - [...fromAbove, ...fromBelow].length));
      participants = dedupeParticipants([...trimmedStayers, ...fromAbove, ...fromBelow]);
    }
    if (participants.length < targetSize) {
      const filler = pool
        .filter((club) => !pyramidClubIds.has(club.id))
        .filter((club) => !participants.some((participant) => participant.clubId === club.id))
        .slice(0, targetSize - participants.length)
        .map(participantFromClub);
      if (filler.length > 0) {
        participants = [...participants, ...filler];
        warnings.push(
          `${division.category}: ${filler.length} clube(s) completaram a divisão por falta de acesso/rebaixamento suficiente.`,
        );
      }
    }

    planned.push({
      category: division.category,
      participants,
      promotedNames: fromBelow.map((participant) => participant.name),
      relegatedNames: fromAbove.map((participant) => participant.name),
      format: division.format,
      legs: division.legs,
      groupCount: division.groupCount,
      zones: division.season.zones,
      createKnockout: Boolean(division.knockout),
      knockout: division.knockout,
      promotionCount: countRules(division.rules, isPromotionRule),
      relegationCount: countRules(division.rules, isRelegationRule),
      warnings: [],
    });
  });

  return { year: targetYear, divisions: planned, warnings };
}

/**
 * Builds the strength profiles used to simulate a historical edition.
 *
 * The base strength already reflects how each club performed in the known
 * seasons, so it must not be flattened into a fixed band. Flattening was
 * making a small club dominate a giant whenever it happened to be the
 * "promoted" team (for example, a lower-division side beating Palmeiras).
 * Promoted/relegated clubs only receive a small nudge; the iterative target
 * search in `simulateWithTargets` is responsible for the final positioning.
 */
function strengthsForParticipants(
  participants: readonly Participant[],
  targetPromoted: ReadonlySet<string>,
  targetRelegated: ReadonlySet<string>,
  baseStrengths: ReadonlyMap<string, number>,
): Map<string, ClubStrengthProfile> {
  const profiles = new Map<string, ClubStrengthProfile>();

  for (const participant of participants) {
    const base = clamp(baseStrengths.get(participant.clubId) ?? 55, 1, 100);
    let strength = base;
    if (targetPromoted.has(participant.clubId)) {
      // A club that goes up was one of the best of the division it is leaving,
      // so a modest boost is enough without turning it into a super team.
      strength = clamp(base + 4, 1, 100);
    } else if (targetRelegated.has(participant.clubId)) {
      strength = clamp(base - 4, 1, 100);
    }
    profiles.set(participant.teamExternalId, {
      id: participant.teamExternalId,
      attackStrength: strength,
      defenseStrength: strength,
      overallStrength: strength,
    });
  }

  return profiles;
}

function groupPotFor(participants: readonly Participant[], groupCount: number): Map<string, number> {
  const ordered = [...participants].sort((left, right) => left.name.localeCompare(right.name));
  const pots = new Map<string, number>();
  ordered.forEach((participant, index) => {
    pots.set(participant.teamExternalId, Math.floor(index / Math.max(1, groupCount)) + 1);
  });
  return pots;
}

interface MaterializeOptions {
  context: EditionContext;
  year: string;
  division: PlannedDivision;
  strengths: ReadonlyMap<string, number>;
  seed: number;
  simulate: boolean;
  targetPromoted?: ReadonlySet<string>;
  targetRelegated?: ReadonlySet<string>;
}

function createMatch(
  id: string,
  roundId: string,
  roundName: string,
  group: string | null,
  home: Participant,
  away: Participant | null,
  status: "scheduled" | "played" | "bye",
  title: string | null,
): UniverseMatch {
  return {
    id,
    roundId,
    roundName,
    group,
    homeTeamId: home.teamExternalId,
    awayTeamId: away?.teamExternalId ?? home.teamExternalId,
    homeClubId: home.clubId,
    awayClubId: away?.clubId ?? home.clubId,
    homeScore: null,
    awayScore: null,
    homePenalties: null,
    awayPenalties: null,
    status,
    title,
  };
}

function buildProfiles(
  participants: readonly Participant[],
  strengths: ReadonlyMap<string, number>,
  overrides?: {
    promoted?: ReadonlySet<string>;
    relegated?: ReadonlySet<string>;
  },
): Map<string, ClubStrengthProfile> {
  return strengthsForParticipants(
    participants,
    overrides?.promoted ?? new Set(),
    overrides?.relegated ?? new Set(),
    strengths,
  );
}

function simulateFixtures(
  matches: UniverseMatch[],
  profiles: ReadonlyMap<string, ClubStrengthProfile>,
  seed: number,
  allowPenalties: boolean,
  options: { randomness?: number; upsetFactor?: number } = {},
): UniverseMatch[] {
  const fixtures = matches
    .filter((match) => match.status !== "bye")
    .map((match) => ({ id: match.id, homeId: match.homeTeamId, awayId: match.awayTeamId }));
  if (fixtures.length === 0) return matches;

  const results = simulateBatchMatches(fixtures, profiles, {
    homeAdvantage: 0.12,
    randomness: options.randomness ?? 0.12,
    upsetFactor: options.upsetFactor ?? 0.02,
    seed,
    allowPenalties,
  });
  const byId = new Map(results.map((result) => [result.matchId, result]));

  return matches.map((match) => {
    const result = byId.get(match.id);
    if (!result) return match;
    return {
      ...match,
      homeScore: result.homeScore,
      awayScore: result.awayScore,
      homePenalties: result.homePenalties,
      awayPenalties: result.awayPenalties,
      status: "played" as const,
    };
  });
}

function targetScore(
  standings: readonly RankedParticipant[],
  promoted: ReadonlySet<string>,
  relegated: ReadonlySet<string>,
  promotionCount: number,
  relegationCount: number,
): { score: number; satisfied: boolean } {
  if (promoted.size === 0 && relegated.size === 0) {
    return { score: 1, satisfied: true };
  }
  const positionByClubId = new Map(standings.map((row) => [row.clubId, row.position]));
  let score = 0;
  let total = 0;
  for (const clubId of promoted) {
    total += 1;
    const position = positionByClubId.get(clubId);
    if (position !== undefined && position <= promotionCount) score += 1;
  }
  for (const clubId of relegated) {
    total += 1;
    const position = positionByClubId.get(clubId);
    if (position !== undefined && position > standings.length - relegationCount) score += 1;
  }
  return { score: total > 0 ? score / total : 1, satisfied: score === total };
}

function simulateWithTargets(
  season: UniverseSeason,
  matches: UniverseMatch[],
  participants: readonly Participant[],
  strengths: ReadonlyMap<string, number>,
  promoted: ReadonlySet<string>,
  relegated: ReadonlySet<string>,
  promotionCount: number,
  relegationCount: number,
  seed: number,
): UniverseMatch[] {
  if (promoted.size === 0 && relegated.size === 0) {
    const profiles = buildProfiles(participants, strengths);
    return simulateFixtures(matches, profiles, seed, false, {
      randomness: 0.06,
      upsetFactor: 0.01,
    });
  }

  let best = matches;
  let bestScore = -1;

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const profiles = buildProfiles(participants, strengths, { promoted, relegated });
    const pressure = attempt * 2;
    if (pressure > 0) {
      for (const participant of participants) {
        const profile = profiles.get(participant.teamExternalId);
        if (!profile) continue;
        if (promoted.has(participant.clubId)) {
          profile.attackStrength = Math.min(100, profile.attackStrength + pressure);
          profile.defenseStrength = Math.min(100, profile.defenseStrength + pressure);
          profile.overallStrength = (profile.attackStrength + profile.defenseStrength) / 2;
        } else if (relegated.has(participant.clubId)) {
          profile.attackStrength = Math.max(1, profile.attackStrength - pressure);
          profile.defenseStrength = Math.max(1, profile.defenseStrength - pressure);
          profile.overallStrength = (profile.attackStrength + profile.defenseStrength) / 2;
        }
      }
    }

    const simulated = simulateFixtures(matches, profiles, seed + attempt * 104729, false, {
      randomness: Math.max(0.01, 0.06 - attempt * 0.002),
      upsetFactor: Math.max(0, 0.01 - attempt * 0.0005),
    });
    const standings = computeDivisionStandings({ ...season, matches: simulated }, simulated);
    const result = targetScore(standings, promoted, relegated, promotionCount, relegationCount);
    if (result.score > bestScore) {
      best = simulated;
      bestScore = result.score;
    }
    if (result.satisfied) return simulated;
  }

  return best;
}

function roundRobinMatches(
  participants: readonly Participant[],
  legs: "single" | "double",
  seed: number,
  group: string | null,
  idPrefix: string,
): { rounds: UniverseSeason["rounds"]; matches: UniverseMatch[] } {
  const ids = participants.map((participant) => participant.teamExternalId);
  const schedule = generateRoundRobinSchedule(ids, { legs, shuffle: true, seed });
  const roundNumbers = [...new Set(schedule.map((match) => match.roundNumber))].sort(
    (left, right) => left - right,
  );
  const rounds = roundNumbers.map((number) => ({
    id: `${idPrefix}-r-${number}`,
    name: `${number}ª Rodada`,
    number,
  }));
  const participantMap = new Map(
    participants.map((participant) => [participant.teamExternalId, participant]),
  );
  const matches = schedule.map((match, index) => {
    const home = participantMap.get(match.homeId);
    if (!home) throw new Error(`Participante ${match.homeId} não encontrado na tabela.`);
    const away = match.awayId ? participantMap.get(match.awayId) ?? null : null;
    return createMatch(
      `${idPrefix}-m-${index + 1}`,
      `${idPrefix}-r-${match.roundNumber}`,
      match.roundName,
      group,
      home,
      away,
      match.status,
      null,
    );
  });
  return { rounds, matches };
}

function buildGroupStage(
  participants: readonly Participant[],
  groupCount: number,
  legs: "single" | "double",
  seed: number,
  idPrefix: string,
): {
  participants: Participant[];
  rounds: UniverseSeason["rounds"];
  matches: UniverseMatch[];
} {
  const pots = groupPotFor(participants, groupCount);
  const drawn = drawIntoGroups(
    participants.map((participant) => ({
      id: participant.teamExternalId,
      pot: pots.get(participant.teamExternalId) ?? 1,
    })),
    { groupCount, forbidSameFederation: false, seed },
  );

  const participantById = new Map(
    participants.map((participant) => [participant.teamExternalId, participant]),
  );
  const withGroups: Participant[] = [];
  const allMatches: UniverseMatch[] = [];
  const roundMap = new Map<number, { id: string; name: string; number: number }>();

  for (const group of drawn) {
    const code = group.name.replace(/^Grupo\s+/i, "");
    const members = group.participants
      .map((entry) => participantById.get(entry.id))
      .filter((entry): entry is Participant => Boolean(entry))
      .map((entry) => ({ ...entry, group: code }));
    withGroups.push(...members);

    if (members.length < 2) continue;
    const stage = roundRobinMatches(
      members,
      legs,
      seed + code.charCodeAt(0),
      code,
      `${idPrefix}-g-${code}`,
    );
    for (const round of stage.rounds) {
      if (!roundMap.has(round.number)) roundMap.set(round.number, round);
    }
    allMatches.push(...stage.matches);
  }

  const rounds = [...roundMap.values()].sort((left, right) => left.number - right.number);
  return { participants: withGroups, rounds, matches: allMatches };
}

interface BracketResult {
  rounds: UniverseSeason["rounds"];
  matches: UniverseMatch[];
}

function simulateKnockoutBracket(
  qualifiers: readonly string[],
  participants: readonly Participant[],
  options: {
    twoLegged: boolean;
    seed: number;
    idPrefix: string;
    profiles: ReadonlyMap<string, ClubStrengthProfile>;
  },
): BracketResult {
  const participantMap = new Map(
    participants.map((participant) => [participant.teamExternalId, participant]),
  );
  const rounds: UniverseSeason["rounds"] = [];
  const allMatches: UniverseMatch[] = [];
  let current = [...qualifiers];
  let roundNumber = 1;
  let matchIndex = 1;

  while (current.length > 1) {
    const roundName = knockoutRoundName(current.length);
    const roundId = `${options.idPrefix}-r-${roundNumber}`;
    rounds.push({ id: roundId, name: roundName, number: roundNumber });

    const next: string[] = [];
    const ties: Array<[string, string]> = [];
    for (let index = 0; index + 1 < current.length; index += 2) {
      ties.push([current[index], current[index + 1]]);
    }
    const byeTeam = current.length % 2 === 1 ? current[current.length - 1] : null;

    for (const [homeId, awayId] of ties) {
      const home = participantMap.get(homeId);
      const away = participantMap.get(awayId);
      if (!home || !away) continue;

      const legOne = createMatch(
        `${options.idPrefix}-m-${matchIndex++}`,
        roundId,
        roundName,
        null,
        home,
        away,
        "scheduled",
        options.twoLegged ? "Jogo 1" : null,
      );
      const fixtures = [legOne];
      if (options.twoLegged) {
        fixtures.push(
          createMatch(
            `${options.idPrefix}-m-${matchIndex++}`,
            roundId,
            roundName,
            null,
            away,
            home,
            "scheduled",
            "Jogo 2",
          ),
        );
      }

      const played = simulateFixtures(fixtures, options.profiles, options.seed + roundNumber * 31, true);
      allMatches.push(...played);

      const legTwo = played[1] ?? null;
      const scoreOne = played[0];
      const scoreTwo = legTwo;
      const totalHome = (scoreOne.homeScore ?? 0) + (scoreTwo?.awayScore ?? 0);
      const totalAway = (scoreOne.awayScore ?? 0) + (scoreTwo?.homeScore ?? 0);

      let winnerId = homeId;
      if (totalAway > totalHome) {
        winnerId = awayId;
      } else if (totalHome === totalAway) {
        const last = scoreTwo ?? scoreOne;
        if (
          last.homePenalties !== null
          && last.awayPenalties !== null
          && last.homePenalties !== last.awayPenalties
        ) {
          winnerId = last.homePenalties > last.awayPenalties ? last.homeTeamId : last.awayTeamId;
        } else {
          const random = createSeededRng(options.seed + roundNumber * 7919 + matchIndex)();
          winnerId = random < 0.5 ? homeId : awayId;
        }
      }
      next.push(winnerId);
    }

    if (byeTeam) {
      const byeParticipant = participantMap.get(byeTeam);
      if (byeParticipant) {
        allMatches.push(
          createMatch(
            `${options.idPrefix}-m-${matchIndex++}`,
            roundId,
            roundName,
            null,
            byeParticipant,
            null,
            "bye",
            "BYE",
          ),
        );
        next.push(byeTeam);
      }
    }

    current = next;
    roundNumber += 1;
  }

  return { rounds, matches: allMatches };
}

function materializeDivision(options: MaterializeOptions): UniverseSeason[] {
  const { context, division, year, strengths, seed, simulate } = options;
  const baseId = `auto-${context.competitionKey}-${division.category.replace(/\s+/g, "-")}-${year}`;
  const label = division.category === "Edição Principal"
    ? `${context.competitionName} ${year} — ${division.format === "groups" ? "GRUPOS" : division.format === "knockout" ? "Mata-Mata" : "Temporada"}`
    : `${division.category} - ${year}`;
  const promoted = options.targetPromoted ?? new Set<string>();
  const relegated = options.targetRelegated ?? new Set<string>();

  if (division.format === "groups") {
    const groupCount = Math.max(1, division.groupCount ?? 1);
    const groups = buildGroupStage(division.participants, groupCount, division.legs, seed, baseId);
    const season: UniverseSeason = {
      id: baseId,
      competitionKey: context.competitionKey,
      competitionName: context.competitionName,
      scope: context.scope,
      federationCode: context.federationCode,
      label,
      divisionName: division.category,
      format: "groups",
      twoLegged: division.legs === "double",
      zones: division.zones,
      participants: groups.participants,
      rounds: groups.rounds,
      matches: groups.matches,
    };

    if (!simulate) return [season];
    season.matches = simulateWithTargets(
      season,
      season.matches,
      season.participants,
      strengths,
      promoted,
      relegated,
      division.promotionCount,
      division.relegationCount,
      seed,
    );

    const result = [season];
    if (division.createKnockout && division.participants.length >= 4) {
      const qualifiersPerGroup = Math.max(
        1,
        Math.min(
          division.knockout?.qualifiersPerGroup ?? 4,
          Math.min(
            ...groups.participants.reduce((map, participant) => {
              const key = participant.group ?? "A";
              map.set(key, (map.get(key) ?? 0) + 1);
              return map;
            }, new Map<string, number>()).values(),
          ),
        ),
      );
      try {
        const qualifiers = selectGroupQualifiers(
          groups.participants.map((participant) => ({
            id: participant.teamExternalId,
            group: participant.group,
          })),
          season.matches.map((match) => ({
            id: match.id,
            group: match.group,
            homeId: match.homeTeamId,
            awayId: match.awayTeamId,
            homeScore: match.homeScore,
            awayScore: match.awayScore,
            status: match.status,
          })),
          qualifiersPerGroup,
          LEAGUE_REGULATION,
        );
        const opening = createSeededKnockoutOpening(qualifiers, {
          twoLegged: division.knockout?.twoLegged ?? false,
          seed,
        });
        const qualifiedIds = opening
          .flatMap((match) => [match.homeId, match.awayId])
          .filter((id): id is string => Boolean(id));
        const bracket = simulateKnockoutBracket(qualifiedIds, groups.participants, {
          twoLegged: division.knockout?.twoLegged ?? false,
          seed: seed + 1,
          idPrefix: `${baseId}-ko`,
          profiles: buildProfiles(groups.participants, strengths, { promoted, relegated }),
        });
        result.push({
          id: `${baseId}-ko`,
          competitionKey: context.competitionKey,
          competitionName: context.competitionName,
          scope: context.scope,
          federationCode: context.federationCode,
          label: `${label} — Mata-Mata`,
          divisionName: division.category,
          format: "knockout",
          twoLegged: division.knockout?.twoLegged ?? false,
          zones: { first: 0, first2: 0, last: 0, last2: 0 },
          participants: qualifiers.map((qualifier) => {
            const participant = groups.participants.find(
              (entry) => entry.teamExternalId === qualifier.participantId,
            ) ?? groups.participants[0];
            return { ...participant, group: null };
          }),
          rounds: bracket.rounds,
          matches: bracket.matches,
        });
      } catch {
        // A malformed group stage should not prevent the league/groups phase from being created.
      }
    }
    return result;
  }

  if (division.format === "knockout") {
    if (!simulate) {
      // A brand new knockout season cannot know its future rounds, so only the
      // opening bracket is materialized (with BYEs), always without scores.
      const opening = createSeededKnockoutOpening(
        division.participants.map((participant, index) => ({
          participantId: participant.teamExternalId,
          group: "A",
          position: index + 1,
        })),
        { twoLegged: division.legs === "double", seed },
      );
      const roundName = opening[0]?.roundName ?? "Mata-Mata";
      const roundId = `${baseId}-r-1`;
      const participantById = new Map(
        division.participants.map((participant) => [participant.teamExternalId, participant]),
      );
      const matches: UniverseMatch[] = opening.map((match, index) => {
        const home = participantById.get(match.homeId ?? "") ?? division.participants[0];
        const away = match.awayId ? participantById.get(match.awayId) ?? null : null;
        return {
          id: `${baseId}-m-${index + 1}`,
          roundId,
          roundName,
          group: null,
          homeTeamId: home.teamExternalId,
          awayTeamId: away?.teamExternalId ?? home.teamExternalId,
          homeClubId: home.clubId,
          awayClubId: away?.clubId ?? home.clubId,
          homeScore: null,
          awayScore: null,
          homePenalties: null,
          awayPenalties: null,
          status: match.status,
          title: match.status === "bye" ? "BYE" : null,
        };
      });
      return [{
        id: baseId,
        competitionKey: context.competitionKey,
        competitionName: context.competitionName,
        scope: context.scope,
        federationCode: context.federationCode,
        label,
        divisionName: division.category,
        format: "knockout",
        twoLegged: division.legs === "double",
        zones: division.zones,
        participants: division.participants.map((participant) => ({ ...participant, group: null })),
        rounds: [{ id: roundId, name: roundName, number: 1 }],
        matches,
      }];
    }

    const bracket = simulateKnockoutBracket(
      division.participants.map((participant) => participant.teamExternalId),
      division.participants,
      {
        twoLegged: division.legs === "double",
        seed,
        idPrefix: baseId,
        profiles: buildProfiles(division.participants, strengths),
      },
    );
    const season: UniverseSeason = {
      id: baseId,
      competitionKey: context.competitionKey,
      competitionName: context.competitionName,
      scope: context.scope,
      federationCode: context.federationCode,
      label,
      divisionName: division.category,
      format: "knockout",
      twoLegged: division.legs === "double",
      zones: division.zones,
      participants: division.participants.map((participant) => ({ ...participant, group: null })),
      rounds: bracket.rounds,
      matches: bracket.matches,
    };
    return [season];
  }

  const stage = roundRobinMatches(
    division.participants,
    division.legs,
    seed,
    null,
    baseId,
  );
  const season: UniverseSeason = {
    id: baseId,
    competitionKey: context.competitionKey,
    competitionName: context.competitionName,
    scope: context.scope,
    federationCode: context.federationCode,
    label,
    divisionName: division.category,
    format: "league",
    twoLegged: division.legs === "double",
    zones: division.zones,
    participants: division.participants.map((participant) => ({ ...participant, group: null })),
    rounds: stage.rounds,
    matches: stage.matches,
  };

  if (!simulate) return [season];
  season.matches = simulateWithTargets(
    season,
    season.matches,
    season.participants,
    strengths,
    promoted,
    relegated,
    division.promotionCount,
    division.relegationCount,
    seed,
  );
  return [season];
}

export function materializeEdition(
  context: EditionContext,
  planned: PlannedEdition,
  options: {
    simulate: boolean;
    strengths: ReadonlyMap<string, number>;
    targetPromotions?: ReadonlyMap<string, Set<string>>;
    targetRelegations?: ReadonlyMap<string, Set<string>>;
  },
): UniverseSeason[] {
  const seasons: UniverseSeason[] = [];
  planned.divisions.forEach((division, index) => {
    const seed = Number.parseInt(planned.year, 10) * 1000 + index * 97 + 17;
    const promoted = options.targetPromotions?.get(division.category);
    const relegated = options.targetRelegations?.get(division.category);
    seasons.push(
      ...materializeDivision({
        context,
        year: planned.year,
        division,
        strengths: options.strengths,
        seed,
        simulate: options.simulate,
        targetPromoted: promoted,
        targetRelegated: relegated,
      }),
    );
  });
  return seasons;
}

interface ReverseDivision {
  category: string;
  participants: Participant[];
  promotedTargets: Set<string>;
  relegatedTargets: Set<string>;
}

function hashClubId(clubId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < clubId.length; index += 1) {
    hash ^= clubId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * A club does not have the same season every year. Form, injuries and squad
 * changes can move it a few points up or down. This per-season condition is
 * what decides who fights for promotion or relegation, instead of a fixed
 * rule that always moves the same clubs.
 */
const HISTORICAL_FORM_SPREAD = 12;
const HISTORICAL_RECENT_MOVE_PENALTY = 4;

function seasonCondition(
  clubId: string,
  year: number,
  strength: number,
  recentMover: boolean,
  mode: "below" | "above",
): number {
  const rng = createSeededRng((hashClubId(clubId) ^ Math.imul(year, 2654435761)) >>> 0);
  const form = (rng() - 0.5) * 2 * HISTORICAL_FORM_SPREAD;
  const condition = strength + form;
  if (!recentMover) return condition;
  // A club that just moved is less likely to move again immediately, but a
  // very good or very bad season can still push it over the line.
  return mode === "below"
    ? condition + HISTORICAL_RECENT_MOVE_PENALTY
    : condition - HISTORICAL_RECENT_MOVE_PENALTY;
}

function orderByCondition(
  participants: readonly Participant[],
  strengths: ReadonlyMap<string, number>,
  direction: "asc" | "desc",
  year: number,
  recentMovers: ReadonlySet<string>,
  mode: "below" | "above",
): Participant[] {
  return [...participants].sort((left, right) => {
    const leftStrength = strengths.get(left.clubId) ?? 55;
    const rightStrength = strengths.get(right.clubId) ?? 55;
    const leftCondition = seasonCondition(
      left.clubId,
      year,
      leftStrength,
      recentMovers.has(left.clubId),
      mode,
    );
    const rightCondition = seasonCondition(
      right.clubId,
      year,
      rightStrength,
      recentMovers.has(right.clubId),
      mode,
    );
    return direction === "asc" ? leftCondition - rightCondition : rightCondition - leftCondition;
  });
}

function reverseOneYear(
  divisions: readonly DivisionSnapshot[],
  nextParticipants: ReadonlyArray<readonly Participant[]>,
  strengths: ReadonlyMap<string, number>,
  year: number,
  recentMovers: ReadonlySet<string> = new Set(),
): ReverseDivision[] {
  const ordered = [...divisions].sort((left, right) => left.level - right.level);
  const pickedBelow: Participant[][] = ordered.map(() => []);
  const pickedAbove: Participant[][] = ordered.map(() => []);

  ordered.forEach((division, index) => {
    const next = [...nextParticipants[index]];
    const promotionFromBelow = index + 1 < ordered.length
      ? movementForDivision(ordered[index + 1]).promoted.length
      : 0;
    const relegationFromAbove = index > 0
      ? movementForDivision(ordered[index - 1]).relegated.length
      : 0;

    const availableForBelow = orderByCondition(
      next,
      strengths,
      "asc",
      year,
      recentMovers,
      "below",
    );
    const below: Participant[] = [];
    for (const participant of availableForBelow) {
      if (below.length >= promotionFromBelow) break;
      if (pickedAbove[index].some((picked) => picked.clubId === participant.clubId)) continue;
      below.push(participant);
    }
    const availableForAbove = orderByCondition(
      next,
      strengths,
      "desc",
      year,
      recentMovers,
      "above",
    );
    const above: Participant[] = [];
    for (const participant of availableForAbove) {
      if (above.length >= relegationFromAbove) break;
      if (below.some((picked) => picked.clubId === participant.clubId)) continue;
      above.push(participant);
    }
    pickedBelow[index] = below;
    pickedAbove[index] = above;
  });

  return ordered.map((division, index) => {
    const next = nextParticipants[index];
    const below = pickedBelow[index];
    const above = pickedAbove[index];
    const promotedOut = index > 0 ? pickedBelow[index - 1] : [];
    const relegatedOut = index + 1 < ordered.length ? pickedAbove[index + 1] : [];
    const stable = next.filter(
      (participant) =>
        !below.some((picked) => picked.clubId === participant.clubId)
        && !above.some((picked) => picked.clubId === participant.clubId),
    );
    const participants = dedupeParticipants([...stable, ...promotedOut, ...relegatedOut]);
    return {
      category: division.category,
      participants,
      promotedTargets: new Set(promotedOut.map((participant) => participant.clubId)),
      relegatedTargets: new Set(relegatedOut.map((participant) => participant.clubId)),
    };
  });
}

export interface HistoricalPlan {
  years: string[];
  editions: UniverseSeason[];
  warnings: string[];
}

export function planHistoricalChain(
  context: EditionContext,
  knownDivisions: readonly DivisionSnapshot[],
  knownYear: string,
  targetYear: string,
  pool: readonly UniverseClub[],
  strengths: ReadonlyMap<string, number>,
): HistoricalPlan {
  const warnings: string[] = [];
  const start = Number.parseInt(knownYear, 10);
  const end = Number.parseInt(targetYear, 10);
  if (!Number.isFinite(start) || !Number.isFinite(end) || targetYear >= knownYear) {
    return { years: [], editions: [], warnings: ["A temporada histórica precisa ser anterior à temporada conhecida."] };
  }

  const ordered = [...knownDivisions].sort((left, right) => left.level - right.level);
  let nextParticipants = ordered.map((division) => division.season.participants);
  const editions: UniverseSeason[] = [];
  const years: string[] = [];
  let recentMovers = new Set<string>();

  for (let yearNumber = start - 1; yearNumber >= end; yearNumber -= 1) {
    const year = String(yearNumber);
    const reverse = reverseOneYear(
      ordered,
      nextParticipants,
      strengths,
      yearNumber,
      recentMovers,
    );
    const planned: PlannedEdition = {
      year,
      warnings: [],
      divisions: reverse.map((division, index) => {
        const snapshot = ordered[index];
        return {
          category: division.category,
          participants: division.participants,
          promotedNames: [],
          relegatedNames: [],
          format: snapshot.format,
          legs: snapshot.legs,
          groupCount: snapshot.groupCount,
          zones: snapshot.season.zones,
          createKnockout: Boolean(snapshot.knockout),
          knockout: snapshot.knockout,
          promotionCount: countRules(snapshot.rules, isPromotionRule),
          relegationCount: countRules(snapshot.rules, isRelegationRule),
          warnings: [],
        };
      }),
    };

    const targetPromotions = new Map(
      reverse.map((division) => [division.category, division.promotedTargets]),
    );
    const targetRelegations = new Map(
      reverse.map((division) => [division.category, division.relegatedTargets]),
    );

    editions.push(
      ...materializeEdition(context, planned, {
        simulate: true,
        strengths,
        targetPromotions,
        targetRelegations,
      }),
    );
    years.unshift(year);
    nextParticipants = reverse.map((division) => division.participants);
    recentMovers = new Set(
      reverse.flatMap((division) => [
        ...division.promotedTargets,
        ...division.relegatedTargets,
      ]),
    );
  }

  // The pool is intentionally used only to detect a missing club in the future data.
  const knownClubIds = new Set(ordered.flatMap((division) => division.season.participants.map((participant) => participant.clubId)));
  const poolIds = new Set(pool.map((club) => club.id));
  for (const clubId of knownClubIds) {
    if (!poolIds.has(clubId)) {
      warnings.push(`Clube ${clubId} aparece na temporada conhecida mas não está no cadastro da federação.`);
    }
  }

  return { years, editions, warnings };
}

export function deriveClubStrengths(
  clubs: readonly UniverseClub[],
  seasons: readonly UniverseSeason[],
  matchesByPhase: Readonly<Record<string, readonly UniverseMatch[]>> = {},
): Map<string, number> {
  const stats = new Map<string, { points: number; played: number; goals: number; titles: number; topDivision: number }>();
  for (const club of clubs) {
    stats.set(club.id, { points: 0, played: 0, goals: 0, titles: 0, topDivision: 0 });
  }

  for (const season of seasons) {
    const matches = matchesByPhase[season.id] ?? season.matches;
    const participantByTeamId = new Map(
      season.participants.map((participant) => [participant.teamExternalId, participant]),
    );
    const isTop = categoryForSeason(season) === "Série A" || categoryForSeason(season) === "Edição Principal";
    for (const match of matches) {
      if (match.status !== "played") continue;
      const home = participantByTeamId.get(match.homeTeamId);
      const away = participantByTeamId.get(match.awayTeamId);
      if (!home || !away) continue;
      const homeStats = stats.get(home.clubId);
      const awayStats = stats.get(away.clubId);
      if (!homeStats || !awayStats) continue;
      homeStats.played += 1;
      awayStats.played += 1;
      homeStats.goals += match.homeScore ?? 0;
      awayStats.goals += match.awayScore ?? 0;
      if ((match.homeScore ?? 0) > (match.awayScore ?? 0)) {
        homeStats.points += 3;
      } else if ((match.homeScore ?? 0) < (match.awayScore ?? 0)) {
        awayStats.points += 3;
      } else {
        homeStats.points += 1;
        awayStats.points += 1;
      }
      if (isTop) {
        homeStats.topDivision += 1;
        awayStats.topDivision += 1;
      }
    }
    const standings = computeDivisionStandings(season, matches);
    const champion = standings[0];
    if (champion) {
      const championStats = stats.get(champion.clubId);
      if (championStats && isTop) championStats.titles += 1;
    }
  }

  const result = new Map<string, number>();
  for (const club of clubs) {
    const stat = stats.get(club.id) ?? { points: 0, played: 0, goals: 0, titles: 0, topDivision: 0 };
    const winRate = stat.played > 0 ? stat.points / (stat.played * 3) : 0.5;
    const topDivisionBonus = stat.played > 0 ? (stat.topDivision / stat.played) * 10 : 0;
    const strength = 38 + winRate * 38 + Math.min(10, stat.titles * 2) + topDivisionBonus;
    result.set(club.id, clamp(Math.round(strength), 30, 92));
  }
  return applyClubStrengthFloors(result);
}
