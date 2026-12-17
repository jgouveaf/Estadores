import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { UniverseDataset } from "../src/lib/universe-data";

const YEARS = [2025, 2026, 2027] as const;
const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

interface Proposal {
  direct: {
    estadores: string[];
    preEstadores: string[];
    copaPrataDirect: string[];
    copaBronze: string[];
  };
}

async function main() {
  const [dataset, proposal] = await Promise.all([
    readFile(path.join(process.cwd(), "data", "normalized", "universe.json"), "utf8")
      .then((value) => JSON.parse(value) as UniverseDataset),
    readFile(path.join(process.cwd(), "data", "validation", "international-slot-proposal-2027.json"), "utf8")
      .then((value) => JSON.parse(value) as Proposal),
  ]);
  const federationByClub = new Map(dataset.clubs.map((club) => [club.id, club.federationCode]));
  const distribution = new Map<string, { direct: number; pre: number; prata: number; bronze: number }>();
  const add = (clubIds: readonly string[], field: "direct" | "pre" | "prata" | "bronze") => {
    for (const clubId of clubIds) {
      const federation = federationByClub.get(clubId) ?? clubId.match(/^([a-z]{2})-/)?.[1]?.toUpperCase();
      if (!federation) throw new Error(`Federação desconhecida para ${clubId}.`);
      const row = distribution.get(federation) ?? { direct: 0, pre: 0, prata: 0, bronze: 0 };
      row[field] += 1;
      distribution.set(federation, row);
    }
  };
  add(proposal.direct.estadores, "direct");
  add(proposal.direct.preEstadores, "pre");
  add(proposal.direct.copaPrataDirect, "prata");
  add(proposal.direct.copaBronze, "bronze");
  // O RS possui 14 clubes na Série A e dois rebaixados: no máximo 12 podem
  // receber vagas. Transfere uma vaga de Prata excedente para SP, mantendo a
  // proporção entre as federações maiores e a mesma regra em todos os anos.
  const rs = distribution.get("RS");
  const sp = distribution.get("SP");
  if (rs && sp && rs.direct + rs.pre + rs.prata + rs.bronze > 12) {
    rs.prata -= 1;
    sp.prata += 1;
  }

  const totals = [...distribution.values()].reduce(
    (sum, row) => ({
      direct: sum.direct + row.direct,
      pre: sum.pre + row.pre,
      prata: sum.prata + row.prata,
      bronze: sum.bronze + row.bronze,
    }),
    { direct: 0, pre: 0, prata: 0, bronze: 0 },
  );
  if (totals.direct !== 37 || totals.pre !== 32 || totals.prata !== 35 || totals.bronze !== 32) {
    throw new Error(`Totais inválidos: ${JSON.stringify(totals)}.`);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: federations, error: federationError } = await supabase.from("federations").select("id,code");
  if (federationError) throw federationError;
  const rows = (federations ?? [])
    .filter((federation) => federation.code !== "INTL")
    .flatMap((federation) => {
      const quota = distribution.get(federation.code) ?? { direct: 0, pre: 0, prata: 0, bronze: 0 };
      return YEARS.map((year) => ({
        federation_id: federation.id,
        edition_year: year,
        direct_slots: quota.direct,
        pre_estadores_slots: quota.pre,
        federation_cup_slots: quota.prata,
        copa_bronze_slots: quota.bronze,
        source_note: "Plano proporcional fixo validado: 37 Estadores, 32 Pré, 35 Prata e 32 Bronze",
        updated_at: new Date().toISOString(),
      }));
    });
  for (const row of rows.sort((left, right) => {
    const leftCode = federations?.find((item) => item.id === left.federation_id)?.code ?? "";
    const rightCode = federations?.find((item) => item.id === right.federation_id)?.code ?? "";
    return leftCode.localeCompare(rightCode);
  })) {
    const code = federations?.find((item) => item.id === row.federation_id)?.code;
    if (row.edition_year === YEARS[0]) {
      console.log(`${code}: ${row.direct_slots}/${row.pre_estadores_slots}/${row.federation_cup_slots}/${row.copa_bronze_slots}`);
    }
  }
  console.log(`Totais: ${totals.direct}/${totals.pre}/${totals.prata}/${totals.bronze}.`);
  if (!apply) {
    console.log("Dry-run. Use --apply para gravar.");
    return;
  }
  for (const row of rows) {
    const { error } = await supabase
      .from("federation_qualification_quotas")
      .update(row)
      .eq("federation_id", row.federation_id)
      .eq("edition_year", row.edition_year);
    if (error) throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
