import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { officialSources } from "@/data/sources";
import { calculateStandings } from "@/domain/competition/standings";
import type { CompetitionRecord, Regulation, StandingRow } from "@/domain/competition/types";
import {
  isExcludedCompetitionEdition,
  normalizeMineiraoSeriesBAsLeague,
} from "./season-grouping";

export interface UniverseClub {
  id: string;
  federationCode: string | null;
  canonicalName: string;
  slug: string;
  badgeUrl: string | null;
  sourceKeys: string[];
  externalIds: Array<{ sourceKey: string; externalId: string }>;
}

export interface UniverseMatch {
  id: string;
  roundId: string | null;
  roundName: string | null;
  group: string | null;
  homeTeamId: string;
  awayTeamId: string;
  homeClubId: string;
  awayClubId: string;
  homeScore: number | null;
  awayScore: number | null;
  homePenalties: number | null;
  awayPenalties: number | null;
  status: "played" | "scheduled" | "bye";
  title: string | null;
}

export interface UniverseSeason {
  id: string;
  competitionKey: string;
  competitionName: string;
  scope: "domestic" | "international";
  federationCode: string | null;
  label: string;
  divisionName: string | null;
  format: "league" | "groups" | "knockout";
  twoLegged: boolean;
  zones: {
    first: number;
    first2: number;
    last: number;
    last2: number;
  };
  participants: Array<{
    teamExternalId: string;
    clubId: string;
    name: string;
    group: string | null;
    badgeUrl: string | null;
  }>;
  rounds: Array<{
    id: string;
    name: string;
    number: number;
  }>;
  matches: UniverseMatch[];
}

export interface UniverseDataset {
  generatedAt: string;
  clubs: UniverseClub[];
  seasons: UniverseSeason[];
}

export interface MigrationReport {
  generatedAt: string;
  totals: {
    clubs: number;
    seasonsOrPhases: number;
    matches: number;
    validatedLeaguePhases: number;
    mismatchedLeaguePhases: number;
    issues: number;
  };
  issues: Array<{ competitionKey: string; message: string; severity: string }>;
}

export function normalizeUniverseCompetitionName(season: UniverseSeason): UniverseSeason {
  if (season.competitionKey === "repescagem") {
    return {
      ...season,
      competitionName: "Pré-Estadores",
      label: season.label.replace(/^Repescagem/, "Pré-Estadores"),
    };
  }
  if (season.competitionKey === "copa-da-federacao") {
    return {
      ...season,
      competitionName: "Copa de Prata",
      label: season.label.replace(/^Copa da Federação/, "Copa de Prata"),
    };
  }
  return season;
}

export const DEFAULT_LEAGUE_REGULATION: Regulation = {
  format: "league",
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: ["points", "wins", "goal_difference", "goals_for"],
  legs: "double",
  homeAdvantage: 0.12,
  penalties: false,
  extraTime: false,
  thirdPlace: false,
  awayGoals: false,
  zones: {
    qualificationDirect: 0,
    qualificationPlayoff: 0,
    promotion: 0,
    relegation: 0,
  },
};

export const loadUniverseDataset = cache(async (): Promise<UniverseDataset> => {
  const filePath = path.join(process.cwd(), "data", "normalized", "universe.json");
  try {
    const raw = await readFile(filePath, "utf8");
    const dataset = JSON.parse(raw) as UniverseDataset;
    return {
      ...dataset,
      seasons: dataset.seasons
        .filter((season) =>
          !isExcludedCompetitionEdition(season.competitionKey, season.label),
        )
        .map(normalizeMineiraoSeriesBAsLeague)
        .map(normalizeUniverseCompetitionName),
    };
  } catch {
    return { generatedAt: "", clubs: [], seasons: [] };
  }
});

export const loadMigrationReport = cache(async (): Promise<MigrationReport | null> => {
  const filePath = path.join(process.cwd(), "data", "normalized", "migration-report.json");
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as MigrationReport;
  } catch {
    return null;
  }
});

export function computeSeasonStandings(
  season: UniverseSeason,
  groupFilter?: string | null,
): Array<StandingRow & { name: string; clubId: string; badgeUrl: string | null }> {
  const participants = groupFilter
    ? season.participants.filter((p) => p.group === groupFilter)
    : season.participants;
  const participantMap = new Map(participants.map((p) => [p.teamExternalId, p]));
  const participantIds = participants.map((p) => p.teamExternalId);

  const records: CompetitionRecord[] = season.matches
    .filter((m) => (m.status === "played" || m.status === "bye") && (!groupFilter || m.group === groupFilter))
    .filter((m) => participantMap.has(m.homeTeamId) && (m.status === "bye" || participantMap.has(m.awayTeamId)))
    .map((m) =>
      m.status === "bye"
        ? { id: m.id, participantId: m.homeTeamId, status: "bye" as const }
        : {
            id: m.id,
            homeId: m.homeTeamId,
            awayId: m.awayTeamId,
            homeScore: m.homeScore ?? 0,
            awayScore: m.awayScore ?? 0,
            status: "played" as const,
          },
    );

  const rows = calculateStandings(participantIds, records, DEFAULT_LEAGUE_REGULATION);
  return rows.map((row) => {
    const info = participantMap.get(row.participantId);
    return {
      ...row,
      name: info?.name ?? row.participantId,
      clubId: info?.clubId ?? row.participantId,
      badgeUrl: info?.badgeUrl ?? null,
    };
  });
}

export function getFederationsSummary(dataset: UniverseDataset) {
  const leagueSources = officialSources.filter((s) => s.kind === "league");
  return leagueSources.map((src) => {
    const code = src.federationCode ?? src.key.toUpperCase();
    const clubs = dataset.clubs.filter((c) => c.federationCode === code);
    const seasons = dataset.seasons.filter((s) => s.competitionKey === src.key);
    const matchesCount = seasons.reduce((acc, s) => acc + s.matches.length, 0);
    return {
      code,
      competitionKey: src.key,
      competitionName: src.name,
      clubsCount: clubs.length,
      seasonsCount: seasons.length,
      matchesCount,
    };
  });
}
