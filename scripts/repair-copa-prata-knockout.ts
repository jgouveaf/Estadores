import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { advanceCompletedKnockout } from "../src/domain/competition/knockout-progression";
import type { UniverseSeason } from "../src/lib/universe-data";
import { applyResultOverrides, type ResultOverride } from "../src/lib/supabase/competition-state";

process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: rows, error } = await supabase
    .from("managed_phases")
    .select("external_phase_id,competition_key,edition_year,payload")
    .eq("competition_key", "copa-da-federacao");
  if (error) throw error;
  const { data: overrideRows, error: overrideError } = await supabase
    .from("match_result_overrides")
    .select("external_match_id,status,home_score,away_score,home_penalties,away_penalties")
    .eq("competition_key", "copa-da-federacao");
  if (overrideError) throw overrideError;
  const overrides = new Map(
    ((overrideRows ?? []) as ResultOverride[]).map((override) => [override.external_match_id, override]),
  );
  for (const row of rows ?? []) {
    const phase = applyResultOverrides(row.payload as UniverseSeason, overrides);
    if (phase.format !== "knockout" || phase.rounds.length < 2) continue;
    const opening = [...phase.rounds].sort((left, right) => left.number - right.number)[0];
    const downstream = phase.matches.filter((match) => match.roundId !== opening.id);
    const openingPhase: UniverseSeason = {
      ...phase,
      rounds: [opening],
      matches: phase.matches.filter((match) => match.roundId === opening.id),
    };
    const repaired = advanceCompletedKnockout(openingPhase) ?? openingPhase;
    if (downstream.length > 0) {
      const { error: cleanupError } = await supabase
        .from("match_result_overrides")
        .delete()
        .in("external_match_id", downstream.map((match) => match.id));
      if (cleanupError) throw cleanupError;
    }
    const { error: upsertError } = await supabase.from("managed_phases").upsert({
      ...row,
      payload: repaired,
      created_by: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "external_phase_id" });
    if (upsertError) throw upsertError;
    console.log(`${row.edition_year}: preservada ${opening.name}; recriada ${repaired.rounds.at(-1)?.name}.`);
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
