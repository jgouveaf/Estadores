import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { officialSources } from "../src/data/sources";
import { selectInternationalEntries, type FederationQuota, type FederationStandingClub } from "../src/domain/competition/qualification";
import { computeDivisionStandings, deriveClubStrengths, materializeEdition } from "../src/domain/competition/season-plan";
import type { UniverseDataset } from "../src/lib/universe-data";

process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
  const dataset = JSON.parse(
    await readFile(path.join(process.cwd(), "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Credenciais do Supabase ausentes.");
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: quotaRows, error: quotaError } = await supabase
    .from("federation_qualification_quotas")
    .select("edition_year,direct_slots,pre_estadores_slots,federation_cup_slots,federations!inner(code)");
  if (quotaError) throw quotaError;
  const quotas: FederationQuota[] = (quotaRows ?? []).map((row) => {
    const relation = row.federations as unknown;
    const federationCode = Array.isArray(relation)
      ? (relation[0] as { code?: string } | undefined)?.code
      : (relation as { code?: string } | null)?.code;
    return {
      federationCode: federationCode ?? "?",
      editionYear: row.edition_year,
      directSlots: row.direct_slots,
      preEstadoresSlots: row.pre_estadores_slots,
      federationCupSlots: row.federation_cup_slots,
    };
  });

  const standings: FederationStandingClub[] = [];
  for (const source of officialSources.filter((item) => item.kind === "league" && item.federationCode)) {
    const candidates = dataset.seasons
      .filter((season) => season.competitionKey === source.key)
      .filter((season) => season.format !== "knockout")
      .filter((season) => /^Série\s+A\b/i.test(season.label) && season.label.includes("2026"));
    const season = candidates.sort((left, right) => right.participants.length - left.participants.length)[0];
    if (!season || !source.federationCode) continue;
    for (const row of computeDivisionStandings(season, season.matches)) {
      standings.push({
        federationCode: source.federationCode,
        year: 2026,
        clubId: row.clubId,
        name: row.name,
        badgeUrl: row.badgeUrl,
      });
    }
  }

  const selection = selectInternationalEntries({
    target: "federation-cup",
    editionYear: 2027,
    quotas,
    standings,
  });
  if (selection.clubs.length < 2) throw new Error("Não há classificados suficientes para a Copa da Federação.");
  const participants = selection.clubs.map((club) => ({
    teamExternalId: club.clubId,
    clubId: club.clubId,
    name: club.name,
    group: null,
    badgeUrl: club.badgeUrl,
  }));
  const [groups] = materializeEdition(
    {
      competitionKey: "copa-da-federacao",
      competitionName: "Copa da Federação",
      scope: "international",
      federationCode: null,
    },
    {
      year: "2027",
      warnings: [],
      divisions: [{
        category: "Edição Principal",
        participants,
        promotedNames: [],
        relegatedNames: [],
        format: "groups",
        legs: "single",
        groupCount: Math.max(2, Math.ceil(participants.length / 7)),
        zones: { first: 4, first2: 0, last: 0, last2: 0 },
        createKnockout: true,
        knockout: { twoLegged: true, qualifiersPerGroup: 4, leagueQualifiers: 32 },
        promotionCount: 0,
        relegationCount: 0,
        warnings: [],
      }],
    },
    { simulate: false, strengths: deriveClubStrengths(dataset.clubs, dataset.seasons) },
  );
  if (!groups) throw new Error("A fase de grupos não foi gerada.");
  const { error } = await supabase.from("managed_phases").upsert({
    external_phase_id: groups.id,
    competition_key: groups.competitionKey,
    edition_year: 2027,
    payload: groups,
    updated_at: new Date().toISOString(),
  }, { onConflict: "external_phase_id" });
  if (error) throw error;
  console.log(`Copa da Federação 2027: ${participants.length} clubes em ${groups.participants.filter((participant) => participant.group).length > 0 ? "grupos" : "fase única"}.`);
  if (selection.missingFederations.length > 0) {
    console.log(`Cotas incompletas: ${selection.missingFederations.join(", ")}.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
