import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import {
  computeDivisionStandings,
  materializeEdition,
  type Participant,
  type PlannedDivision,
} from "../src/domain/competition/season-plan";
import type { UniverseDataset, UniverseMatch, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
const source = JSON.parse(
  execFileSync("git", ["show", "65e7d23^:data/normalized/universe.json"], {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  }),
) as UniverseDataset;

const SERIES_A: Record<number, readonly string[]> = {
  2025: [
    "rs-internacional", "rs-caxias", "rs-gremio", "rs-avenida", "rs-ypiranga",
    "rs-brasil-de-pelotas", "rs-monsoon-fc", "rs-juventude", "rs-inter-sm",
    "rs-sao-jose", "rs-novo-hamburgo", "rs-passo-fundo", "rs-bage", "rs-aimore",
  ],
  2026: [
    "rs-internacional", "rs-gremio", "rs-juventude", "rs-ypiranga", "rs-caxias",
    "rs-inter-sm", "rs-brasil-de-pelotas", "rs-sao-jose", "rs-guarany", "rs-avenida",
    "rs-monsoon-fc", "rs-novo-hamburgo", "rs-santa-cruz-rs", "rs-bage",
  ],
};

function sourcePhases(year: number): UniverseSeason[] {
  return source.seasons.filter(
    (season) => season.competitionKey === "gauchao" && season.label.includes(String(year)),
  );
}

function winnerOfFinal(season: UniverseSeason): string | null {
  const played = season.matches.filter((match) => match.status === "played");
  const roundNumber = (match: UniverseMatch) =>
    season.rounds.find((round) => round.id === match.roundId)?.number ?? 0;
  const finalRound = Math.max(...played.map(roundNumber));
  const finals = played.filter((match) => roundNumber(match) === finalRound);
  const totals = new Map<string, { goals: number; penalties: number }>();
  for (const match of finals) {
    for (const [clubId, goals, penalties] of [
      [match.homeClubId, match.homeScore ?? 0, match.homePenalties ?? 0],
      [match.awayClubId, match.awayScore ?? 0, match.awayPenalties ?? 0],
    ] as const) {
      const value = totals.get(clubId) ?? { goals: 0, penalties: 0 };
      value.goals += goals;
      value.penalties += penalties;
      totals.set(clubId, value);
    }
  }
  return [...totals].sort(
    ([, left], [, right]) => right.goals - left.goals || right.penalties - left.penalties,
  )[0]?.[0] ?? null;
}

function sourceOrder(year: number): string[] {
  const phases = sourcePhases(year);
  const groups = phases.find((season) => season.format === "groups");
  const knockout = phases.find((season) => season.format === "knockout");
  if (!groups || !knockout) throw new Error(`Fonte incompleta do Gauchão ${year}.`);
  const base = computeDivisionStandings(groups, groups.matches).map((row) => row.clubId);
  const baseRank = new Map(base.map((clubId, index) => [clubId, index]));
  const roundReached = new Map<string, number>();
  for (const match of knockout.matches.filter((item) => item.status === "played" || item.status === "bye")) {
    const round = knockout.rounds.find((item) => item.id === match.roundId)?.number ?? 0;
    roundReached.set(match.homeClubId, Math.max(roundReached.get(match.homeClubId) ?? 0, round));
    if (match.status !== "bye") {
      roundReached.set(match.awayClubId, Math.max(roundReached.get(match.awayClubId) ?? 0, round));
    }
  }
  const champion = winnerOfFinal(knockout);
  return [...base].sort((left, right) => {
    if (left === champion) return -1;
    if (right === champion) return 1;
    return (roundReached.get(right) ?? 0) - (roundReached.get(left) ?? 0)
      || (baseRank.get(left) ?? 999) - (baseRank.get(right) ?? 999);
  });
}

function hash(value: string): number {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function scoreToOrder(season: UniverseSeason, order: readonly string[]): UniverseSeason {
  const rank = new Map(order.map((clubId, index) => [clubId, index]));
  return {
    ...season,
    matches: season.matches.map((match) => {
      if (match.status === "bye") return match;
      const homeRank = rank.get(match.homeClubId);
      const awayRank = rank.get(match.awayClubId);
      if (homeRank === undefined || awayRank === undefined) return match;
      const homeWins = homeRank < awayRank;
      const goals = hash(`${match.id}:goals`) % 4 === 0 ? 2 : 1;
      return {
        ...match,
        status: "played",
        homeScore: homeWins ? goals : 0,
        awayScore: homeWins ? 0 : goals,
        homePenalties: null,
        awayPenalties: null,
      };
    }),
  };
}

function buildSeason(
  year: number,
  category: "Série A" | "Série B",
  participants: Participant[],
  order: readonly string[],
): UniverseSeason {
  const division: PlannedDivision = {
    category,
    participants,
    promotedNames: [],
    relegatedNames: [],
    format: "league",
    legs: "single",
    groupCount: null,
    zones: category === "Série A"
      ? { first: 0, first2: 0, last: 0, last2: 2 }
      : { first: 2, first2: 0, last: 20, last2: 0 },
    createKnockout: false,
    knockout: null,
    promotionCount: category === "Série B" ? 2 : 0,
    relegationCount: category === "Série A" ? 2 : 0,
    warnings: [],
  };
  const generated = materializeEdition(
    { competitionKey: "gauchao", competitionName: "Gauchão", scope: "domestic", federationCode: "RS" },
    { year: String(year), divisions: [division], warnings: [] },
    { simulate: false, strengths: new Map() },
  )[0];
  const scored = scoreToOrder(generated, order);
  const actual = computeDivisionStandings(scored, scored.matches).map((row) => row.clubId);
  if (actual.length !== order.length || order.some((clubId, index) => actual[index] !== clubId)) {
    throw new Error(`Não foi possível reproduzir a classificação da ${category} ${year}.`);
  }
  return scored;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const updates = [];

  for (const year of [2025, 2026]) {
    const phases = sourcePhases(year);
    const pool = new Map<string, Participant>();
    for (const phase of phases) {
      for (const participant of phase.participants) {
        pool.set(participant.clubId, { ...participant, group: null });
      }
    }
    const allOrder = sourceOrder(year);
    const aIds = new Set(SERIES_A[year]);
    const bIds = new Set([...pool.keys()].filter((clubId) => !aIds.has(clubId)));
    if (aIds.size !== 14 || bIds.size !== 13) throw new Error(`Divisões inválidas em ${year}.`);
    const aOrder = allOrder.filter((clubId) => aIds.has(clubId));
    const bOrder = allOrder.filter((clubId) => bIds.has(clubId));
    const a = buildSeason(year, "Série A", aOrder.map((clubId) => pool.get(clubId)!), aOrder);
    const b = buildSeason(year, "Série B", bOrder.map((clubId) => pool.get(clubId)!), bOrder);
    for (const season of [a, b]) {
      updates.push({
        external_phase_id: season.id,
        competition_key: season.competitionKey,
        edition_year: year,
        payload: season,
        created_by: null,
        updated_at: new Date().toISOString(),
      });
      const standings = computeDivisionStandings(season, season.matches);
      console.log(`${season.label}: ${season.participants.length} clubes; campeão ${standings[0]?.name}.`);
    }
  }

  if (!apply) {
    console.log("Dry-run. Use --apply para gravar.");
    return;
  }
  const { error } = await supabase.from("managed_phases").upsert(updates, { onConflict: "external_phase_id" });
  if (error) throw error;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
