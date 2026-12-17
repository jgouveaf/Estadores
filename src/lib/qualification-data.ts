import { officialSources } from "@/data/sources";
import { computeDivisionStandings } from "@/domain/competition/season-plan";
import type {
  FederationLeagueProgress,
  FederationQuota,
  FederationStandingClub,
} from "@/domain/competition/qualification";
import { parseCategoryAndYear } from "@/lib/season-grouping";
import { isUniverseSeason } from "@/lib/supabase/competition-state";
import { createClient } from "@/lib/supabase/server";
import {
  loadUniverseDataset,
  normalizeUniverseCompetitionName,
  type UniverseSeason,
} from "@/lib/universe-data";

export interface QualificationContext {
  quotas: FederationQuota[];
  standings: FederationStandingClub[];
  leagueProgress: FederationLeagueProgress[];
  preEstadoresRanking: Array<{
    year: number;
    clubId: string;
    name: string;
    badgeUrl: string | null;
  }>;
}

interface ResultOverride {
  external_match_id: string;
  status: "scheduled" | "played" | "bye";
  home_score: number | null;
  away_score: number | null;
  home_penalties: number | null;
  away_penalties: number | null;
}

function isTopDivision(season: UniverseSeason): boolean {
  const { category } = parseCategoryAndYear(season);
  if (!/^Série\b/i.test(category)) return true;
  return /^Série\s+A\b/i.test(category);
}

/**
 * Merges the seasons generated inside the app (managed_phases) and their manual
 * score edits into the static dataset, so international qualification follows
 * whatever was simulated instead of a frozen snapshot.
 */
function withManagedSeasons(
  baseSeasons: readonly UniverseSeason[],
  managedSeasons: readonly UniverseSeason[],
  overrides: readonly ResultOverride[],
): UniverseSeason[] {
  // Persisted phases override the static snapshot by id or by label, so a
  // correction saved in the app is the one used for qualification.
  const managedIds = new Set(managedSeasons.map((season) => season.id));
  const managedLabels = new Set(
    managedSeasons.map((season) => `${season.competitionKey}:${season.label}`),
  );
  const merged = [
    ...managedSeasons,
    ...baseSeasons.filter(
      (season) => !managedIds.has(season.id)
        && !managedLabels.has(`${season.competitionKey}:${season.label}`),
    ),
  ];

  if (overrides.length === 0)   return merged.map(normalizeUniverseCompetitionName);
  const overrideById = new Map(overrides.map((override) => [override.external_match_id, override]));
  return merged
    .map((season) => ({
      ...season,
      matches: season.matches.map((match) => {
        const override = overrideById.get(match.id);
        return override
          ? {
              ...match,
              status: override.status,
              homeScore: override.home_score,
              awayScore: override.away_score,
              homePenalties: override.home_penalties,
              awayPenalties: override.away_penalties,
            }
          : match;
      }),
    }))
    .map(normalizeUniverseCompetitionName);
}

/**
 * Builds the raw material needed to fill the international competitions from the
 * federation quotas: the latest final standings of each state's top division and
 * the registered quota per federation/year.
 */
export async function loadQualificationContext(): Promise<QualificationContext> {
  const dataset = await loadUniverseDataset();
  const supabase = await createClient();

  let seasons = dataset.seasons;
  let quotaData: Array<{
    edition_year: number;
    direct_slots: number;
    pre_estadores_slots: number;
    federation_cup_slots: number;
    copa_bronze_slots: number;
    federations: Array<{ code: string }> | null;
  }> = [];

  if (supabase) {
    const [{ data: phaseRows }, { data: overrideRows }, { data: quotas }] = await Promise.all([
      supabase.from("managed_phases").select("payload"),
      supabase
        .from("match_result_overrides")
        .select("external_match_id,status,home_score,away_score,home_penalties,away_penalties"),
      supabase
        .from("federation_qualification_quotas")
        .select("edition_year,direct_slots,pre_estadores_slots,federation_cup_slots,copa_bronze_slots,federations!inner(code)"),
    ]);

    const managedSeasons = (phaseRows ?? [])
      .map((row) => row.payload)
      .filter(isUniverseSeason);
    seasons = withManagedSeasons(seasons, managedSeasons, (overrideRows ?? []) as ResultOverride[]);
    quotaData = (quotas ?? []) as typeof quotaData;
  }

  const leagueSources = officialSources.filter(
    (source) => source.kind === "league" && Boolean(source.federationCode),
  );

  const standings: FederationStandingClub[] = [];
  const leagueProgress: FederationLeagueProgress[] = [];
  for (const source of leagueSources) {
    const federationCode = source.federationCode;
    if (!federationCode) continue;

    const seasonsByYear = new Map<string, UniverseSeason>();
    for (const season of seasons) {
      if (season.competitionKey !== source.key) continue;
      if (season.format === "knockout") continue;
      if (!isTopDivision(season)) continue;
      const { year } = parseCategoryAndYear(season);
      if (!/^\d{4}$/.test(year)) continue;
      const existing = seasonsByYear.get(year);
      if (!existing || season.participants.length > existing.participants.length) {
        seasonsByYear.set(year, season);
      }
    }

    for (const [year, season] of seasonsByYear) {
      const relevantMatches = season.matches.filter((match) => match.status !== "bye");
      const played = relevantMatches.filter((match) => match.status === "played").length;
      leagueProgress.push({
        federationCode,
        year: Number(year),
        played,
        total: relevantMatches.length,
        complete: relevantMatches.length > 0 && played === relevantMatches.length,
      });
      const ranked = computeDivisionStandings(season, season.matches);
      // Relegated clubs are ineligible for every international competition,
      // even when a federation's nominal quota reaches the bottom positions.
      const eligible = ranked.slice(0, Math.max(0, ranked.length - Math.max(0, season.zones.last2)));
      for (const row of eligible) {
        standings.push({
          federationCode,
          year: Number(year),
          clubId: row.clubId,
          name: row.name,
          badgeUrl: row.badgeUrl,
        });
      }
    }
  }

  const quotas = quotaData.map((row) => ({
    federationCode: row.federations?.[0]?.code ?? "?",
    editionYear: row.edition_year,
    directSlots: row.direct_slots,
    preEstadoresSlots: row.pre_estadores_slots,
    federationCupSlots: row.federation_cup_slots,
    copaBronzeSlots: row.copa_bronze_slots,
  }));

  const preEstadoresRanking = seasons
    .filter((season) => season.competitionKey === "repescagem" && season.format !== "knockout")
    .flatMap((season) => {
      const year = Number.parseInt(parseCategoryAndYear(season).year, 10);
      if (!Number.isFinite(year) || !season.matches.some((match) => match.status === "played")) return [];
      return computeDivisionStandings(season, season.matches).map((row) => ({
        year,
        clubId: row.clubId,
        name: row.name,
        badgeUrl: row.badgeUrl,
      }));
    })
    .filter((entry, index, entries) =>
      entries.findIndex((candidate) => candidate.year === entry.year && candidate.clubId === entry.clubId) === index,
    );

  return { quotas, standings, leagueProgress, preEstadoresRanking };
}
