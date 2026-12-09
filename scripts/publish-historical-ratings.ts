import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

interface RatingRecord {
  clubId: string;
  year: number;
  historicalStrength: number | null;
  dynamicStrength: number | null;
  attackStrength: number | null;
  defenseStrength: number | null;
  competitiveLevel: number | null;
  uncertainty: number;
  confidence: "unknown" | "estimated" | "moderate" | "high";
  isEstimate: boolean;
  sources: string[];
  missingData: string[];
  methodologyVersion: string;
  updatedAt: string;
}

function sqlText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlNullableNumber(value: number | null): string {
  return value === null ? "null" : String(value);
}

async function main() {
  const root = process.cwd();
  const ratings = JSON.parse(
    await readFile(
      path.join(root, "data", "normalized", "historical-ratings", "ratings.json"),
      "utf8",
    ),
  ) as RatingRecord[];
  const coefficients = JSON.parse(
    await readFile(
      path.join(root, "data", "normalized", "coefficients", "federation-coefficients.json"),
      "utf8",
    ),
  ) as Array<{
    federationCode: string;
    throughYear: number;
    coefficient: number;
    representativeCount: number;
    windowSeasons: number;
    methodologyVersion: string;
  }>;

  const outputDir = path.join(root, "data", "validation");
  await mkdir(outputDir, { recursive: true });
  const statements: string[] = ["begin;", "create temporary table _rating_import (club_id uuid, year smallint);"];
  for (const rating of ratings) {
    if (rating.historicalStrength === null
      || rating.attackStrength === null
      || rating.defenseStrength === null
      || rating.competitiveLevel === null) {
      continue;
    }
    statements.push(
      `insert into public.historical_club_ratings
       (club_id,year,historical_strength,dynamic_strength,attack_strength,defense_strength,competitive_level,uncertainty,confidence,is_estimate,sources,missing_data,methodology_version,updated_at)
       select c.id,
              ${rating.year},
              ${rating.historicalStrength},
              ${sqlNullableNumber(rating.dynamicStrength ?? rating.historicalStrength)},
              ${rating.attackStrength},
              ${rating.defenseStrength},
              ${rating.competitiveLevel},
              ${rating.uncertainty},
              ${sqlText(rating.confidence)},
              ${rating.isEstimate},
              ${sqlText(JSON.stringify(rating.sources))}::jsonb,
              ${sqlText(JSON.stringify(rating.missingData))}::jsonb,
              ${sqlText(rating.methodologyVersion)},
              ${sqlText(rating.updatedAt)}::timestamptz
       from public.clubs c
       where c.slug=${sqlText(rating.clubId)}
       on conflict (club_id,year,methodology_version) do update
       set historical_strength=excluded.historical_strength,
           dynamic_strength=excluded.dynamic_strength,
           attack_strength=excluded.attack_strength,
           defense_strength=excluded.defense_strength,
           competitive_level=excluded.competitive_level,
           uncertainty=excluded.uncertainty,
           confidence=excluded.confidence,
           is_estimate=excluded.is_estimate,
           sources=excluded.sources,
           missing_data=excluded.missing_data,
           updated_at=excluded.updated_at;`,
    );
  }

  statements.push("commit;");
  await writeFile(
    path.join(outputDir, "historical-ratings.sql"),
    statements.join("\n"),
    "utf8",
  );

  const coefficientStatements = [
    "begin;",
    ...coefficients.map((record) =>
      `insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,${record.throughYear},${record.coefficient},${record.representativeCount},${record.windowSeasons},
              ${sqlText(record.methodologyVersion)},${sqlText(String(record.throughYear))}
       from public.federations f
       where f.code=${sqlText(record.federationCode)}
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();`,
    ),
    "commit;",
  ];
  await writeFile(
    path.join(outputDir, "federation-coefficients.sql"),
    coefficientStatements.join("\n"),
    "utf8",
  );
  console.log(JSON.stringify({
    ratingCandidates: ratings.filter((rating) =>
      rating.historicalStrength !== null
      && rating.attackStrength !== null
      && rating.defenseStrength !== null
      && rating.competitiveLevel !== null,
    ).length,
    coefficientRecords: coefficients.length,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
