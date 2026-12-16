import { execFileSync } from "node:child_process";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { computeDivisionStandings } from "../src/domain/competition/season-plan";
import { isCompleteDoubleRoundRobin, mirrorLeagueSeason } from "../src/domain/competition/home-away";
import type { UniverseDataset, UniverseMatch, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

function isNationalSeries(season: UniverseSeason): boolean {
  return season.scope === "domestic" && season.format === "league" && /^Série\s+[ABC]\b/i.test(season.label.trim());
}

function withMatches(season: UniverseSeason, matches: UniverseMatch[] | undefined): UniverseSeason {
  return matches ? { ...season, matches } : season;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Credenciais administrativas do Supabase ausentes.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const dataset = JSON.parse(
    execFileSync("git", ["show", "HEAD:data/normalized/universe.json"], {
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    }),
  ) as UniverseDataset;

  const [{ data: managedRows, error: managedError }, stateDownload] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.storage.from("public-media").download("state/overrides.json"),
  ]);
  if (managedError) throw managedError;
  const hasPersistedState = Boolean(stateDownload.data);
  const state = stateDownload.data
    ? JSON.parse(await stateDownload.data.text()) as {
        customSeasons?: UniverseSeason[];
        matchOverrides?: Record<string, UniverseMatch[]>;
        ruleOverrides?: Record<string, unknown>;
        updatedAt?: string;
      }
    : {};

  const managed = (managedRows ?? []).map((row) => row.payload as UniverseSeason);
  const managedLabels = new Set(managed.map((season) => `${season.competitionKey}:${season.label}`));
  const effective = [
    ...managed,
    ...dataset.seasons.filter((season) => !managedLabels.has(`${season.competitionKey}:${season.label}`)),
  ];
  const updates: Array<{
    external_phase_id: string;
    competition_key: string;
    edition_year: number;
    payload: UniverseSeason;
    created_by: null;
    updated_at: string;
  }> = [];
  const matchOverrides = { ...(state.matchOverrides ?? {}) };
  const updatedSeasonById = new Map<string, UniverseSeason>();
  const nationalSeries = effective.filter(isNationalSeries);

  for (const original of nationalSeries) {
    const season = withMatches(original, matchOverrides[original.id]);
    if (isCompleteDoubleRoundRobin(season)) continue;
    const expectedNonBye = season.participants.length * (season.participants.length - 1);
    const originalNonBye = season.matches.filter((match) => match.status !== "bye").length;
    const wasRepeated = originalNonBye > expectedNonBye;
    const wasSingle = originalNonBye <= expectedNonBye / 2;
    const before = computeDivisionStandings(season, season.matches);
    const doubled = mirrorLeagueSeason(season);
    const after = computeDivisionStandings(doubled, doubled.matches);
    const sameOrder = before.every((row, index) => row.clubId === after[index]?.clubId);
    const exactDouble = !wasRepeated && !wasSingle ? true : before.every((row, index) => wasRepeated
      ? row.points === after[index]?.points * 2
        && row.played === after[index]?.played * 2
        && row.goalDifference === after[index]?.goalDifference * 2
      : after[index]?.points === row.points * 2
        && after[index]?.played === row.played * 2
        && after[index]?.goalDifference === row.goalDifference * 2,
    );
    if (!sameOrder || !exactDouble) throw new Error(`Classificação mudou em ${season.competitionKey} ${season.label}.`);
    const year = Number.parseInt(season.label.match(/(?:19|20)\d{2}/)?.[0] ?? "", 10);
    if (!Number.isFinite(year)) throw new Error(`Ano ausente em ${season.label}.`);
    updates.push({
      external_phase_id: season.id,
      competition_key: season.competitionKey,
      edition_year: year,
      payload: doubled,
      created_by: null,
      updated_at: new Date().toISOString(),
    });
    matchOverrides[season.id] = doubled.matches;
    updatedSeasonById.set(season.id, doubled);
    console.log(`${season.competitionKey}\t${season.label}\t${season.matches.length} -> ${doubled.matches.length} jogos`);
  }

  console.log(
    `${nationalSeries.length} Séries A/B/C auditadas; ${nationalSeries.length - updates.length} já em ida e volta; `
    + `${updates.length} para converter.${apply ? " Aplicando..." : " Dry-run."}`,
  );
  if (!apply || updates.length === 0) return;
  const { error: upsertError } = await supabase.from("managed_phases").upsert(updates, { onConflict: "external_phase_id" });
  if (upsertError) throw upsertError;

  const customSeasons = (state.customSeasons ?? []).map((season) => updatedSeasonById.get(season.id) ?? season);
  const nextState = {
    ...state,
    updatedAt: new Date().toISOString(),
    customSeasons,
    matchOverrides,
    ruleOverrides: state.ruleOverrides ?? {},
  };
  if (hasPersistedState) {
    const { error: storageError } = await supabase.storage
      .from("public-media")
      .upload("state/overrides.json", JSON.stringify(nextState), { upsert: true });
    if (storageError) throw storageError;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
