import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { UniverseDataset } from "../src/lib/universe-data";

interface FederationCoefficient {
  federationCode: string;
  throughYear: number;
  coefficient: number;
  representativeCount: number;
  windowSeasons: number;
  methodologyVersion: string;
}

function parseYear(label: string): number | null {
  const match = label.match(/\b(20\d{2}|21\d{2})\b/);
  return match ? Number(match[1]) : null;
}

async function main() {
  const root = process.cwd();
  const dataset = JSON.parse(
    await readFile(path.join(root, "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  const records: FederationCoefficient[] = [];
  const federationCodes = [...new Set(
    dataset.clubs.map((club) => club.federationCode).filter(Boolean),
  )] as string[];

  for (const federationCode of federationCodes.sort()) {
    const pointsByYear = new Map<number, { points: number; representatives: number }>();
    for (const season of dataset.seasons) {
      if (season.format === "knockout") continue;
      const year = parseYear(season.label);
      if (!year) continue;
      const federationParticipants = season.participants.filter((participant) => {
        const club = dataset.clubs.find((candidate) => candidate.id === participant.clubId);
        return club?.federationCode === federationCode;
      });
      if (federationParticipants.length === 0) continue;
      const ids = new Set(federationParticipants.map((participant) => participant.teamExternalId));
      let wins = 0;
      let draws = 0;
      for (const match of season.matches) {
        if (match.status !== "played") continue;
        if (ids.has(match.homeTeamId)) {
          if ((match.homeScore ?? 0) > (match.awayScore ?? 0)) wins += 1;
          else if ((match.homeScore ?? 0) === (match.awayScore ?? 0)) draws += 1;
        }
        if (ids.has(match.awayTeamId)) {
          if ((match.awayScore ?? 0) > (match.homeScore ?? 0)) wins += 1;
          else if ((match.awayScore ?? 0) === (match.homeScore ?? 0)) draws += 1;
        }
      }
      const yearStat = pointsByYear.get(year) ?? { points: 0, representatives: 0 };
      yearStat.points += wins * 2 + draws;
      yearStat.representatives += federationParticipants.length;
      pointsByYear.set(year, yearStat);
    }

    const sortedYears = [...pointsByYear.keys()].sort((left, right) => left - right);
    for (const throughYear of sortedYears) {
      const index = sortedYears.indexOf(throughYear);
      const yearlyValues = sortedYears.slice(0, index + 1)
        .slice(-5)
        .map((year) => {
          const value = pointsByYear.get(year)!;
          return value.representatives > 0 ? value.points / value.representatives : 0;
        });
      const coefficient = yearlyValues.reduce((sum, value) => sum + value, 0) / yearlyValues.length;
      const representatives = pointsByYear.get(throughYear)?.representatives ?? 0;
      records.push({
        federationCode,
        throughYear,
        coefficient: Number(coefficient.toFixed(4)),
        representativeCount: representatives,
        windowSeasons: yearlyValues.length,
        methodologyVersion: "federation-coefficient-v1",
      });
    }
  }

  const outputDir = path.join(root, "data", "normalized", "coefficients");
  await mkdir(outputDir, { recursive: true });
  await writeFile(
    path.join(outputDir, "federation-coefficients.json"),
    JSON.stringify(records, null, 2),
    "utf8",
  );
  console.log(JSON.stringify({
    federations: federationCodes.length,
    records: records.length,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
