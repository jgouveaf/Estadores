import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "csv-parse/sync";
import type { UniverseClub, UniverseDataset } from "../src/lib/universe-data";

interface RatingRecord {
  clubId: string;
  canonicalName: string;
  federationCode: string | null;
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
  evidence: {
    nationalMatches: number;
    stateMatches: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
  };
}

function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function parseYear(date: string): number | null {
  const slash = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) return Number(slash[3]);
  const iso = date.match(/^(\d{4})-/);
  return iso ? Number(iso[1]) : null;
}

async function main() {
  const now = new Date().toISOString();
  const root = process.cwd();
  const universe = JSON.parse(
    await readFile(path.join(root, "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  const nationalPath = path.join(root, "data", "raw", "brasileirao-dataset", "campeonato-brasileiro-full.csv");
  const nationalBuffer = await readFile(nationalPath);
  const nationalRows = parse(nationalBuffer, {
    columns: true,
    relax_column_count: true,
    bom: true,
  }) as Array<Record<string, string>>;

  const clubByNormalizedName = new Map<string, UniverseClub[]>();
  for (const club of universe.clubs) {
    const key = normalizeName(club.canonicalName);
    clubByNormalizedName.set(key, [...(clubByNormalizedName.get(key) ?? []), club]);
  }

  const evidenceByClubYear = new Map<string, {
    nationalMatches: number;
    stateMatches: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
  }>();

  function evidence(clubId: string, year: number) {
    const key = `${clubId}:${year}`;
    if (!evidenceByClubYear.has(key)) {
      evidenceByClubYear.set(key, {
        nationalMatches: 0,
        stateMatches: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
      });
    }
    return evidenceByClubYear.get(key)!;
  }

  for (const row of nationalRows) {
    const year = parseYear(row.data ?? "");
    if (!year) continue;
    for (const side of ["mandante", "visitante"] as const) {
      const name = row[side];
      if (!name) continue;
      const candidates = clubByNormalizedName.get(normalizeName(name)) ?? [];
      const candidate = candidates.find((club) => {
        const federation = club.federationCode?.toLowerCase();
        return federation ? row[`${side}_Estado`]?.toLowerCase() === federation : true;
      }) ?? candidates[0];
      if (!candidate) continue;
      const stat = evidence(candidate.id, year);
      stat.nationalMatches += 1;
      const isHome = side === "mandante";
      const goalsFor = Number(isHome ? row.mandante_Placar : row.visitante_Placar);
      const goalsAgainst = Number(isHome ? row.visitante_Placar : row.mandante_Placar);
      if (!Number.isFinite(goalsFor) || !Number.isFinite(goalsAgainst)) continue;
      stat.goalsFor += goalsFor;
      stat.goalsAgainst += goalsAgainst;
      if (goalsFor > goalsAgainst) stat.wins += 1;
      else if (goalsFor === goalsAgainst) stat.draws += 1;
      else stat.losses += 1;
    }
  }

  for (const season of universe.seasons) {
    const yearMatch = season.label.match(/\b(20\d{2}|21\d{2})\b/);
    if (!yearMatch) continue;
    const year = Number(yearMatch[1]);
    const participantByTeam = new Map(
      season.participants.map((participant) => [participant.teamExternalId, participant]),
    );
    for (const match of season.matches) {
      if (match.status !== "played") continue;
      for (const teamId of [match.homeTeamId, match.awayTeamId]) {
        const participant = participantByTeam.get(teamId);
        if (!participant) continue;
        const stat = evidence(participant.clubId, year);
        stat.stateMatches += 1;
      }
    }
  }

  const ratings: RatingRecord[] = [];
  for (const club of universe.clubs) {
    for (let year = 2000; year <= 2026; year += 1) {
      const stat = evidenceByClubYear.get(`${club.id}:${year}`);
      const sources: string[] = [];
      const missingData: string[] = [];
      let confidence: RatingRecord["confidence"] = "unknown";
      let uncertainty = 100;
      let historicalStrength: number | null = null;
      let attackStrength: number | null = null;
      let defenseStrength: number | null = null;
      let competitiveLevel: number | null = null;

      if (stat) {
        sources.push(
          "data/raw/brasileirao-dataset/campeonato-brasileiro-full.csv",
          "data/normalized/universe.json",
        );
        if (year >= 2003 && year <= 2024) sources.push("https://github.com/adaoduque/Brasileirao_Dataset");
        if (stat.nationalMatches > 0) sources.push("https://www.rsssfbrasil.com/historical.htm");
        const matches = stat.nationalMatches + stat.stateMatches;
        const wins = stat.wins;
        const draws = stat.draws;
        const losses = stat.losses;
        const played = wins + draws + losses;
        const pointsPerMatch = played > 0 ? (wins * 3 + draws) / played : 0;
        const goalRate = stat.nationalMatches > 0
          ? stat.goalsFor / Math.max(1, stat.nationalMatches)
          : 0;
        const concededRate = stat.nationalMatches > 0
          ? stat.goalsAgainst / Math.max(1, stat.nationalMatches)
          : 0;
        historicalStrength = matches > 0
          ? Math.max(1, Math.min(100, Math.round(25 + pointsPerMatch * 18 + goalRate * 8 - concededRate * 8)))
          : null;
        attackStrength = matches > 0
          ? Math.max(1, Math.min(100, Math.round(35 + goalRate * 20)))
          : null;
        defenseStrength = matches > 0
          ? Math.max(1, Math.min(100, Math.round(75 - concededRate * 20)))
          : null;
        competitiveLevel = stat.nationalMatches > 0 ? 1 : stat.stateMatches > 0 ? 2 : null;
        uncertainty = Math.max(8, Math.min(100, 55 - matches * 0.7));
        confidence = matches >= 25 ? "moderate" : "estimated";
      } else {
        missingData.push(
          "partidas nacionais",
          "partidas estaduais",
          "classificacoes",
          "copas",
          "ativacao",
        );
      }

      if (historicalStrength === null) {
        missingData.push("forca historica observada");
      }

      ratings.push({
        clubId: club.id,
        canonicalName: club.canonicalName,
        federationCode: club.federationCode,
        year,
        historicalStrength,
        dynamicStrength: null,
        attackStrength,
        defenseStrength,
        competitiveLevel,
        uncertainty,
        confidence,
        isEstimate: historicalStrength === null || confidence !== "moderate",
        sources,
        missingData,
        methodologyVersion: "historical-ratings-v1",
        updatedAt: now,
        evidence: stat ?? {
          nationalMatches: 0,
          stateMatches: 0,
          wins: 0,
          draws: 0,
          losses: 0,
          goalsFor: 0,
          goalsAgainst: 0,
        },
      });
    }
  }

  const datasetBuffer = await readFile(nationalPath);
  const report = {
    generatedAt: now,
    methodologyVersion: "historical-ratings-v1",
    clubCount: universe.clubs.length,
    yearRange: { start: 2000, end: 2026 },
    records: ratings.length,
    recordsWithEvidence: ratings.filter((record) =>
      record.evidence.nationalMatches > 0 || record.evidence.stateMatches > 0,
    ).length,
    recordsMissingEvidence: ratings.filter((record) =>
      record.evidence.nationalMatches === 0 && record.evidence.stateMatches === 0,
    ).length,
    sources: [
      {
        name: "Adaoduque Brasileiro Dataset",
        url: "https://github.com/adaoduque/Brasileirao_Dataset",
        coverage: "Campeonato Brasileiro 2003-2024",
        license: "Not declared by repository",
        sha256: sha256(datasetBuffer),
        files: ["campeonato-brasileiro-full.csv"],
      },
      {
        name: "RSSSF Brasil",
        url: "https://www.rsssfbrasil.com/historical.htm",
        coverage: "Histórico nacional e estadual; cobertura por clube não conhecida",
        license: "Not assessed automatically",
      },
    ],
    warnings: [
      "Absence of data is not converted to zero strength.",
      "State match counting includes the Universo Estadores migration and must be reviewed for duplicate season representations.",
      "The public GitHub dataset declares no license.",
      "Full 2000-2026 club coverage is incomplete.",
    ],
  };

  const outputDir = path.join(root, "data", "normalized", "historical-ratings");
  await mkdir(outputDir, { recursive: true });
  await writeFile(
    path.join(outputDir, "ratings.json"),
    JSON.stringify(ratings, null, 2),
    "utf8",
  );
  await writeFile(
    path.join(outputDir, "coverage-report.json"),
    JSON.stringify(report, null, 2),
    "utf8",
  );
  console.log(JSON.stringify({
    clubs: report.clubCount,
    records: report.records,
    withEvidence: report.recordsWithEvidence,
    missingEvidence: report.recordsMissingEvidence,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
