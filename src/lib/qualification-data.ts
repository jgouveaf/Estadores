import { officialSources } from "@/data/sources";
import { computeDivisionStandings } from "@/domain/competition/season-plan";
import {
  parseApprovedDirectInternationalAllocation,
  parseApprovedPreEstadoresAdvancement,
  type ApprovedDirectInternationalAllocation,
  type ApprovedPreEstadoresAdvancement,
  type FederationQuota,
  type FederationStandingClub,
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
  approvedDirectAllocations: ApprovedDirectInternationalAllocation[];
  approvedPreAdvancements: Array<{
    editionYear: number;
    estadores: FederationStandingClub[];
    copaPrata: FederationStandingClub[];
  }>;
  preAdvancementIssues: Array<{ editionYear: number; message: string }>;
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
  const existingIds = new Set(baseSeasons.map((season) => season.id));
  const merged = [
    ...managedSeasons.filter((season) => !existingIds.has(season.id)),
    ...baseSeasons,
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
  let approvedProposalData: Array<{ edition_year: number; distribution: unknown }> = [];

  if (supabase) {
    const [{ data: phaseRows }, { data: overrideRows }, { data: quotas }, proposalResult] = await Promise.all([
      supabase.from("managed_phases").select("payload"),
      supabase
        .from("match_result_overrides")
        .select("external_match_id,status,home_score,away_score,home_penalties,away_penalties"),
      supabase
        .from("federation_qualification_quotas")
        .select("edition_year,direct_slots,pre_estadores_slots,federation_cup_slots,copa_bronze_slots,federations!inner(code)"),
      supabase
        .from("international_slot_proposals")
        .select("edition_year,distribution")
        .eq("status", "approved"),
    ]);
    if (proposalResult.error) {
      throw new Error(`Não foi possível carregar progressões aprovadas: ${proposalResult.error.message}`);
    }

    const managedSeasons = (phaseRows ?? [])
      .map((row) => row.payload)
      .filter(isUniverseSeason);
    seasons = withManagedSeasons(seasons, managedSeasons, (overrideRows ?? []) as ResultOverride[]);
    quotaData = (quotas ?? []) as typeof quotaData;
    approvedProposalData = (proposalResult.data ?? []) as typeof approvedProposalData;
  }

  const leagueSources = officialSources.filter(
    (source) => source.kind === "league" && Boolean(source.federationCode),
  );

  const standings: FederationStandingClub[] = [];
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
      const ranked = computeDivisionStandings(season, season.matches);
      for (const row of ranked) {
        standings.push({
          federationCode,
          year: Number(year),
          clubId: row.clubId,
          name: row.name,
          badgeUrl: row.badgeUrl,
          position: row.position,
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

  const clubDetails = new Map<string, {
    federationCode: string;
    name: string;
    badgeUrl: string | null;
  }>();
  for (const club of dataset.clubs) {
    clubDetails.set(club.id, {
      federationCode: club.federationCode ?? "?",
      name: club.canonicalName,
      badgeUrl: club.badgeUrl,
    });
  }
  for (const season of seasons) {
    for (const participant of season.participants) {
      if (clubDetails.has(participant.clubId)) continue;
      clubDetails.set(participant.clubId, {
        federationCode: season.federationCode ?? "?",
        name: participant.name,
        badgeUrl: participant.badgeUrl,
      });
    }
  }

  const routesByYear = new Map<number, ApprovedPreEstadoresAdvancement[]>();
  const directRoutesByYear = new Map<number, ApprovedDirectInternationalAllocation[]>();
  const preAdvancementIssues: QualificationContext["preAdvancementIssues"] = [];
  for (const proposal of approvedProposalData) {
    const distribution = proposal.distribution;
    if (!distribution || typeof distribution !== "object" || Array.isArray(distribution)) continue;

    const directAllocation = parseApprovedDirectInternationalAllocation(
      distribution,
      proposal.edition_year,
    );
    if (directAllocation) {
      const yearRoutes = directRoutesByYear.get(proposal.edition_year) ?? [];
      yearRoutes.push(directAllocation);
      directRoutesByYear.set(proposal.edition_year, yearRoutes);
    }

    if (!("preEstadoresProgression" in distribution)) continue;

    const advancement = parseApprovedPreEstadoresAdvancement(
      distribution,
      proposal.edition_year,
    );
    if (!advancement) {
      preAdvancementIssues.push({
        editionYear: proposal.edition_year,
        message: "A progressão aprovada da Pré-Estadores tem formato ou contagem inválidos.",
      });
      continue;
    }
    const yearRoutes = routesByYear.get(advancement.editionYear) ?? [];
    yearRoutes.push(advancement);
    routesByYear.set(advancement.editionYear, yearRoutes);
  }

  const approvedPreAdvancements: QualificationContext["approvedPreAdvancements"] = [];
  for (const [editionYear, routes] of routesByYear) {
    if (routes.length !== 1) {
      preAdvancementIssues.push({
        editionYear,
        message: "Há mais de uma progressão aprovada para esta edição; a escolha é ambígua.",
      });
      continue;
    }
    const [route] = routes;
    const toEntries = (clubIds: string[]): FederationStandingClub[] | null => {
      const entries: FederationStandingClub[] = [];
      for (const clubId of clubIds) {
        const club = clubDetails.get(clubId);
        if (!club) return null;
        entries.push({ ...club, year: editionYear, clubId });
      }
      return entries;
    };
    const estadores = toEntries(route.estadoresClubIds);
    const copaPrata = toEntries(route.copaPrataClubIds);
    if (!estadores || !copaPrata) {
      preAdvancementIssues.push({
        editionYear,
        message: "A progressão aprovada referencia clubes sem cadastro local; não é seguro criar a edição.",
      });
      continue;
    }
    approvedPreAdvancements.push({
      editionYear,
      estadores,
      copaPrata,
    });
  }

  const approvedDirectAllocations = [...directRoutesByYear.values()]
    .filter((routes) => routes.length === 1)
    .flat();

  return {
    quotas,
    standings,
    approvedDirectAllocations,
    approvedPreAdvancements,
    preAdvancementIssues,
  };
}
