import { notFound } from "next/navigation";
import { CompetitionClient } from "@/components/CompetitionClient";
import { SiteShell } from "@/components/SiteShell";
import { officialSources } from "@/data/sources";
import { loadUniverseDataset } from "@/lib/universe-data";
import { loadPersistedCompetitionState } from "@/lib/supabase/competition-state";

export const instant = false;

export default async function CompetitionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ season?: string }>;
}) {
  const { key } = await params;
  const { season } = await searchParams;
  const source = officialSources.find((s) => s.key === key && s.kind !== "award");
  if (!source) notFound();

  const dataset = await loadUniverseDataset();
  const sourceSeasons = dataset.seasons.filter((s) => s.competitionKey === key);
  const seasons = await loadPersistedCompetitionState(key, sourceSeasons);

  return (
    <SiteShell>
      <CompetitionClient
        competitionName={source.name}
        federationCode={source.federationCode ?? null}
        seasons={seasons}
        initialSeasonId={season}
      />
    </SiteShell>
  );
}
