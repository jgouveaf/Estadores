import type { UniverseSeason } from "@/lib/universe-data";
import { createClient } from "./server";

export interface ResultOverride {
  external_match_id: string;
  status: "scheduled" | "played" | "bye";
  home_score: number | null;
  away_score: number | null;
  home_penalties: number | null;
  away_penalties: number | null;
}

export function applyResultOverrides(
  season: UniverseSeason,
  overrideById: Map<string, ResultOverride>,
): UniverseSeason {
  return {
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
  };
}

export function isUniverseSeason(value: unknown): value is UniverseSeason {
  if (!value || typeof value !== "object") return false;
  const season = value as Partial<UniverseSeason>;
  return Boolean(
    season.id
      && season.competitionKey
      && season.label
      && Array.isArray(season.participants)
      && Array.isArray(season.rounds)
      && Array.isArray(season.matches),
  );
}

export async function loadPersistedCompetitionState(
  competitionKey: string,
  sourceSeasons: UniverseSeason[],
  options: { allowKnockout?: boolean } = {},
): Promise<UniverseSeason[]> {
  const supabase = await createClient();
  const allowKnockout = options.allowKnockout ?? true;
  const keepPhase = (season: UniverseSeason) => allowKnockout || season.format !== "knockout";
  if (!supabase) return sourceSeasons.filter(keepPhase);

  let baseSeasons = sourceSeasons.filter(keepPhase);
  if (sourceSeasons.length === 0) {
    const { data: draftRows } = await supabase
      .from("seasons")
      .select("id,label,competitions!inner(slug,name,scope),stages(stage_type),regulation_versions(rules)")
      .eq("competitions.slug", competitionKey)
      .order("label");
    baseSeasons = (draftRows ?? []).map((row) => {
      const competition = row.competitions[0];
      const stageType = row.stages[0]?.stage_type;
      const rules = row.regulation_versions[0]?.rules as {
        legs?: "single" | "double";
        zones?: { first?: number; first2?: number; last?: number; last2?: number };
      } | null;
      return {
        id: row.id,
        competitionKey,
        competitionName: competition?.name ?? competitionKey,
        scope: "international" as const,
        federationCode: null,
        label: row.label,
        divisionName: null,
        format: stageType === "knockout" ? "knockout" as const : stageType === "groups" ? "groups" as const : "league" as const,
        twoLegged: rules?.legs === "double",
        zones: {
          first: rules?.zones?.first ?? 0,
          first2: rules?.zones?.first2 ?? 0,
          last: rules?.zones?.last ?? 0,
          last2: rules?.zones?.last2 ?? 0,
        },
        participants: [],
        rounds: [],
        matches: [],
      };
    });
  }

  const [{ data: overrides }, { data: managedPhases }] = await Promise.all([
    supabase
      .from("match_result_overrides")
      .select("external_match_id,status,home_score,away_score,home_penalties,away_penalties")
      .eq("competition_key", competitionKey),
    supabase
      .from("managed_phases")
      .select("payload")
      .eq("competition_key", competitionKey),
  ]);

  const overrideById = new Map(
    ((overrides ?? []) as ResultOverride[]).map((override) => [override.external_match_id, override]),
  );
  const updatedSource = baseSeasons.map((season) => applyResultOverrides(season, overrideById));

  // A persisted phase always wins over the static dataset, even when it keeps
  // the same id: the row was saved to override format, zones or results.
  const persistedPhases = (managedPhases ?? [])
    .map((row) => row.payload)
    .filter(isUniverseSeason)
    .filter(keepPhase)
    .map((season) => applyResultOverrides(season, overrideById));
  const persistedIds = new Set(persistedPhases.map((season) => season.id));
  const persistedLabels = new Set(persistedPhases.map((season) => season.label));
  const merged = [
    ...persistedPhases,
    ...updatedSource.filter(
      (season) => !persistedIds.has(season.id) && !persistedLabels.has(season.label),
    ),
  ];
  // An imported or previously generated bracket must stay hidden until every
  // group match from the same edition has actually finished.
  const incompleteGroupYears = new Set(
    merged
      .filter((season) => season.format === "groups" && season.matches.some((match) => match.status === "scheduled"))
      .map((season) => season.label.match(/\b(20\d{2})\b/)?.[1])
      .filter((year): year is string => Boolean(year)),
  );
  return merged.filter((season) => {
    if (season.format !== "knockout") return true;
    const year = season.label.match(/\b(20\d{2})\b/)?.[1];
    return !year || !incompleteGroupYears.has(year);
  });
}
