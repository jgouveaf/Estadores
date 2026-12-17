import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

function replaceYear(value: string): string {
  return value.replaceAll("1961", "1964");
}

function moveSeasonTo1964(source: UniverseSeason): UniverseSeason {
  return {
    ...source,
    id: replaceYear(source.id),
    label: replaceYear(source.label).replace("GRUPOS", "Grupos"),
    rounds: source.rounds.map((round) => ({
      ...round,
      id: replaceYear(round.id),
    })),
    matches: source.matches.map((match) => ({
      ...match,
      id: replaceYear(match.id),
      roundId: match.roundId ? replaceYear(match.roundId) : match.roundId,
    })),
  };
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: oldRows, error } = await supabase
    .from("managed_phases")
    .select("*")
    .eq("competition_key", "brazil-cup")
    .eq("edition_year", 1961);
  if (error) throw error;
  if (!oldRows || oldRows.length === 0) {
    console.log("A edição 1961 não existe; nada a corrigir.");
    return;
  }
  const rows1964 = oldRows.map((row) => {
    const payload = moveSeasonTo1964(row.payload as UniverseSeason);
    return {
      external_phase_id: payload.id,
      competition_key: "brazil-cup",
      edition_year: 1964,
      payload,
      created_by: null,
      updated_at: new Date().toISOString(),
    };
  });
  console.log(JSON.stringify(rows1964.map((row) => ({
    id: row.external_phase_id,
    year: row.edition_year,
    label: row.payload.label,
    participants: row.payload.participants.length,
    matches: row.payload.matches.length,
  })), null, 2));
  if (!apply) return;
  const backupDir = path.join(process.cwd(), "data", "backups");
  await mkdir(backupDir, { recursive: true });
  await writeFile(
    path.join(backupDir, `brazil-cup-1961-${Date.now()}.json`),
    JSON.stringify(oldRows, null, 2),
    "utf8",
  );
  const { error: saveError } = await supabase
    .from("managed_phases")
    .upsert(rows1964, { onConflict: "external_phase_id" });
  if (saveError) throw saveError;
  const oldIds = oldRows.map((row) => row.external_phase_id);
  const { error: overrideError } = await supabase
    .from("match_result_overrides")
    .delete()
    .in("season_external_id", oldIds);
  if (overrideError) throw overrideError;
  const { error: deleteError } = await supabase
    .from("managed_phases")
    .delete()
    .eq("competition_key", "brazil-cup")
    .eq("edition_year", 1961);
  if (deleteError) throw deleteError;
  console.log("Brazil Cup 1961 substituída por 1964.");
}

main().catch((error) => { console.error(error); process.exit(1); });
