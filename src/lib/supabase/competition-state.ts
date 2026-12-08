import type { UniverseSeason } from "@/lib/universe-data";
import { createClient } from "./server";

interface ResultOverride {
  external_match_id: string;
  status: "scheduled" | "played" | "bye";
  home_score: number | null;
  away_score: number | null;
  home_penalties: number | null;
  away_penalties: number | null;
}

function isUniverseSeason(value: unknown): value is UniverseSeason {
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
): Promise<UniverseSeason[]> {
  const supabase = await createClient();
  if (!supabase) return sourceSeasons;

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
  const updatedSource = sourceSeasons.map((season) => ({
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
  }));

  const existingIds = new Set(updatedSource.map((season) => season.id));
  const persistedPhases = (managedPhases ?? [])
    .map((row) => row.payload)
    .filter(isUniverseSeason)
    .filter((season) => !existingIds.has(season.id));

  return [...persistedPhases, ...updatedSource];
}
