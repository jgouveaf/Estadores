import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { computeDivisionStandings } from "../src/domain/competition/season-plan";
import { diversifyLeagueResults } from "../src/domain/competition/realistic-table";
import type { UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const [{ data: rows, error }, { data: overrides, error: overrideError }] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("match_result_overrides").select("external_match_id"),
  ]);
  if (error) throw error;
  if (overrideError) throw overrideError;
  const protectedIds = new Set((overrides ?? []).map((row) => row.external_match_id));
  const updates = [];

  for (const row of rows ?? []) {
    const season = row.payload as UniverseSeason;
    if (season.format !== "league" || !/^Série\s+[ABC]\b/i.test(season.label)) continue;
    const before = computeDivisionStandings(season, season.matches);
    if (before.length < 4 || before.some((item) => item.played === 0)) continue;
    const totalDraws = before.reduce((sum, item) => sum + item.draws, 0);
    const perfectChampion = before[0]?.wins === before[0]?.played;
    if (totalDraws > 0 && !perfectChampion) continue;
    const diversified = diversifyLeagueResults(season, protectedIds);
    if (diversified.changedPairs === 0) continue;
    const after = computeDivisionStandings(diversified.season, diversified.season.matches);
    console.log(
      `${season.competitionKey}\t${season.label}\t${before[0]?.points} -> ${after[0]?.points} pts do líder\t`
      + `${diversified.changedPairs} confrontos variados`,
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
  const { error: upsertError } = await supabase.from("managed_phases").upsert(updates, { onConflict: "external_phase_id" });
  if (upsertError) throw upsertError;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
