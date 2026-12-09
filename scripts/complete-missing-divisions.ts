import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  buildDivisionSnapshot,
  deriveClubStrengths,
  materializeEdition,
  planNextEdition,
} from "../src/domain/competition/season-plan";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

const TARGETS = [
  { competitionKey: "cariocazao", competitionName: "Cariocazão", federationCode: "RJ", year: "2026", missingCategory: "Série B" },
  { competitionKey: "mineirao", competitionName: "Mineirão", federationCode: "MG", year: "2026", missingCategory: "Série B" },
  { competitionKey: "paulisteirao", competitionName: "Paulisteirão", federationCode: "SP", year: "2027", missingCategory: "Série C" },
] as const;

function category(season: UniverseSeason) {
  return season.label.match(/^(Série\s+[A-Z0-9]+)/i)?.[1] ?? "Edição Principal";
}

async function main() {
  const dataset = JSON.parse(
    await readFile(path.join(process.cwd(), "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Credenciais do Supabase ausentes.");
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

  for (const target of TARGETS) {
    const previousYear = String(Number(target.year) - 1);
    const previous = dataset.seasons
      .filter((season) => season.competitionKey === target.competitionKey)
      .filter((season) => season.label.includes(previousYear))
      .filter((season) => season.format !== "knockout")
      .filter((season) => /^Série\s+[A-Z0-9]+\b/i.test(season.label))
      .sort((left, right) => category(left).localeCompare(category(right)));
    if (previous.length < 2) throw new Error(`${target.competitionName}: pirâmide ${previousYear} incompleta.`);

    const snapshots = previous.map((season, index) =>
      buildDivisionSnapshot(season, index, season.matches, dataset.seasons),
    );
    const pool = dataset.clubs.filter((club) => club.federationCode === target.federationCode);
    const planned = planNextEdition(
      {
        competitionKey: target.competitionKey,
        competitionName: target.competitionName,
        scope: "domestic",
        federationCode: target.federationCode,
      },
      snapshots,
      target.year,
      pool,
    );
    const created = materializeEdition(
      {
        competitionKey: target.competitionKey,
        competitionName: target.competitionName,
        scope: "domestic",
        federationCode: target.federationCode,
      },
      planned,
      { simulate: false, strengths: deriveClubStrengths(pool, dataset.seasons) },
    ).filter((season) => season.label.startsWith(target.missingCategory));

    if (created.length === 0) throw new Error(`${target.competitionName}: ${target.missingCategory} não foi gerada.`);
    const rows = created.map((season) => ({
      external_phase_id: season.id,
      competition_key: season.competitionKey,
      edition_year: Number(target.year),
      payload: season,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase.from("managed_phases").upsert(rows, { onConflict: "external_phase_id" });
    if (error) throw error;
    console.log(`${target.competitionName}: ${created.length} fase(s) da ${target.missingCategory} ${target.year}, sem simulação.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
