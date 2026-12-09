import { CompetitionClient } from "@/components/CompetitionClient";
import { SiteShell } from "@/components/SiteShell";
import { officialSources } from "@/data/sources";
import { loadPersistedCompetitionState } from "@/lib/supabase/competition-state";
import { loadQualificationContext } from "@/lib/qualification-data";
import { loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function CopaDeBronzePage() {
  const source = officialSources.find((item) =>
    item.key === "copa-de-bronze" && item.kind === "international",
  );
  const dataset = await loadUniverseDataset();
  const sourceSeasons = dataset.seasons.filter(
    (season) => season.competitionKey === "copa-de-bronze",
  );
  const seasons = await loadPersistedCompetitionState(
    "copa-de-bronze",
    sourceSeasons,
  );
  const qualificationContext = await loadQualificationContext();

  return (
    <SiteShell>
      <CompetitionClient
        competitionName={source?.name ?? "Copa de Bronze"}
        federationCode={null}
        seasons={seasons}
        qualificationContext={qualificationContext}
      />
    </SiteShell>
  );
}
