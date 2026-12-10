import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { officialSources } from "../src/data/sources";
import { allocateInternationalFederationQuotas } from "../src/domain/competition/qualification";
import { INTERNATIONAL_SLOT_PLAN } from "../src/domain/competition/international";
import { parseCategoryAndYear } from "../src/lib/season-grouping";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

interface FederationCoefficient {
  federationCode: string;
  throughYear: number;
  coefficient: number;
  representativeCount: number;
  methodologyVersion: string;
}

function isTopDivision(season: UniverseSeason): boolean {
  const { category } = parseCategoryAndYear(season);
  return !/^Série\b/i.test(category) || /^Série\s+A\b/i.test(category);
}

function sqlText(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function main() {
  const root = process.cwd();
  const editionYear = Number.parseInt(process.argv[2] ?? "2027", 10);
  if (!Number.isInteger(editionYear) || editionYear < 1901 || editionYear > 2200) {
    throw new Error("Informe um ano de edição válido.");
  }
  const throughYear = editionYear - 1;
  const sourceFederations = [...new Set(
    officialSources
      .filter((source) => source.kind === "league" && source.federationCode)
      .map((source) => source.federationCode as string),
  )].sort();
  if (sourceFederations.length === 0) throw new Error("Nenhuma federação estadual configurada.");

  const coefficientRows = JSON.parse(
    await readFile(
      path.join(root, "data", "normalized", "coefficients", "federation-coefficients.json"),
      "utf8",
    ),
  ) as FederationCoefficient[];
  const performance = sourceFederations.map((federationCode) => {
    const latest = coefficientRows
      .filter((row) =>
        row.federationCode === federationCode
        && row.throughYear <= throughYear
        && row.methodologyVersion === "federation-coefficient-v1",
      )
      .sort((left, right) => right.throughYear - left.throughYear)[0];
    if (!latest) {
      throw new Error(`Sem coeficiente federativo até ${throughYear} para ${federationCode}.`);
    }
    return latest;
  });
  const quotas = allocateInternationalFederationQuotas(
    performance.map(({ federationCode, coefficient }) => ({ federationCode, coefficient })),
    editionYear,
  );

  const dataset = JSON.parse(
    await readFile(path.join(root, "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  for (const quota of quotas) {
    const source = officialSources.find((item) => item.federationCode === quota.federationCode);
    if (!source) throw new Error(`Fonte estadual ausente para ${quota.federationCode}.`);
    const season = dataset.seasons
      .filter((candidate) =>
        candidate.competitionKey === source.key
        && candidate.format !== "knockout"
        && parseCategoryAndYear(candidate).year === String(throughYear)
        && isTopDivision(candidate),
      )
      .sort((left, right) => right.participants.length - left.participants.length)[0];
    if (!season) throw new Error(`Classificação estadual ${throughYear} ausente para ${quota.federationCode}.`);
    const totalSlots = quota.directSlots
      + quota.preEstadoresSlots
      + quota.federationCupSlots
      + (quota.copaBronzeSlots ?? 0);
    if (totalSlots > season.participants.length) {
      throw new Error(
        `${quota.federationCode}: ${totalSlots} vagas excedem os ${season.participants.length} clubes da Série A.`,
      );
    }
  }

  const performanceByFederation = new Map(
    performance.map((row) => [row.federationCode, row]),
  );
  const proposal = {
    editionYear,
    methodologyVersion: "federation-quota-performance-v1",
    coefficientMethodologyVersion: "federation-coefficient-v1",
    coefficientThroughYear: throughYear,
    minimumSlotsPerFederation: 1,
    totals: {
      estadoresDirect: INTERNATIONAL_SLOT_PLAN.estadoresDirect,
      preEstadores: INTERNATIONAL_SLOT_PLAN.preEstadores,
      copaPrataDirect: INTERNATIONAL_SLOT_PLAN.copaPrataDirect,
      copaBronze: INTERNATIONAL_SLOT_PLAN.copaBronze,
    },
    quotas: quotas.map((quota) => ({
      ...quota,
      coefficient: performanceByFederation.get(quota.federationCode)?.coefficient,
    })),
  };

  const sourceNote = `Distribuição ${editionYear} por coeficiente federativo v1 até ${throughYear}; mínimo de 1 vaga por competição e federação.`;
  const values = proposal.quotas.map((quota) =>
    `(${sqlText(quota.federationCode)}, ${quota.directSlots}, ${quota.preEstadoresSlots}, ${quota.federationCupSlots}, ${quota.copaBronzeSlots ?? 0})`,
  );
  const codes = sourceFederations.map(sqlText).join(", ");
  const sql = [
    "begin;",
    "do $$ begin",
    `  if (select count(*) from public.federations where code in (${codes})) <> ${sourceFederations.length} then`,
    `    raise exception 'Federações incompletas para a distribuição ${editionYear}.';`,
    "  end if;",
    "end $$;",
    `with proposed (federation_code, direct_slots, pre_estadores_slots, federation_cup_slots, copa_bronze_slots) as (values\n  ${values.join(",\n  ")}\n)`,
    `insert into public.federation_qualification_quotas
      (edition_year, federation_id, direct_slots, pre_estadores_slots, federation_cup_slots, copa_bronze_slots, source_note)
     select ${editionYear}, federation.id, proposed.direct_slots, proposed.pre_estadores_slots,
       proposed.federation_cup_slots, proposed.copa_bronze_slots, ${sqlText(sourceNote)}
     from proposed
     join public.federations federation on federation.code = proposed.federation_code
     on conflict (edition_year, federation_id) do update
     set direct_slots = excluded.direct_slots,
         pre_estadores_slots = excluded.pre_estadores_slots,
         federation_cup_slots = excluded.federation_cup_slots,
         copa_bronze_slots = excluded.copa_bronze_slots,
         source_note = excluded.source_note,
         updated_at = now();`,
    "commit;",
  ].join("\n");

  const outputDirectory = path.join(root, "data", "validation");
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(
    path.join(outputDirectory, `federation-quota-proposal-${editionYear}.json`),
    JSON.stringify(proposal, null, 2),
    "utf8",
  );
  await writeFile(
    path.join(outputDirectory, `federation-quota-proposal-${editionYear}.sql`),
    sql,
    "utf8",
  );
  console.log(JSON.stringify({
    editionYear,
    federations: quotas.length,
    totals: proposal.totals,
    minimumSlotsPerFederation: proposal.minimumSlotsPerFederation,
    outputDirectory: path.join("data", "validation"),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
