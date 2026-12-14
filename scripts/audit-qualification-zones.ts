import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

function yearOf(season: UniverseSeason): number | null {
  const year = Number.parseInt(season.label.match(/(?:19|20)\d{2}/)?.[0] ?? "", 10);
  return Number.isFinite(year) ? year : null;
}

function divisionLevel(season: UniverseSeason): number {
  const letter = season.label.match(/série\s+([a-z])/i)?.[1]?.toUpperCase();
  return letter ? letter.charCodeAt(0) - 64 : 1;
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
  const [{ data: phases, error }, { data: quotas, error: quotaError }] = await Promise.all([
    supabase.from("managed_phases").select("payload"),
    supabase.from("federation_qualification_quotas").select(
      "edition_year,direct_slots,pre_estadores_slots,federation_cup_slots,copa_bronze_slots,federations(code)",
    ),
  ]);
  if (error) throw error;
  if (quotaError) throw quotaError;
  const managed = (phases ?? []).map((row) => row.payload as UniverseSeason);
  const managedLabels = new Set(managed.map((season) => `${season.competitionKey}:${season.label}`));
  const effective = [
    ...managed,
    ...dataset.seasons.filter(
      (season) => !managedLabels.has(`${season.competitionKey}:${season.label}`),
    ),
  ].filter((season) => season.scope === "domestic" && season.format !== "knockout");
  const quotaByFederationYear = new Map(
    (quotas ?? []).map((quota) => {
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

  let errors = 0;
  const editions = new Map<string, UniverseSeason[]>();
  for (const season of effective) {
    const year = yearOf(season);
    if (!year || !season.federationCode) continue;
    const edition = `${season.competitionKey}:${year}`;
    editions.set(edition, [...(editions.get(edition) ?? []), season]);
  }
  for (const [edition, seasons] of [...editions].sort()) {
    const ordered = [...seasons].sort((left, right) => divisionLevel(left) - divisionLevel(right));
    const top = ordered[0];
    const year = yearOf(top)!;
    const quota = quotaForDomesticSeason(top.federationCode!, year);
    if (quota && (top.zones.first !== quota.direct_slots || top.zones.first2 !== quota.pre_estadores_slots)) {
      errors += 1;
      console.log(
        `VAGAS\t${edition}\tmarcação=${top.zones.first}+${top.zones.first2}\tcota=${quota.direct_slots}+${quota.pre_estadores_slots}`,
      );
    }
    const extendedZones = top.zones as typeof top.zones & { federationCup?: number; copaBronze?: number };
    if (
      quota &&
      ((extendedZones.federationCup ?? 0) !== quota.federation_cup_slots ||
        (extendedZones.copaBronze ?? 0) !== quota.copa_bronze_slots)
    ) {
      errors += 1;
      console.log(
        `COPAS\t${edition}\tmarcação=${extendedZones.federationCup ?? 0}+${extendedZones.copaBronze ?? 0}` +
        `\tcota=${quota.federation_cup_slots}+${quota.copa_bronze_slots}`,
      );
    }
    for (let index = 0; index < ordered.length - 1; index += 1) {
      const above = ordered[index];
      const below = ordered[index + 1];
      if (above.zones.last2 !== below.zones.first) {
        errors += 1;
        console.log(
          `MOVIMENTO\t${edition}\t${above.label} rebaixa ${above.zones.last2}\t${below.label} promove ${below.zones.first}`,
        );
      }
    }
    if (quota) {
      const international = quota.direct_slots + quota.pre_estadores_slots +
        quota.federation_cup_slots + quota.copa_bronze_slots;
      const eligible = Math.max(0, top.participants.length - top.zones.last2);
      if (international > eligible) {
        errors += 1;
        console.log(`COTAS SOBRE REBAIXADOS\t${edition}\t${international}/${eligible} elegíveis`);
      }
    }
  }
  console.log(`Erros de marcação: ${errors}`);
  if (errors > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
