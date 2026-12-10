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
import { officialSources } from "../src/data/sources";
import type { UniverseClub, UniverseDataset } from "../src/lib/universe-data";

const YEAR = 2027;

interface FederationQuotaProposal {
  editionYear: number;
  methodologyVersion: string;
  quotas: Array<{
    federationCode: string;
    directSlots: number;
    preEstadoresSlots: number;
    federationCupSlots: number;
    copaBronzeSlots: number;
    coefficient: number;
  }>;
}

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
  const quotaProposal = JSON.parse(
    await readFile(
      path.join(process.cwd(), "data", "validation", `federation-quota-proposal-${YEAR}.json`),
      "utf8",
    ),
  ) as FederationQuotaProposal;
  const sourceFederations = [...new Set(
    officialSources
      .filter((source) => source.kind === "league" && source.federationCode)
      .map((source) => source.federationCode as string),
  )].sort();
  const quotaCodes = quotaProposal.quotas.map((quota) => quota.federationCode).sort();
  if (
    quotaProposal.editionYear !== YEAR
    || quotaProposal.quotas.length !== sourceFederations.length
    || new Set(quotaCodes).size !== quotaCodes.length
    || quotaCodes.some((code, index) => code !== sourceFederations[index])
  ) {
    throw new Error(`A proposta de cotas deve cobrir exatamente todas as federações de ${YEAR}.`);
  }

  const dataset = JSON.parse(
    await readFile(path.join(process.cwd(), "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  const activeClubs = dataset.clubs.filter((club) => Boolean(club.id));
  const strengths = deriveClubStrengths(activeClubs, dataset.seasons);

  const rankedByFederation = new Map<string, Array<{ club: UniverseClub; position: number }>>();
  for (const federationCode of sourceFederations) {
    const federationClubs = activeClubs.filter((club) => club.federationCode === federationCode);
    const rankedClubs = federationClubs
      .sort((left, right) =>
        (strengths.get(right.id) ?? 0) - (strengths.get(left.id) ?? 0)
        || left.canonicalName.localeCompare(right.canonicalName)
        || left.id.localeCompare(right.id),
      );
    if (rankedClubs.length === 0) {
      throw new Error(`Nenhum clube ativo encontrado para a federação ${federationCode}.`);
    }
    rankedByFederation.set(
      federationCode,
      rankedClubs.map((club, index) => ({ club, position: index + 1 })),
    );
  }

  const estadores: InternationalClubCandidate[] = [];
  const preEstadores: InternationalClubCandidate[] = [];
  const copaPrataDirect: InternationalClubCandidate[] = [];
  const copaBronze: InternationalClubCandidate[] = [];
  const quotaByFederation = new Map<string, FederationQuotaProposal["quotas"][number]>();
  const toCandidate = (
    federationCode: string,
    rankedClub: { club: UniverseClub; position: number },
  ) => candidateFromClub(
    rankedClub.club,
    rankedClub.position,
    federationCode,
    strengths.get(rankedClub.club.id) ?? 50,
  );

  for (const quota of quotaProposal.quotas) {
    const { federationCode, directSlots, preEstadoresSlots, federationCupSlots, copaBronzeSlots } = quota;
    if (
      [directSlots, preEstadoresSlots, federationCupSlots, copaBronzeSlots]
        .some((slots) => !Number.isInteger(slots) || slots < 1)
    ) {
      throw new Error(`${federationCode}: cada competição deve ter ao menos uma vaga inteira.`);
    }
    quotaByFederation.set(federationCode, quota);
    const ranked = rankedByFederation.get(federationCode) ?? [];
    const totalSlots = directSlots + preEstadoresSlots + federationCupSlots + copaBronzeSlots;
    if (totalSlots > ranked.length) {
      throw new Error(`${federationCode}: ${totalSlots} vagas excedem os ${ranked.length} clubes ativos.`);
    }

    estadores.push(...ranked.slice(0, directSlots).map((entry) => toCandidate(federationCode, entry)));
    preEstadores.push(...ranked.slice(directSlots, directSlots + preEstadoresSlots)
      .map((entry) => toCandidate(federationCode, entry)));
    copaPrataDirect.push(...ranked.slice(
      directSlots + preEstadoresSlots,
      directSlots + preEstadoresSlots + federationCupSlots,
    ).map((entry) => toCandidate(federationCode, entry)));
    copaBronze.push(...ranked.slice(
      directSlots + preEstadoresSlots + federationCupSlots,
      totalSlots,
    ).map((entry) => toCandidate(federationCode, entry)));
  }

  const orderByStrength = (left: InternationalClubCandidate, right: InternationalClubCandidate) =>
    (right.performanceScore ?? 0) - (left.performanceScore ?? 0)
    || left.federationCode.localeCompare(right.federationCode)
    || left.clubId.localeCompare(right.clubId);
  estadores.sort(orderByStrength);
  preEstadores.sort(orderByStrength);
  copaPrataDirect.sort(orderByStrength);
  copaBronze.sort(orderByStrength);

  const actualTotals = {
    estadores: estadores.length,
    preEstadores: preEstadores.length,
    copaPrata: copaPrataDirect.length,
    copaBronze: copaBronze.length,
  };
  if (
    actualTotals.estadores !== INTERNATIONAL_SLOT_PLAN.estadoresDirect
    || actualTotals.preEstadores !== INTERNATIONAL_SLOT_PLAN.preEstadores
    || actualTotals.copaPrata !== INTERNATIONAL_SLOT_PLAN.copaPrataDirect
    || actualTotals.copaBronze !== INTERNATIONAL_SLOT_PLAN.copaBronze
  ) {
    throw new Error(`Totais incompatíveis com o plano internacional: ${JSON.stringify(actualTotals)}.`);
  }

  const preToEstadores = preEstadores.slice(0, INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores);
  const preToPrata = preEstadores.slice(INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores);
  const estadoresFinal = [...estadores, ...preToEstadores];
  const copaPrataFinal = [...copaPrataDirect, ...preToPrata];
  const directIds = [...estadores, ...preEstadores, ...copaPrataDirect, ...copaBronze]
    .map((entry) => entry.clubId);
  if (new Set(directIds).size !== directIds.length) {
    throw new Error("A distribuição por federação produziu clube duplicado entre competições.");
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
    federationQuotas: [...quotaByFederation.values()],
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
    `do $$ begin
       if exists (
         select 1 from public.international_slot_proposals
         where edition_year = ${YEAR}
           and methodology_version = 'international-tier-2027-v1'
           and status <> 'draft'
       ) then
         raise exception 'A proposta 2027 já foi aprovada ou revisada; ela não será sobrescrita.';
       end if;
     end $$;`,
    `insert into public.international_slot_proposals
      (edition_year,status,methodology_version,distribution,validation_errors)
     values (${YEAR}, 'draft', 'international-tier-2027-v1',
       ${sqlJson(proposal)},
       '[]'::jsonb)
     on conflict (edition_year, methodology_version) do update
     set distribution = excluded.distribution,
         validation_errors = excluded.validation_errors
     where international_slot_proposals.status = 'draft';`,
    ...rows.map((row) =>
      `insert into public.managed_phases
        (external_phase_id,competition_key,edition_year,payload,updated_at)
       values (${sqlText(row.external_phase_id)},${sqlText(row.competition_key)},${YEAR},
         ${sqlJson(row.payload)},now())
       on conflict (external_phase_id) do nothing;`,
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
