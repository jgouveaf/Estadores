import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { officialSources } from "../src/data/sources";
import { computeDivisionStandings } from "../src/domain/competition/season-plan";
import type { UniverseSeason } from "../src/lib/universe-data";

process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
const start = officialSources.findIndex((source) => source.key === "catarineirao");
const keys = new Set(officialSources.slice(start).filter((source) => source.kind === "league").map((source) => source.key));
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
const { data, error } = await supabase.from("managed_phases").select("competition_key,edition_year,payload");
if (error) throw error;
for (const row of data ?? []) {
  if (!keys.has(row.competition_key)) continue;
  const season = row.payload as UniverseSeason;
  if (season.format !== "league" || !/^Série\s+[ABC]\b/i.test(season.label)) continue;
  const table = computeDivisionStandings(season, season.matches);
  if (table.length < 4 || table.some((entry) => entry.played === 0)) continue;
  const points = table.map((entry) => entry.points);
  const gaps = points.slice(0, -1).map((value, index) => value - points[index + 1]);
  const repeatedGaps = Math.max(...[...new Set(gaps)].map((gap) => gaps.filter((value) => value === gap).length));
  const drawRate = table.reduce((sum, entry) => sum + entry.draws, 0) / Math.max(1, table.reduce((sum, entry) => sum + entry.played, 0));
  const suspicious = repeatedGaps >= Math.ceil(gaps.length * 0.55) || table[0].wins >= table[0].played - 1 || drawRate >= 0.42;
  console.log(JSON.stringify({ suspicious, key: row.competition_key, year: row.edition_year, label: season.label, teams: table.length, points, wins: table.map((entry) => entry.wins), draws: table.map((entry) => entry.draws), drawRate: Number(drawRate.toFixed(3)), repeatedGaps }));
}
}

main().catch((error) => { console.error(error); process.exit(1); });
