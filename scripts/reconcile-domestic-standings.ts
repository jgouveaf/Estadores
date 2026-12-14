import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { computeDivisionStandings } from "../src/domain/competition/season-plan";
import type { UniverseDataset, UniverseMatch, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
const source = JSON.parse(
  execFileSync("git", ["show", "65e7d23^:data/normalized/universe.json"], {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  }),
) as UniverseDataset;

function yearOf(season: UniverseSeason): number | null {
  const year = Number.parseInt(season.label.match(/(?:19|20)\d{2}/)?.[0] ?? "", 10);
  return Number.isFinite(year) ? year : null;
}

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function finalWinner(knockout: UniverseSeason): string | null {
  const played = knockout.matches.filter((match) => match.status === "played");
  if (played.length === 0) return null;
  const roundOf = (match: UniverseMatch) =>
    knockout.rounds.find((round) => round.id === match.roundId)?.number ?? 0;
  const lastRound = Math.max(...played.map(roundOf));
  const finals = played.filter((match) => roundOf(match) === lastRound);
  const totals = new Map<string, { goals: number; penalties: number }>();
  for (const match of finals) {
    for (const [clubId, goals, penalties] of [
      [match.homeClubId, match.homeScore ?? 0, match.homePenalties ?? 0],
      [match.awayClubId, match.awayScore ?? 0, match.awayPenalties ?? 0],
    ] as const) {
      const total = totals.get(clubId) ?? { goals: 0, penalties: 0 };
      total.goals += goals;
      total.penalties += penalties;
      totals.set(clubId, total);
    }
  }
  return [...totals].sort(
    ([, left], [, right]) => right.goals - left.goals || right.penalties - left.penalties,
  )[0]?.[0] ?? null;
}

function sourceOrder(phases: UniverseSeason[]): string[] | null {
  const opening = phases.find(
    (season) => season.format !== "knockout" && /série\s*a/i.test(season.label),
  );
  if (!opening) return null;
  const base = computeDivisionStandings(opening, opening.matches).map((row) => row.clubId);
  const baseRank = new Map(base.map((clubId, index) => [clubId, index]));
  const finalLeague = phases.find(
    (season) => season !== opening && season.format === "league" && /fase\s+final/i.test(season.label),
  );
  if (finalLeague) {
    const finalists = computeDivisionStandings(finalLeague, finalLeague.matches).map((row) => row.clubId);
    const finalistIds = new Set(finalists);
    return [...finalists, ...base.filter((clubId) => !finalistIds.has(clubId))];
  }
  const knockout = phases.find((season) => season.format === "knockout");
  if (!knockout) return base;
  const roundReached = new Map<string, number>();
  for (const match of knockout.matches.filter((item) => item.status === "played" || item.status === "bye")) {
    const round = knockout.rounds.find((item) => item.id === match.roundId)?.number ?? 0;
    roundReached.set(match.homeClubId, Math.max(roundReached.get(match.homeClubId) ?? 0, round));
    if (match.status !== "bye") {
      roundReached.set(match.awayClubId, Math.max(roundReached.get(match.awayClubId) ?? 0, round));
    }
  }
  const champion = finalWinner(knockout);
  return [...base].sort((left, right) => {
    if (left === champion) return -1;
    if (right === champion) return 1;
    return (roundReached.get(right) ?? 0) - (roundReached.get(left) ?? 0)
      || (baseRank.get(left) ?? 999) - (baseRank.get(right) ?? 999);
  });
}

function scoreLeague(
  season: UniverseSeason,
  desiredOrder: readonly string[],
  protectedIds: ReadonlySet<string>,
  allowDraws: boolean,
): UniverseSeason {
  const rank = new Map(desiredOrder.map((clubId, index) => [clubId, index]));
  return {
    ...season,
    matches: season.matches.map((match) => {
      if (match.status === "bye" || protectedIds.has(match.id)) return match;
      const homeRank = rank.get(match.homeClubId);
      const awayRank = rank.get(match.awayClubId);
      if (homeRank === undefined || awayRank === undefined) return match;
      if (allowDraws && hash(match.id) % 7 === 0) {
        return { ...match, status: "played", homeScore: 1, awayScore: 1, homePenalties: null, awayPenalties: null };
      }
      const strongerAtHome = homeRank < awayRank;
      const twoGoals = hash(`${match.id}:score`) % 3 === 0;
      return {
        ...match,
        status: "played",
        homeScore: strongerAtHome ? (twoGoals ? 2 : 1) : 0,
        awayScore: strongerAtHome ? 0 : (twoGoals ? 2 : 1),
        homePenalties: null,
        awayPenalties: null,
      };
    }),
  };
}

function sameOrder(season: UniverseSeason, desired: readonly string[]): boolean {
  const actual = computeDivisionStandings(season, season.matches).map((row) => row.clubId);
  return desired.length === actual.length && desired.every((clubId, index) => actual[index] === clubId);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const [{ data: rows, error }, { data: overrides, error: overrideError }] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("match_result_overrides").select("external_match_id"),
  ]);
  if (error) throw error;
  if (overrideError) throw overrideError;
  const protectedIds = new Set((overrides ?? []).map((row) => row.external_match_id));
  const sourceByEdition = new Map<string, UniverseSeason[]>();
  for (const season of source.seasons) {
    if (season.scope !== "domestic") continue;
    const year = yearOf(season);
    if (!year) continue;
    const edition = `${season.competitionKey}:${year}`;
    sourceByEdition.set(edition, [...(sourceByEdition.get(edition) ?? []), season]);
  }

  const updates = [];
  for (const row of rows ?? []) {
    const season = row.payload as UniverseSeason;
    if (season.format !== "league" || !/série\s*a/i.test(season.label)) continue;
    const phases = sourceByEdition.get(`${row.competition_key}:${row.edition_year}`) ?? [];
    const opening = phases.find(
      (phase) => phase.format !== "knockout" && /série\s*a/i.test(phase.label),
    );
    // Native points-running editions already retain the real Copa Fácil table.
    if (!opening || (opening.format === "league" && phases.length === 1)) continue;
    const desired = sourceOrder(phases);
    if (!desired || desired.length !== season.participants.length) continue;
    if (sameOrder(season, desired)) continue;
    let reconciled = scoreLeague(season, desired, protectedIds, true);
    if (!sameOrder(reconciled, desired)) reconciled = scoreLeague(season, desired, protectedIds, false);
    const ok = sameOrder(reconciled, desired);
    console.log(`${ok ? "OK" : "FALHOU"}\t${row.competition_key}\t${row.edition_year}\t${desired.length} posições`);
    if (!ok) continue;
    updates.push({
      external_phase_id: row.external_phase_id,
      competition_key: row.competition_key,
      edition_year: row.edition_year,
      payload: reconciled,
      created_by: null,
      updated_at: new Date().toISOString(),
    });
  }
  console.log(`${updates.length} classificação(ões) completas a reconciliar.${apply ? " Aplicando..." : " Dry-run."}`);
  if (!apply || updates.length === 0) return;
  const { error: upsertError } = await supabase
    .from("managed_phases")
    .upsert(updates, { onConflict: "external_phase_id" });
  if (upsertError) throw upsertError;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
