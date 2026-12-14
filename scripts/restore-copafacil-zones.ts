import { createClient } from "@supabase/supabase-js";
import { isStateChampionship } from "../src/data/sources";
import type { UniverseSeason } from "../src/lib/universe-data";
import {
  collectRawZones,
  divisionOf,
  referenceZones,
  yearOf,
} from "./lib/copafacil-zones";

/**
 * The Copa Fácil export is the source of truth for the state championship
 * qualification zones. This script restores `first`, `first2` and `last2` from
 * the raw export for every managed state phase, instead of keeping the zones
 * derived from the international quota table.
 */
const apply = process.argv.includes("--apply");

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const raw = collectRawZones();
  const { data: rows, error } = await supabase
    .from("managed_phases")
    .select("external_phase_id,competition_key,edition_year,payload");
  if (error) throw error;

  const divisionsByState = new Map<string, Set<string>>();
  for (const row of rows ?? []) {
    const season = row.payload as UniverseSeason;
    if (!isStateChampionship(row.competition_key)) continue;
    const division = divisionOf(season.label);
    if (!division) continue;
    const set = divisionsByState.get(row.competition_key) ?? new Set<string>();
    set.add(division);
    divisionsByState.set(row.competition_key, set);
  }
  const hasLower = (state: string, division: string): boolean => {
    const set = divisionsByState.get(state) ?? new Set<string>();
    if (division === "Série A") return set.has("Série B");
    if (division === "Série B") return set.has("Série C");
    return false;
  };

  const updates: Array<{
    external_phase_id: string;
    competition_key: string;
    edition_year: number;
    payload: UniverseSeason;
    created_by: null;
    updated_at: string;
  }> = [];

  for (const row of rows ?? []) {
    const season = row.payload as UniverseSeason;
    if (!isStateChampionship(row.competition_key) || season.format !== "league") continue;
    const division = divisionOf(season.label);
    if (!division) continue;
    const years = raw.get(row.competition_key)?.get(division);
    if (!years) {
      console.log(`SEM REFERÊNCIA\t${row.competition_key}\t${season.label}`);
      continue;
    }
    const year = yearOf(season.label);
    const ref = referenceZones(years, year);
    if (!ref) continue;

    const previous = season.zones as UniverseSeason["zones"] & {
      federationCup?: number;
      copaBronze?: number;
    };
    // Single-division states have no lower division to receive the relegated
    // clubs, so the red zone stays empty even when Copa Fácil flags it.
    const last2 = hasLower(row.competition_key, division) ? ref.zones.last2 : 0;
    const zones = {
      ...previous,
      first: ref.zones.first,
      first2: ref.zones.first2,
      last: ref.zones.last,
      last2,
      ...("federationCup" in previous ? { federationCup: ref.zones.first } : {}),
    };
    const changed =
      previous.first !== zones.first ||
      previous.first2 !== zones.first2 ||
      previous.last !== zones.last ||
      previous.last2 !== zones.last2 ||
      ("federationCup" in previous && previous.federationCup !== zones.federationCup);
    if (!changed) continue;

    console.log(
      `${row.competition_key.padEnd(16)} ${season.label.padEnd(18)} ` +
      `${previous.first}+${previous.first2}/${previous.last2} -> ` +
      `${zones.first}+${zones.first2}/${zones.last2} (raw ${ref.year})` +
      ("federationCup" in previous ? ` prata ${previous.federationCup}->${zones.federationCup}` : ""),
    );
    updates.push({
      external_phase_id: row.external_phase_id,
      competition_key: row.competition_key,
      edition_year: row.edition_year ?? year,
      payload: { ...season, zones },
      created_by: null,
      updated_at: new Date().toISOString(),
    });
  }

  console.log(`\n${updates.length} fase(s) a restaurar.${apply ? " Aplicando..." : " Dry-run."}`);
  if (!apply || updates.length === 0) return;
  const { error: upsertError } = await supabase
    .from("managed_phases")
    .upsert(updates, { onConflict: "external_phase_id" });
  if (upsertError) throw upsertError;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
