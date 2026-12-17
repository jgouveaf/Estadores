import { notFound } from "next/navigation";
import { CompetitionClient } from "@/components/CompetitionClient";
import { SiteShell } from "@/components/SiteShell";
import { isStateChampionship, officialSources } from "@/data/sources";
import { loadUniverseDataset } from "@/lib/universe-data";
import { loadPersistedCompetitionState } from "@/lib/supabase/competition-state";
import { loadQualificationContext } from "@/lib/qualification-data";

export const instant = false;

export default async function CompetitionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ season?: string }>;
}) {
  const { key: requestedKey } = await params;
  const key = requestedKey === "copa-de-prata"
    ? "copa-da-federacao"
    : requestedKey;
  const { season } = await searchParams;
  const source = officialSources.find((s) => s.key === key && s.kind !== "award");
  if (!source) notFound();

  const dataset = await loadUniverseDataset();
  const sourceSeasons = dataset.seasons.filter((s) =>
    s.competitionKey === key
    && (!isStateChampionship(key) || /^Série\s+[A-Z]\b.*\b(?:19|20)\d{2}\b/i.test(s.label)),
  );
  // State championships are decided by the league table; knockouts imported
  // from Copa Fácil must not appear as a second phase.
  const allowKnockout = !isStateChampionship(key);
  const seasons = await loadPersistedCompetitionState(key, sourceSeasons, {
    allowKnockout,
  });
  const qualificationContext = source.kind === "international"
    ? await loadQualificationContext()
    : null;

  return (
    <SiteShell>
      <CompetitionClient
        competitionName={source.name}
        federationCode={source.federationCode ?? null}
        seasons={seasons}
        initialSeasonId={season}
        qualificationContext={qualificationContext}
        allowKnockout={allowKnockout}
      />
    </SiteShell>
  );
}
