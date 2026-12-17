import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { computeDivisionStandings } from "../src/domain/competition/season-plan";
import { parseCategoryAndYear } from "../src/lib/season-grouping";
import { loadUniverseDataset, type UniverseSeason } from "../src/lib/universe-data";
import { isStateChampionship, officialSources } from "../src/data/sources";

process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

const firstTarget = officialSources.findIndex((source) => source.key === "catarineirao");
const targets = officialSources.slice(firstTarget).filter((source) => isStateChampionship(source.key)).map((source) => source.key);

function yearOf(season: UniverseSeason): number {
  return Number.parseInt(parseCategoryAndYear(season).year, 10);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const dataset = await loadUniverseDataset();
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase.from("managed_phases").select("competition_key,payload");
  if (error) throw error;
  const managed = (data ?? []).map((row) => row.payload as UniverseSeason);

  for (const keyName of targets) {
    const source = [
      ...dataset.seasons.filter((season) => season.competitionKey === keyName).map((season) => ({ season, source: "arquivo" })),
      ...managed.filter((season) => season.competitionKey === keyName).map((season) => ({ season, source: "banco" })),
    ].filter(({ season }) => /^Série\s+A\b/i.test(season.label) && season.format === "league");
    const years = [...new Set(source.map(({ season }) => yearOf(season)).filter(Number.isFinite))].sort();
    for (const year of years) {
      const candidates = source.filter(({ season }) => yearOf(season) === year);
      const chosen = candidates.find((item) => item.source === "banco") ?? candidates[0];
      if (!chosen) continue;
      const table = computeDivisionStandings(chosen.season, chosen.season.matches);
      const complete = table.length > 0 && table.every((row) => row.played > 0);
      console.log(`${keyName}\t${year}\t${chosen.source}\t${chosen.season.participants.length} clubes\t${complete ? "completa" : "PENDENTE"}`);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
