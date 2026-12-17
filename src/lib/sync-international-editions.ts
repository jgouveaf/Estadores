import { createClient } from "@supabase/supabase-js";
import { officialSources } from "@/data/sources";
import { materializeEdition, type PlannedDivision } from "@/domain/competition/season-plan";
import { createRecopaLeaguePhase, RECOPA_LEAGUE_TEAMS } from "@/domain/competition/recopa";
import { selectInternationalEntries, targetForCompetitionKey } from "@/domain/competition/qualification";
import { loadQualificationContext } from "@/lib/qualification-data";
import { parseCategoryAndYear } from "@/lib/season-grouping";
import { loadUniverseDataset, type UniverseSeason } from "@/lib/universe-data";

const INTERNATIONAL_KEYS = ["estadores", "repescagem", "copa-da-federacao", "copa-de-bronze", "recopa"] as const;

export async function syncAutomaticInternationalEditions(options: {
  year?: number;
  keys?: readonly string[];
} = {}): Promise<{ year: number | null; updated: string[] }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Supabase não configurado para sincronização internacional.");
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const [dataset, context, phasesResult, overridesResult] = await Promise.all([
    loadUniverseDataset(),
    loadQualificationContext(),
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("match_result_overrides").select("season_external_id,status").eq("status", "played"),
  ]);
  if (phasesResult.error) throw phasesResult.error;
  if (overridesResult.error) throw overridesResult.error;
  const years = context.leagueProgress.map((entry) => entry.year);
  if (years.length === 0) return { year: null, updated: [] };
  const year = options.year ?? Math.max(...years);
  const completedFederations = new Set(
    context.leagueProgress
      .filter((entry) => entry.year === year && entry.complete)
      .map((entry) => entry.federationCode),
  );
  const managed = (phasesResult.data ?? []).map((row) => row.payload as UniverseSeason);
  const playedSeasonIds = new Set((overridesResult.data ?? []).map((row) => row.season_external_id));
  const rows: Array<Record<string, unknown>> = [];
  const updated: string[] = [];

  for (const key of INTERNATIONAL_KEYS) {
    if (options.keys && !options.keys.includes(key)) continue;
    const target = targetForCompetitionKey(key);
    const source = officialSources.find((entry) => entry.key === key);
    if (!target || !source) continue;
    const allSeasons = [...managed, ...dataset.seasons].filter((season) => season.competitionKey === key);
    const existing = allSeasons.find((season) =>
      season.format !== "knockout" && parseCategoryAndYear(season).year === String(year),
    );
    if (existing && (existing.matches.some((match) => match.status === "played") || playedSeasonIds.has(existing.id))) continue;
    const template = existing
      ?? [...allSeasons]
        .filter((season) => season.format !== "knockout")
        .sort((left, right) => parseCategoryAndYear(right).year.localeCompare(parseCategoryAndYear(left).year))[0];
    if (!template && key !== "recopa") continue;
    const championsByFederation = new Map<string, (typeof context.standings)[number]>();
    for (const standing of context.standings) {
      if (standing.year !== year || !completedFederations.has(standing.federationCode)) continue;
      if (!championsByFederation.has(standing.federationCode)) {
        championsByFederation.set(standing.federationCode, standing);
      }
    }
    const direct = key === "recopa"
      ? [...championsByFederation.values()].slice(0, RECOPA_LEAGUE_TEAMS)
      : selectInternationalEntries({
      target,
      editionYear: year,
      quotas: context.quotas,
      standings: context.standings.filter((standing) =>
        standing.year === year && completedFederations.has(standing.federationCode),
      ),
    }).clubs;
    const preRanking = context.preEstadoresRanking.filter((entry) => entry.year === year);
    const preAdvancers = target === "estadores"
      ? preRanking.slice(0, 19)
      : target === "copa-de-prata" || target === "federation-cup"
        ? preRanking.slice(19, 32)
        : [];
    const clubs = [...direct];
    const seen = new Set(clubs.map((club) => club.clubId));
    for (const club of preAdvancers) {
      if (seen.has(club.clubId)) continue;
      seen.add(club.clubId);
      clubs.push({ ...club, federationCode: "PRE" });
    }
    if (key === "recopa") {
      if (direct.length !== RECOPA_LEAGUE_TEAMS) continue;
      const generated = createRecopaLeaguePhase({
        year,
        id: existing?.id,
        label: existing?.label,
        participants: direct.map((club) => ({
          teamExternalId: club.clubId,
          clubId: club.clubId,
          name: club.name,
          badgeUrl: club.badgeUrl,
          group: null,
        })),
      });
      rows.push({
        external_phase_id: generated.id,
        competition_key: key,
        edition_year: year,
        payload: generated,
        created_by: null,
        updated_at: new Date().toISOString(),
      });
      updated.push(key);
      continue;
    }
    const configuredGroupCount = target === "copa-de-prata" || target === "federation-cup"
      ? 12
      : new Set(template!.participants.map((participant) => participant.group).filter(Boolean)).size || 8;
    const groupCount = Math.max(1, Math.min(configuredGroupCount, clubs.length));
    const division: PlannedDivision = {
      category: parseCategoryAndYear(template).category,
      participants: clubs.map((club) => ({
        teamExternalId: club.clubId,
        clubId: club.clubId,
        name: club.name,
        badgeUrl: club.badgeUrl,
        group: null,
      })),
      promotedNames: [],
      relegatedNames: [],
      format: template!.format === "knockout" ? "groups" : template!.format,
      legs: target === "copa-de-prata" || target === "federation-cup" ? "single" : "double",
      groupCount,
      zones: template!.zones,
      createKnockout: false,
      knockout: null,
      promotionCount: 0,
      relegationCount: 0,
      warnings: [],
    };
    const generated = clubs.length < 2
      ? {
          ...template!,
          id: `auto-${key}-Edição-Principal-${year}`,
          label: `${source.name} ${year} — GRUPOS`,
          divisionName: "Edição Principal",
          format: "groups" as const,
          twoLegged: true,
          participants: division.participants,
          rounds: [],
          matches: [],
        }
      : materializeEdition(
          { competitionKey: key, competitionName: source.name, scope: "international", federationCode: null },
          { year: String(year), divisions: [division], warnings: [] },
          { simulate: false, strengths: new Map() },
        )[0];
    if (!generated) continue;
    const payload = existing ? { ...generated, id: existing.id, label: existing.label } : generated;
    rows.push({
      external_phase_id: payload.id,
      competition_key: key,
      edition_year: year,
      payload,
      created_by: null,
      updated_at: new Date().toISOString(),
    });
    updated.push(key);
  }

  if (rows.length > 0) {
    const { error } = await supabase.from("managed_phases").upsert(rows, { onConflict: "external_phase_id" });
    if (error) throw error;
  }
  return { year, updated };
}
