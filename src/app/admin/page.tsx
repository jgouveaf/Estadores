import { AdminClient } from "@/components/AdminClient";
import { SiteShell } from "@/components/SiteShell";
import { officialSources } from "@/data/sources";
import { loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function AdminPage() {
  const dataset = await loadUniverseDataset();
  const federations = [...new Set(dataset.clubs.map((c) => c.federationCode).filter(Boolean) as string[])].sort();
  const sortedClubs = [...dataset.clubs].sort((a, b) => a.canonicalName.localeCompare(b.canonicalName));
  const competitions = officialSources
    .filter((s) => s.kind !== "award")
    .map((s) => ({ key: s.key, name: s.name, federationCode: s.federationCode ?? null }));

  return (
    <SiteShell>
      <AdminClient clubs={sortedClubs} federations={federations} competitions={competitions} />
    </SiteShell>
  );
}
