import { readFile } from "node:fs/promises";
import path from "node:path";
import { officialSources } from "../src/data/sources";
import { computeSeasonStandings, type UniverseDataset, type UniverseSeason } from "../src/lib/universe-data";

let dataset: UniverseDataset;

function hasYear(season: UniverseSeason, year: number) {
  return new RegExp(`\\b${year}\\b`).test(season.label);
}

function targetClubIds(competitionKey: "estadores" | "repescagem", year: number) {
  const seasons = dataset.seasons.filter(
    (season) => season.competitionKey === competitionKey && hasYear(season, year),
  );
  const preferred = seasons.find((season) => season.format !== "knockout") ?? seasons[0];
  return new Set(preferred?.participants.map((participant) => participant.clubId) ?? []);
}

async function main() {
  dataset = JSON.parse(
    await readFile(path.join(process.cwd(), "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;

for (const targetYear of [2025, 2026]) {
  const estadores = targetClubIds("estadores", targetYear);
  const preEstadores = targetClubIds("repescagem", targetYear);
  const direct = new Set([...estadores].filter((clubId) => !preEstadores.has(clubId)));
  const advancedFromPre = new Set([...estadores].filter((clubId) => preEstadores.has(clubId)));
  console.log(`\n=== Vagas observadas em ${targetYear} ===`);

  for (const source of officialSources.filter((item) => item.kind === "league")) {
    const sourceYear = targetYear - 1;
    const domestic = dataset.seasons.filter(
      (season) => season.competitionKey === source.key && hasYear(season, sourceYear),
    );
    const phase = domestic.find((season) => season.format !== "knockout" && /série a/i.test(season.label))
      ?? domestic.find((season) => season.format !== "knockout")
      ?? domestic[0];
    const allParticipants = domestic.flatMap((season) => season.participants);
    const directClubs = new Set(allParticipants.filter((participant) => direct.has(participant.clubId)).map((participant) => participant.clubId));
    const preEstadoresClubs = new Set(allParticipants.filter((participant) => preEstadores.has(participant.clubId)).map((participant) => participant.clubId));

    const ranks: string[] = [];
    if (phase) {
      const groups = [...new Set(phase.participants.map((participant) => participant.group).filter(Boolean))] as string[];
      const scopes = groups.length > 0 ? groups : [null];
      for (const group of scopes) {
        for (const row of computeSeasonStandings(phase, group)) {
          const route = direct.has(row.clubId)
            ? "D"
            : advancedFromPre.has(row.clubId)
              ? "P→E"
              : preEstadores.has(row.clubId)
                ? "P"
                : null;
          if (route) ranks.push(`${route}:${group ? `${group}-` : ""}${row.position}:${row.name}`);
        }
      }
    }

    console.log(JSON.stringify({
      federation: source.federationCode,
      sourceYear,
      direct: directClubs.size,
      preEstadores: preEstadoresClubs.size,
      advancedFromPre: new Set(
        allParticipants.filter((participant) => advancedFromPre.has(participant.clubId)).map((participant) => participant.clubId),
      ).size,
      classificationEvidence: ranks,
    }));
  }
}
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
