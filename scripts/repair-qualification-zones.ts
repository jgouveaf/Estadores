import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");

function yearOf(season: UniverseSeason): number | null {
  const year = Number.parseInt(season.label.match(/(?:19|20)\d{2}/)?.[0] ?? "", 10);
  return Number.isFinite(year) ? year : null;
}

function isTopDivision(season: UniverseSeason): boolean {
  return /^série\s+a\b/i.test(season.label.trim()) || !/série\s+[b-z]\b/i.test(season.label);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const dataset = JSON.parse(
    execFileSync("git", ["show", "HEAD:data/normalized/universe.json"], {
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    }),
  ) as UniverseDataset;
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const [{ data: phaseRows, error }, { data: quotaRows, error: quotaError }] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("federation_qualification_quotas").select(
      "edition_year,direct_slots,pre_estadores_slots,federation_cup_slots,copa_bronze_slots,federations(code)",
    ),
  ]);
  if (error) throw error;
  if (quotaError) throw quotaError;
  const managed = (phaseRows ?? []).map((row) => ({ ...row, payload: row.payload as UniverseSeason }));
  const managedLabels = new Set(managed.map((row) => `${row.competition_key}:${row.payload.label}`));
  const effective = [
    ...managed,
    ...dataset.seasons
      .filter((season) => !managedLabels.has(`${season.competitionKey}:${season.label}`))
      .map((season) => ({
        external_phase_id: season.id,
        competition_key: season.competitionKey,
        edition_year: yearOf(season) ?? 0,
        payload: season,
      })),
  ];
  const quotaByFederationYear = new Map(
    (quotaRows ?? []).map((quota) => {
      const relation = quota.federations as unknown as { code: string } | Array<{ code: string }>;
      const code = Array.isArray(relation) ? relation[0]?.code : relation.code;
      return [`${code}:${quota.edition_year}`, quota];
    }),
  );
  const quotaForDomesticSeason = (federationCode: string, domesticYear: number) => {
    const targetInternationalYear = domesticYear + 1;
    const exact = quotaByFederationYear.get(`${federationCode}:${targetInternationalYear}`);
    if (exact) return exact;
    return [...quotaByFederationYear.entries()]
      .filter(([key]) => key.startsWith(`${federationCode}:`))
      .map(([key, quota]) => ({ year: Number(key.split(":")[1]), quota }))
      .filter((entry) => entry.year <= targetInternationalYear)
      .sort((left, right) => right.year - left.year)[0]?.quota;
  };
  const updates = [];
  for (const row of effective) {
    const season = row.payload;
    const year = yearOf(season);
    if (
      season.scope !== "domestic" ||
      season.format === "knockout" ||
      !isTopDivision(season) ||
      !year ||
      !season.federationCode
    ) continue;
    // A domestic season qualifies clubs for the following year's
    // international editions (for example, Gauchão 2026 -> Estadores 2027).
    const quota = quotaForDomesticSeason(season.federationCode, year);
    if (!quota) continue;
    const existingExtended = season.zones as typeof season.zones & {
      federationCup?: number;
      copaBronze?: number;
    };
    if (
      season.zones.first === quota.direct_slots &&
      season.zones.first2 === quota.pre_estadores_slots &&
      (existingExtended.federationCup ?? 0) === quota.federation_cup_slots &&
      (existingExtended.copaBronze ?? 0) === quota.copa_bronze_slots
    ) continue;
    const payload = {
      ...season,
      zones: {
        ...season.zones,
        first: quota.direct_slots,
        first2: quota.pre_estadores_slots,
        federationCup: quota.federation_cup_slots,
        copaBronze: quota.copa_bronze_slots,
      },
    };
    console.log(
      `${season.competitionKey} ${year}: ${season.zones.first}+${season.zones.first2} -> ` +
      `${quota.direct_slots}+${quota.pre_estadores_slots} (Prata ${quota.federation_cup_slots}, Bronze ${quota.copa_bronze_slots})`,
    );
    updates.push({
      external_phase_id: row.external_phase_id,
      competition_key: row.competition_key,
      edition_year: year,
      payload,
      created_by: null,
      updated_at: new Date().toISOString(),
    });
  }
  console.log(`${updates.length} edição(ões) a atualizar.${apply ? " Aplicando..." : " Dry-run."}`);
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
