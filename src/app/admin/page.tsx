import { AdminClient } from "@/components/AdminClient";
import { SiteShell } from "@/components/SiteShell";
import { officialSources } from "@/data/sources";
import { loadUniverseDataset } from "@/lib/universe-data";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function AdminPage() {
  const dataset = await loadUniverseDataset();
  const federations = [...new Set(dataset.clubs.map((c) => c.federationCode).filter(Boolean) as string[])].sort();
  const sortedClubs = [...dataset.clubs].sort((a, b) => a.canonicalName.localeCompare(b.canonicalName));
  const competitions = officialSources
    .filter((s) => s.kind !== "award")
    .map((s) => ({ key: s.key, name: s.name, federationCode: s.federationCode ?? null }));
  const supabase = await createClient();
  const { data: quotaRows } = supabase
    ? await supabase
        .from("federation_qualification_quotas")
        .select("edition_year,direct_slots,pre_estadores_slots,federation_cup_slots,copa_bronze_slots,federations!inner(code)")
        .order("edition_year", { ascending: false })
    : { data: [] };
  const qualificationQuotas = (quotaRows ?? []).map((row) => ({
    editionYear: row.edition_year,
    federationCode: row.federations[0]?.code ?? "?",
    directSlots: row.direct_slots,
    playoffSlots: row.pre_estadores_slots,
    federationCupSlots: row.federation_cup_slots,
    copaBronzeSlots: row.copa_bronze_slots,
  }));

  return (
    <SiteShell>
      <AdminClient
        clubs={sortedClubs}
        federations={federations}
        competitions={competitions}
        qualificationQuotas={qualificationQuotas}
      />
    </SiteShell>
  );
}
