import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import proposal from "../data/validation/international-slot-proposal-2027.json";
import { materializeEdition, type PlannedDivision } from "../src/domain/competition/season-plan";
import { loadUniverseDataset, type UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

async function main() {
  const dataset = await loadUniverseDataset();
  const clubs = new Map(dataset.clubs.map((club) => [club.id, club]));
  const known2026 = dataset.seasons
    .find((season) => season.id === "copa-da-federacao-2026-grupos")
    ?.participants.map((participant) => participant.clubId) ?? [];
  const canonical2027 = proposal.finals.copaPrata;
  const idsByYear = new Map<number, string[]>([
    [2026, [...new Set([...known2026, ...canonical2027])].slice(0, 48)],
    [2027, canonical2027],
  ]);
  const rows: Array<Record<string, unknown>> = [];
  for (const [year, ids] of idsByYear) {
    if (ids.length !== 48) throw new Error(`Copa de Prata ${year}: ${ids.length}/48 clubes.`);
    const participants = ids.map((id) => {
      const club = clubs.get(id);
      if (!club) throw new Error(`Clube ausente no cadastro: ${id}`);
      return { teamExternalId: id, clubId: id, name: club.canonicalName, badgeUrl: club.badgeUrl, group: null };
    });
    const division: PlannedDivision = {
      category: "Edição Principal",
      participants,
      promotedNames: [],
      relegatedNames: [],
      format: "groups",
      legs: "single",
      groupCount: 12,
      zones: { first: 2, first2: 1, last: 0, last2: 0 },
      createKnockout: false,
      knockout: { twoLegged: false, qualifiersPerGroup: 2, leagueQualifiers: 32 },
      promotionCount: 0,
      relegationCount: 0,
      warnings: [],
    };
    const phase = materializeEdition(
      { competitionKey: "copa-da-federacao", competitionName: "Copa de Prata", scope: "international", federationCode: null },
      { year: String(year), divisions: [division], warnings: [] },
      { simulate: false, strengths: new Map() },
    ).find((season): season is UniverseSeason => season.format === "groups")!;
    console.log(`${year}: ${phase.participants.length} clubes, ${new Set(phase.participants.map((p) => p.group)).size} grupos, ${phase.matches.length} jogos.`);
    rows.push({ external_phase_id: phase.id, competition_key: phase.competitionKey, edition_year: year, payload: phase, created_by: null, updated_at: new Date().toISOString() });
  }
  if (!apply) return;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { error } = await supabase.from("managed_phases").upsert(rows, { onConflict: "external_phase_id" });
  if (error) throw error;
}

main().catch((error) => { console.error(error); process.exit(1); });
