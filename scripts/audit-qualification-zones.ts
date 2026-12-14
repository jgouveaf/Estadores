import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";
import {
  collectRawZones,
  divisionOf,
  referenceZones,
  yearOf,
} from "./lib/copafacil-zones";

function divisionLevel(season: UniverseSeason): number {
  const letter = season.label.match(/s[eé]rie\s+([a-z])/i)?.[1]?.toUpperCase();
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

  const raw = collectRawZones();
  const divisionsByState = new Map<string, Set<string>>();
  for (const season of effective) {
    const division = divisionOf(season.label);
    if (!division) continue;
    const set = divisionsByState.get(season.competitionKey) ?? new Set<string>();
    set.add(division);
    divisionsByState.set(season.competitionKey, set);
  }
  const hasLower = (state: string, division: string): boolean => {
    const set = divisionsByState.get(state) ?? new Set<string>();
    if (division === "Série A") return set.has("Série B");
    if (division === "Série B") return set.has("Série C");
    return false;
  };

  const editions = new Map<string, UniverseSeason[]>();
  for (const season of effective) {
    const year = yearOf(season.label);
    if (!year || !season.federationCode) continue;
    const edition = `${season.competitionKey}:${year}`;
    editions.set(edition, [...(editions.get(edition) ?? []), season]);
  }

  let errors = 0;
  let movements = 0;
  const quotaDrift: string[] = [];
  for (const [edition, seasons] of [...editions].sort()) {
    const state = edition.split(":")[0];
    const ordered = [...seasons].sort((left, right) => divisionLevel(left) - divisionLevel(right));
    const year = yearOf(ordered[0].label)!;

    for (const season of ordered) {
      const division = divisionOf(season.label);
      if (!division) continue;
      const years = raw.get(state)?.get(division);
      if (!years) continue;
      const reference = referenceZones(years, year);
      if (!reference) continue;
      const expectedLast2 = hasLower(state, division) ? reference.zones.last2 : 0;
      if (
        season.zones.first !== reference.zones.first ||
        season.zones.first2 !== reference.zones.first2 ||
        season.zones.last2 !== expectedLast2
      ) {
        errors += 1;
        console.log(
          `ZONA\t${edition}\t${season.label}\tmarcação=${season.zones.first}+${season.zones.first2}/${season.zones.last2}` +
          `\tCopa Fácil=${reference.zones.first}+${reference.zones.first2}/${expectedLast2} (${reference.year})`,
        );
      }
      const extended = season.zones as typeof season.zones & {
        federationCup?: number;
        copaBronze?: number;
      };
      if ("federationCup" in extended && (extended.federationCup ?? 0) !== reference.zones.first) {
        errors += 1;
        console.log(
          `PRATA\t${edition}\t${season.label}\tmarcação=${extended.federationCup ?? 0}\tCopa Fácil=${reference.zones.first}`,
        );
      }
    }

    for (let index = 0; index < ordered.length - 1; index += 1) {
      const above = ordered[index];
      const below = ordered[index + 1];
      if (above.zones.last2 === below.zones.first) continue;
      movements += 1;
      console.log(
        `AVISO MOVIMENTO\t${edition}\t${above.label} rebaixa ${above.zones.last2}\t${below.label} promove ${below.zones.first}`,
      );
    }

    // The quota table still drives the international competitions. It is
    // reported as information only: Copa Fácil is the source of truth for the
    // state championship zones.
    const top = ordered[0];
    const quota = (quotas ?? []).find((row) => {
      const relation = row.federations as unknown as { code: string } | Array<{ code: string }>;
      const code = Array.isArray(relation) ? relation[0]?.code : relation.code;
      return code === top.federationCode && row.edition_year === year + 1;
    });
    if (quota) {
      const extended = top.zones as typeof top.zones & {
        federationCup?: number;
        copaBronze?: number;
      };
      if (
        top.zones.first !== quota.direct_slots ||
        top.zones.first2 !== quota.pre_estadores_slots ||
        (extended.federationCup ?? 0) !== quota.federation_cup_slots ||
        (extended.copaBronze ?? 0) !== quota.copa_bronze_slots
      ) {
        quotaDrift.push(`${edition}: zona=${top.zones.first}+${top.zones.first2} cota=${quota.direct_slots}+${quota.pre_estadores_slots}`);
      }
    }
  }

  console.log(`Avisos de movimento (bruto do Copa Fácil): ${movements}`);
  console.log(`Edições com zona diferente da cota internacional (informativo): ${quotaDrift.length}`);
  for (const line of quotaDrift.slice(0, 8)) console.log(`  ${line}`);
  console.log(`Erros de marcação: ${errors}`);
  if (errors > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
