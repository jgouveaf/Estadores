import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { officialSources } from "../src/data/sources";
import { computeDivisionStandings, deriveClubStrengths, materializeEdition, type PlannedDivision } from "../src/domain/competition/season-plan";
import { parseCategoryAndYear } from "../src/lib/season-grouping";
import { loadUniverseDataset, type UniverseSeason } from "../src/lib/universe-data";

const YEARS = [2025, 2026, 2027] as const;
const KEYS = ["estadores", "repescagem", "copa-da-federacao", "copa-de-bronze"] as const;
const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

function isTopDivision(season: UniverseSeason): boolean {
  const category = parseCategoryAndYear(season).category;
  return !/^Série\b/i.test(category) || /^Série\s+A\b/i.test(category);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const dataset = await loadUniverseDataset();
  const [{ data: managed, error: phaseError }, { data: overrides, error: overrideError }, { data: quotas, error: quotaError }] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("match_result_overrides").select("*"),
    supabase.from("federation_qualification_quotas").select("edition_year,direct_slots,pre_estadores_slots,federation_cup_slots,copa_bronze_slots,federations!inner(code)").in("edition_year", [...YEARS]),
  ]);
  if (phaseError) throw phaseError;
  if (overrideError) throw overrideError;
  if (quotaError) throw quotaError;

  const managedSeasons = (managed ?? []).map((row) => row.payload as UniverseSeason);
  const managedKeys = new Set(managedSeasons.map((season) => `${season.competitionKey}:${season.label}`));
  const overrideById = new Map((overrides ?? []).map((row) => [row.external_match_id, row]));
  const applyOverrides = (season: UniverseSeason): UniverseSeason => ({
    ...season,
    matches: season.matches.map((match) => {
      const row = overrideById.get(match.id);
      return row ? { ...match, status: row.status, homeScore: row.home_score, awayScore: row.away_score, homePenalties: row.home_penalties, awayPenalties: row.away_penalties } : match;
    }),
  });
  const seasons = [
    ...managedSeasons,
    ...dataset.seasons.filter((season) => !managedKeys.has(`${season.competitionKey}:${season.label}`)),
  ].map(applyOverrides);
  const strengths = deriveClubStrengths(dataset.clubs, seasons);
  const clubs = new Map(dataset.clubs.map((club) => [club.id, club]));
  const rowsToSave: Array<Record<string, unknown>> = [];
  const affectedSeasonIds = new Set<string>();
  const report: Record<string, unknown> = {};

  for (const year of YEARS) {
    const eligibleByFederation = new Map<string, ReturnType<typeof computeDivisionStandings>>();
    for (const source of officialSources.filter((item) => item.kind === "league" && item.federationCode)) {
      const candidates = seasons.filter((season) => {
        const seasonYear = Number.parseInt(parseCategoryAndYear(season).year, 10);
        return season.competitionKey === source.key && season.format !== "knockout" && isTopDivision(season)
          && Number.isFinite(seasonYear) && seasonYear <= year;
      });
      const latestYear = Math.max(...candidates.map((season) => Number.parseInt(parseCategoryAndYear(season).year, 10)));
      const season = candidates
        .filter((candidate) => Number.parseInt(parseCategoryAndYear(candidate).year, 10) === latestYear)
        .sort((left, right) => right.participants.length - left.participants.length)[0];
      if (!season) continue;
      const standings = computeDivisionStandings(season, season.matches)
        .slice(0, Math.max(0, season.participants.length - Math.max(0, season.zones.last2)));
      if (year === 2025) {
        standings.sort((left, right) =>
          (strengths.get(right.clubId) ?? 55) - (strengths.get(left.clubId) ?? 55)
          || left.name.localeCompare(right.name),
        );
      }
      eligibleByFederation.set(source.federationCode!, standings);
    }

    const direct: string[] = [];
    const pre: string[] = [];
    const prataDirect: string[] = [];
    const bronze: string[] = [];
    for (const quota of (quotas ?? []).filter((item) => item.edition_year === year)) {
      const relation = quota.federations as unknown as { code: string } | Array<{ code: string }>;
      const federation = Array.isArray(relation) ? relation[0]?.code : relation.code;
      const ranked = eligibleByFederation.get(federation) ?? [];
      const counts = [quota.direct_slots, quota.pre_estadores_slots, quota.federation_cup_slots, quota.copa_bronze_slots].map(Number);
      const required = counts.reduce((sum, value) => sum + value, 0);
      if (ranked.length < required) throw new Error(`${federation} ${year}: ${ranked.length} elegíveis para ${required} vagas.`);
      let cursor = 0;
      direct.push(...ranked.slice(cursor, cursor += counts[0]).map((row) => row.clubId));
      pre.push(...ranked.slice(cursor, cursor += counts[1]).map((row) => row.clubId));
      prataDirect.push(...ranked.slice(cursor, cursor += counts[2]).map((row) => row.clubId));
      bronze.push(...ranked.slice(cursor, cursor += counts[3]).map((row) => row.clubId));
    }
    if (direct.length !== 37 || pre.length !== 32 || prataDirect.length !== 35 || bronze.length !== 32) {
      throw new Error(`${year}: totais diretos inválidos ${direct.length}/${pre.length}/${prataDirect.length}/${bronze.length}.`);
    }
    const oldPre = seasons.find((season) => season.competitionKey === "repescagem" && season.format !== "knockout" && parseCategoryAndYear(season).year === String(year));
    const oldPreRanking = oldPre && oldPre.matches.some((match) => match.status === "played")
      ? computeDivisionStandings(oldPre, oldPre.matches).filter((row) => pre.includes(row.clubId)).map((row) => row.clubId)
      : [];
    const samePreField = oldPreRanking.length === pre.length
      && oldPreRanking.every((id) => pre.includes(id));
    const rankedPre = samePreField
      ? oldPreRanking
      : [...pre].sort((left, right) =>
          (strengths.get(right) ?? 55) - (strengths.get(left) ?? 55)
          || left.localeCompare(right),
        );
    const estadores = [...direct, ...rankedPre.slice(0, 19)];
    const prata = [...prataDirect, ...rankedPre.slice(19, 32)];
    const finals = [...estadores, ...prata, ...bronze];
    if (new Set(finals).size !== finals.length) throw new Error(`${year}: clube duplicado nas competições finais.`);

    const participantsByKey = new Map<string, string[]>([
      ["estadores", estadores], ["repescagem", pre], ["copa-da-federacao", prata], ["copa-de-bronze", bronze],
    ]);
    for (const competitionKey of KEYS) {
      const ids = participantsByKey.get(competitionKey)!;
      const existing = seasons.find((season) => season.competitionKey === competitionKey && season.format !== "knockout" && parseCategoryAndYear(season).year === String(year));
      const template = existing
        ?? seasons.filter((season) => season.competitionKey === competitionKey && season.format !== "knockout").sort((a, b) => b.participants.length - a.participants.length)[0];
      if (!template) throw new Error(`Modelo ausente: ${competitionKey}.`);
      const source = officialSources.find((item) => item.key === competitionKey)!;
      const groupCount = competitionKey === "copa-da-federacao" ? 12 : competitionKey === "copa-de-bronze" ? 8 : new Set(template.participants.map((item) => item.group).filter(Boolean)).size || 8;
      const division: PlannedDivision = {
        category: parseCategoryAndYear(template).category,
        participants: ids.map((id) => {
          const club = clubs.get(id);
          if (!club) throw new Error(`Clube ausente: ${id}.`);
          return { teamExternalId: id, clubId: id, name: club.canonicalName, badgeUrl: club.badgeUrl, group: null };
        }),
        promotedNames: [], relegatedNames: [], format: "groups",
        legs: competitionKey === "copa-da-federacao" ? "single" : "double",
        groupCount, zones: template.zones, createKnockout: false, knockout: null,
        promotionCount: 0, relegationCount: 0, warnings: [],
      };
      const generated = materializeEdition(
        { competitionKey, competitionName: source.name, scope: "international", federationCode: null },
        { year: String(year), divisions: [division], warnings: [] },
        { simulate: false, strengths },
      )[0];
      const payload = existing ? { ...generated, id: existing.id, label: existing.label } : generated;
      affectedSeasonIds.add(payload.id);
      rowsToSave.push({ external_phase_id: payload.id, competition_key: competitionKey, edition_year: year, payload, created_by: null, updated_at: new Date().toISOString() });
    }
    report[year] = { method: year === 2025 ? "strength" : "table", estadores: estadores.length, pre: pre.length, prata: prata.length, bronze: bronze.length };
  }

  console.log(JSON.stringify(report, null, 2));
  if (!apply) return;
  const backupDir = path.join(process.cwd(), "data", "backups");
  await mkdir(backupDir, { recursive: true });
  await writeFile(path.join(backupDir, `international-before-reconcile-${Date.now()}.json`), JSON.stringify({ managed, overrides }, null, 2), "utf8");
  const { error: deleteError } = await supabase.from("match_result_overrides").delete().in("season_external_id", [...affectedSeasonIds]);
  if (deleteError) throw deleteError;
  const { error: saveError } = await supabase.from("managed_phases").upsert(rowsToSave, { onConflict: "external_phase_id" });
  if (saveError) throw saveError;
  console.log(`Aplicado: ${rowsToSave.length} fases; placares antigos das fases reclassificadas foram removidos.`);
}

main().catch((error) => { console.error(error); process.exit(1); });
