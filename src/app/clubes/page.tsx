import { ClubsDirectoryClient } from "@/components/ClubsDirectoryClient";
import { SiteShell } from "@/components/SiteShell";
import { loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function ClubsPage() {
  const dataset = await loadUniverseDataset();
  const federations = [...new Set(dataset.clubs.map((c) => c.federationCode).filter(Boolean) as string[])].sort();
  const sortedClubs = [...dataset.clubs].sort((a, b) => a.canonicalName.localeCompare(b.canonicalName));

  return (
    <SiteShell>
      <ClubsDirectoryClient clubs={sortedClubs} federations={federations} />
    </SiteShell>
  );
}
