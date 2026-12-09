import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import {
  deriveClubStrengths,
  materializeEdition,
  type PlannedEdition,
} from "../src/domain/competition/season-plan";
import {
  INTERNATIONAL_SLOT_PLAN,
  validateFinalInternationalTotals,
  type InternationalClubCandidate,
} from "../src/domain/competition/international";
import type { UniverseClub, UniverseDataset } from "../src/lib/universe-data";
import type { FederationStandingClub } from "../src/domain/competition/qualification";

const YEAR = 2027;

function sqlText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlJson(value: unknown): string {
  return `convert_from(decode('${Buffer.from(JSON.stringify(value), "utf8").toString("base64")}', 'base64'), 'UTF8')::jsonb`;
}

function candidateFromClub(
  club: UniverseClub,
  position: number,
  federationCode: string,
  strength: number,
): InternationalClubCandidate {
  return {
    clubId: club.id,
    federationCode,
    divisionLevel: 1,
    position,
    active: club.id.length > 0,
    performanceScore: strength,
  };
}

async function main() {
  const dataset = JSON.parse(
    await readFile(path.join(process.cwd(), "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  const activeClubs = dataset.clubs.filter((club) => Boolean(club.id));
  const strengths = deriveClubStrengths(activeClubs, dataset.seasons);

  const standings: FederationStandingClub[] = [];
  for (const federationCode of [...new Set(activeClubs.map((club) => club.federationCode).filter(Boolean))] as string[]) {
    const federationClubs = activeClubs.filter((club) => club.federationCode === federationCode);
    const positions = new Map<string, number>();
    federationClubs
      .sort((left, right) =>
        (strengths.get(right.id) ?? 0) - (strengths.get(left.id) ?? 0)
        || left.canonicalName.localeCompare(right.canonicalName),
      )
      .forEach((club, index) => positions.set(club.id, index + 1));
    federationClubs
      .sort((left, right) =>
        (positions.get(left.id) ?? 999) - (positions.get(right.id) ?? 999),
      )
      .forEach((club) => {
        standings.push({
          federationCode,
          year: YEAR - 1,
          clubId: club.id,
          name: club.canonicalName,
          badgeUrl: club.badgeUrl,
        });
      });
  }

  const used = new Set<string>();
  const estadores: InternationalClubCandidate[] = [];
  const preEstadores: InternationalClubCandidate[] = [];
  const copaPrataDirect: InternationalClubCandidate[] = [];

  const rankedPool = [...standings]
    .map((row, index) => ({ row, index }))
    .sort((left, right) =>
      (strengths.get(right.row.clubId) ?? 0) - (strengths.get(left.row.clubId) ?? 0)
      || left.row.federationCode.localeCompare(right.row.federationCode)
      || left.row.clubId.localeCompare(right.row.clubId),
    );

  for (const { row } of rankedPool) {
    if (estadores.length >= INTERNATIONAL_SLOT_PLAN.estadoresDirect) break;
    if (used.has(row.clubId)) continue;
    const club = activeClubs.find((item) => item.id === row.clubId);
    if (!club) continue;
    const position = rankedPool.findIndex((item) => item.row.clubId === row.clubId) + 1;
    const candidate = candidateFromClub(
      club,
      position,
      row.federationCode,
      strengths.get(club.id) ?? 50,
    );
    estadores.push(candidate);
    used.add(candidate.clubId);
  }

  for (const { row } of rankedPool) {
    if (preEstadores.length >= INTERNATIONAL_SLOT_PLAN.preEstadores) break;
    if (used.has(row.clubId)) continue;
    const club = activeClubs.find((item) => item.id === row.clubId);
    if (!club) continue;
    const candidate = candidateFromClub(
      club,
      rankedPool.findIndex((item) => item.row.clubId === row.clubId) + 1,
      row.federationCode,
      strengths.get(club.id) ?? 50,
    );
    preEstadores.push(candidate);
    used.add(candidate.clubId);
  }

  for (const { row } of rankedPool) {
    if (copaPrataDirect.length >= INTERNATIONAL_SLOT_PLAN.copaPrataDirect) break;
    if (used.has(row.clubId)) continue;
    const club = activeClubs.find((item) => item.id === row.clubId);
    if (!club) continue;
    const candidate = candidateFromClub(
      club,
      rankedPool.findIndex((item) => item.row.clubId === row.clubId) + 1,
      row.federationCode,
      strengths.get(club.id) ?? 50,
    );
    copaPrataDirect.push(candidate);
    used.add(candidate.clubId);
  }

  const preToEstadores = preEstadores.slice(0, INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores);
  const preToPrata = preEstadores.slice(INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores);
  const estadoresFinal = [...estadores, ...preToEstadores];
  const copaPrataFinal = [...copaPrataDirect, ...preToPrata];

  const copaBronze: InternationalClubCandidate[] = [];
  for (const { row } of rankedPool) {
    if (copaBronze.length >= INTERNATIONAL_SLOT_PLAN.copaBronzeTotal) break;
    if (used.has(row.clubId)) continue;
    const club = activeClubs.find((item) => item.id === row.clubId);
    if (!club) continue;
    copaBronze.push(candidateFromClub(
      club,
      rankedPool.findIndex((item) => item.row.clubId === row.clubId) + 1,
      row.federationCode,
      strengths.get(club.id) ?? 50,
    ));
    used.add(club.id);
  }

  if (copaBronze.length !== INTERNATIONAL_SLOT_PLAN.copaBronzeTotal) {
    throw new Error(`Copa de Bronze proposal incomplete: ${copaBronze.length}/32`);
  }

  validateFinalInternationalTotals(estadoresFinal, copaPrataFinal, copaBronze);

  const participants = (candidates: readonly InternationalClubCandidate[]) =>
    candidates.map((candidate) => {
      const club = activeClubs.find((item) => item.id === candidate.clubId);
      return {
        teamExternalId: candidate.clubId,
        clubId: candidate.clubId,
        name: club?.canonicalName ?? candidate.clubId,
        group: null,
        badgeUrl: club?.badgeUrl ?? null,
      };
    });

  const prataParticipants = participants(copaPrataFinal);
  const bronzeParticipants = participants(copaBronze);

  const plannedPrata: PlannedEdition = {
    year: String(YEAR),
    warnings: [],
    divisions: [{
      category: "Edição Principal",
      participants: prataParticipants,
      promotedNames: [],
      relegatedNames: [],
      format: "groups",
      legs: "single",
      groupCount: 12,
      zones: { first: 4, first2: 0, last: 0, last2: 0 },
      createKnockout: true,
      knockout: { twoLegged: true, qualifiersPerGroup: 2, leagueQualifiers: 32 },
      promotionCount: 0,
      relegationCount: 0,
      warnings: [],
    }],
  };

  const plannedBronze: PlannedEdition = {
    year: String(YEAR),
    warnings: [],
    divisions: [{
      category: "Edição Principal",
      participants: bronzeParticipants,
      promotedNames: [],
      relegatedNames: [],
      format: "groups",
      legs: "single",
      groupCount: 8,
      zones: { first: 2, first2: 0, last: 0, last2: 0 },
      createKnockout: true,
      knockout: { twoLegged: true, qualifiersPerGroup: 2, leagueQualifiers: 16 },
      promotionCount: 0,
      relegationCount: 0,
      warnings: [],
    }],
  };

  const prataPhase = materializeEdition(
    {
      competitionKey: "copa-da-federacao",
      competitionName: "Copa de Prata",
      scope: "international",
      federationCode: null,
    },
    plannedPrata,
    { simulate: false, strengths },
  ).find((season) => season.format === "groups");

  const bronzePhase = materializeEdition(
    {
      competitionKey: "copa-de-bronze",
      competitionName: "Copa de Bronze",
      scope: "international",
      federationCode: null,
    },
    plannedBronze,
    { simulate: false, strengths },
  ).find((season) => season.format === "groups");

  if (!prataPhase || !bronzePhase) {
    throw new Error("Não foi possível materializar as fases de grupos.");
  }

  const proposal = {
    methodologyVersion: "international-tier-2027-v1",
    year: YEAR,
    direct: {
      estadores: estadores.map((entry) => entry.clubId),
      preEstadores: preEstadores.map((entry) => entry.clubId),
      copaPrataDirect: copaPrataDirect.map((entry) => entry.clubId),
      copaBronze: copaBronze.map((entry) => entry.clubId),
    },
    preDestinations: {
      estadores: preToEstadores.map((entry) => entry.clubId),
      copaPrata: preToPrata.map((entry) => entry.clubId),
    },
    finals: {
      estadores: estadoresFinal.map((entry) => entry.clubId),
      copaPrata: copaPrataFinal.map((entry) => entry.clubId),
      copaBronze: copaBronze.map((entry) => entry.clubId),
    },
  };

  await mkdir(path.join(process.cwd(), "data", "validation"), { recursive: true });
  await writeFile(
    path.join(process.cwd(), "data", "validation", "international-slot-proposal-2027.json"),
    JSON.stringify(proposal, null, 2),
    "utf8",
  );

  const rows = [
    {
      external_phase_id: prataPhase.id,
      competition_key: prataPhase.competitionKey,
      edition_year: YEAR,
      payload: prataPhase,
      updated_at: new Date().toISOString(),
    },
    {
      external_phase_id: bronzePhase.id,
      competition_key: bronzePhase.competitionKey,
      edition_year: YEAR,
      payload: bronzePhase,
      updated_at: new Date().toISOString(),
    },
  ];

  const sql = [
    "begin;",
    `insert into public.international_slot_proposals
      (edition_year,status,methodology_version,distribution,validation_errors)
     values (${YEAR}, 'draft', 'international-tier-2027-v1',
       ${sqlJson(proposal)},
       '[]'::jsonb)
     on conflict (edition_year, methodology_version) do update
     set distribution = excluded.distribution,
         validation_errors = excluded.validation_errors,
         status = 'draft',
         approved_at = null,
         approved_by = null;`,
    ...rows.map((row) =>
      `insert into public.managed_phases
        (external_phase_id,competition_key,edition_year,payload,updated_at)
       values (${sqlText(row.external_phase_id)},${sqlText(row.competition_key)},${YEAR},
         ${sqlJson(row.payload)},now())
       on conflict (external_phase_id) do update
       set competition_key=excluded.competition_key,
           edition_year=excluded.edition_year,
           payload=excluded.payload,
           updated_at=now();`,
    ),
    "commit;",
  ].join("\n");

  await writeFile(
    path.join(process.cwd(), "data", "validation", "international-tier-2027.sql"),
    sql,
    "utf8",
  );
  console.log(JSON.stringify({
    estadoresDirect: estadores.length,
    estadoresFinal: estadoresFinal.length,
    preEstadores: preEstadores.length,
    copaPrataDirect: copaPrataDirect.length,
    copaPrataFinal: copaPrataFinal.length,
    copaBronze: copaBronze.length,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
