import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { computeDivisionStandings, deriveClubStrengths } from "../src/domain/competition/season-plan";
import { resimulateArtificialLeague } from "../src/domain/competition/realistic-table";
import { isStateChampionship, officialSources } from "../src/data/sources";
import type { UniverseSeason } from "../src/lib/universe-data";
import { loadUniverseDataset } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
const details = process.argv.includes("--details");
const inspectOnly = process.argv.includes("--inspect-only");
const requestedCompetition = process.argv.find((argument) => argument.startsWith("--competition="))?.split("=")[1];
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const dataset = await loadUniverseDataset();
  const clubNames = new Map(dataset.clubs.map((club) => [club.id, club.canonicalName]));
  const strengths = deriveClubStrengths(dataset.clubs, dataset.seasons);
  const [{ data: rows, error }, { data: overrides, error: overrideError }] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("match_result_overrides").select("external_match_id"),
  ]);
  if (error) throw error;
  if (overrideError) throw overrideError;
  const protectedIds = new Set((overrides ?? []).map((row) => row.external_match_id));
  const updates: Array<{
    external_phase_id: string;
    competition_key: string;
    edition_year: number;
    payload: UniverseSeason;
    created_by: null;
    updated_at: string;
  }> = [];
  const firstTarget = officialSources.findIndex((source) => source.key === "catarineirao");
  const requestedKeys = new Set(
    officialSources.slice(firstTarget).filter((source) => isStateChampionship(source.key)).map((source) => source.key),
  );

  for (const row of rows ?? []) {
    const season = row.payload as UniverseSeason;
    if (requestedCompetition && season.competitionKey !== requestedCompetition) continue;
    if (!requestedKeys.has(season.competitionKey)) continue;
    if (season.format !== "league" || !/^Série\s+[ABC]\b/i.test(season.label)) continue;
    const before = computeDivisionStandings(season, season.matches);
    if (before.length < 4 || before.some((item) => item.played === 0)) continue;
    if (details) {
      console.log(`\n${season.competitionKey} — ${season.label}`);
      before.forEach((item, index) => console.log(
        `${String(index + 1).padStart(2)}. ${(clubNames.get(item.clubId) ?? item.clubId).padEnd(28)} força=${strengths.get(item.clubId) ?? 55}`,
      ));
    }
    if (inspectOnly) continue;
    const diversified = resimulateArtificialLeague(season, protectedIds, 900, strengths);
    const after = computeDivisionStandings(diversified.season, diversified.season.matches);
    if (details) {
      console.log("Resultado proposto:");
      after.forEach((item, index) => console.log(
        `${String(index + 1).padStart(2)}. ${(clubNames.get(item.clubId) ?? item.clubId).padEnd(28)} ${item.points} pts`,
      ));
    }
    console.log(
      `${season.competitionKey}\t${season.label}\t${before[0]?.points} -> ${after[0]?.points} pts do líder\t`
      + `zonas=${diversified.preservedZones ? "preservadas" : "REVISAR"}`,
    );
    updates.push({
      external_phase_id: row.external_phase_id,
      competition_key: row.competition_key,
      edition_year: row.edition_year,
      payload: diversified.season,
      created_by: null,
      updated_at: new Date().toISOString(),
    });
  }

  console.log(`${updates.length} tabela(s) artificiais.${apply ? " Aplicando..." : " Dry-run."}`);
  if (!apply || updates.length === 0) return;
  const backupDir = path.join(process.cwd(), "data", "backups");
  await mkdir(backupDir, { recursive: true });
  await writeFile(
    path.join(backupDir, `targeted-leagues-before-resimulation-${Date.now()}.json`),
    JSON.stringify((rows ?? []).filter((row) => updates.some((update) => update.external_phase_id === row.external_phase_id)), null, 2),
    "utf8",
  );
  const { error: upsertError } = await supabase.from("managed_phases").upsert(updates, { onConflict: "external_phase_id" });
  if (upsertError) throw upsertError;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
