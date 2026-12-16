import { execFileSync } from "node:child_process";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { deriveClubStrengths, materializeEdition, type PlannedDivision } from "../src/domain/competition/season-plan";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase
    .from("managed_phases")
    .select("external_phase_id,competition_key,edition_year,payload")
    .in("competition_key", ["copa-da-federacao", "copa-de-bronze"]);
  if (error) throw error;
  const dataset = JSON.parse(
    execFileSync("git", ["show", "HEAD:data/normalized/universe.json"], { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 }),
  ) as UniverseDataset;
  const managed = (data ?? []).map((row) => row.payload as UniverseSeason);
  const strengths = deriveClubStrengths(dataset.clubs, [...dataset.seasons, ...managed]);
  const updates = [];

  for (const row of data ?? []) {
    const current = row.payload as UniverseSeason;
    if (current.format !== "groups") continue;
    if (current.matches.some((match) => match.status === "played")) {
      console.log(`PULADO\t${current.label}\tjá iniciada`);
      continue;
    }
    const prata = row.competition_key === "copa-da-federacao";
    const division: PlannedDivision = {
      category: "Edição Principal",
      participants: current.participants.map((participant) => ({ ...participant, group: null })),
      promotedNames: [],
      relegatedNames: [],
      format: "groups",
      legs: prata ? "single" : "double",
      groupCount: prata ? 12 : 8,
      zones: { first: 2, first2: prata ? 1 : 0, last: 0, last2: 0 },
      createKnockout: true,
      knockout: {
        twoLegged: !prata,
        qualifiersPerGroup: 2,
        leagueQualifiers: prata ? 32 : 16,
      },
      promotionCount: 0,
      relegationCount: 0,
      warnings: [],
    };
    const generated = materializeEdition(
      {
        competitionKey: current.competitionKey,
        competitionName: current.competitionName,
        scope: "international",
        federationCode: null,
      },
      { year: String(row.edition_year), divisions: [division], warnings: [] },
      { simulate: false, strengths },
    ).find((season) => season.format === "groups");
    if (!generated) throw new Error(`Falha ao gerar ${current.label}.`);
    const payload = { ...generated, id: current.id, label: current.label };
    console.log(`${current.label}: ${prata ? 12 : 8} grupos, 2 classificados/grupo, ${payload.matches.length} jogos.`);
    updates.push({ ...row, payload, updated_at: new Date().toISOString(), created_by: null });
  }
  console.log(`${updates.length} copa(s) a corrigir.${apply ? " Aplicando..." : " Dry-run."}`);
  if (!apply || updates.length === 0) return;
  const { error: upsertError } = await supabase.from("managed_phases").upsert(updates, { onConflict: "external_phase_id" });
  if (upsertError) throw upsertError;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
