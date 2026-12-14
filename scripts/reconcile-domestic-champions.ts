import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { computeDivisionStandings } from "../src/domain/competition/season-plan";
import type { UniverseDataset, UniverseMatch, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
const sourceDataset = JSON.parse(
  execFileSync("git", ["show", "65e7d23^:data/normalized/universe.json"], {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  }),
) as UniverseDataset;

function yearOf(season: UniverseSeason): number | null {
  const year = Number.parseInt(season.label.match(/(?:19|20)\d{2}/)?.[0] ?? "", 10);
  return Number.isFinite(year) ? year : null;
}

function leagueChampion(season: UniverseSeason): { clubId: string; name: string } | null {
  const row = computeDivisionStandings(season, season.matches)[0];
  return row ? { clubId: row.clubId, name: row.name } : null;
}

function knockoutChampion(season: UniverseSeason): { clubId: string; name: string } | null {
  const played = season.matches.filter((match) => match.status === "played");
  if (played.length === 0) return null;
  const maxRound = Math.max(
    ...played.map((match) => season.rounds.find((round) => round.id === match.roundId)?.number ?? 0),
  );
  const finals = played.filter(
    (match) => (season.rounds.find((round) => round.id === match.roundId)?.number ?? 0) === maxRound,
  );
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
  const winner = [...totals].sort(
    ([, left], [, right]) => right.goals - left.goals || right.penalties - left.penalties,
  )[0]?.[0];
  const participant = season.participants.find((item) => item.clubId === winner);
  return participant ? { clubId: participant.clubId, name: participant.name } : null;
}

function sourceChampion(phases: UniverseSeason[]) {
  const knockout = phases.find((season) => season.format === "knockout");
  if (knockout) return knockoutChampion(knockout);
  const finalLeague = phases.find(
    (season) => season.format === "league" && /fase\s+final/i.test(season.label),
  );
  if (finalLeague) return leagueChampion(finalLeague);
  const topLeague = phases.find(
    (season) => season.format !== "knockout" && /série\s*a/i.test(season.label),
  );
  return topLeague ? leagueChampion(topLeague) : null;
}

function makeTargetWin(match: UniverseMatch, targetClubId: string): UniverseMatch {
  if (match.homeClubId === targetClubId) {
    return {
      ...match,
      status: "played",
      homeScore: (match.awayScore ?? 0) + 1,
      homePenalties: null,
      awayPenalties: null,
    };
  }
  return {
    ...match,
    status: "played",
    awayScore: (match.homeScore ?? 0) + 1,
    homePenalties: null,
    awayPenalties: null,
  };
}

function reconcile(
  season: UniverseSeason,
  targetClubId: string,
  protectedMatchIds: ReadonlySet<string>,
): { season: UniverseSeason; changed: number; champion: string | null } {
  let matches = [...season.matches];
  const candidates = matches
    .filter(
      (match) =>
        match.status === "played" &&
        !protectedMatchIds.has(match.id) &&
        (match.homeClubId === targetClubId || match.awayClubId === targetClubId),
    )
    .filter((match) => {
      const targetScore = match.homeClubId === targetClubId ? match.homeScore : match.awayScore;
      const opponentScore = match.homeClubId === targetClubId ? match.awayScore : match.homeScore;
      return (targetScore ?? 0) <= (opponentScore ?? 0);
    })
    .sort((left, right) => {
      const margin = (match: UniverseMatch) => {
        const target = match.homeClubId === targetClubId ? match.homeScore : match.awayScore;
        const opponent = match.homeClubId === targetClubId ? match.awayScore : match.homeScore;
        return (opponent ?? 0) - (target ?? 0);
      };
      return margin(left) - margin(right);
    });

  let changed = 0;
  for (const candidate of candidates) {
    const current = computeDivisionStandings({ ...season, matches }, matches)[0];
    if (current?.clubId === targetClubId) break;
    matches = matches.map((match) =>
      match.id === candidate.id ? makeTargetWin(match, targetClubId) : match,
    );
    changed += 1;
  }
  const updated = { ...season, matches };
  return { season: updated, changed, champion: leagueChampion(updated)?.name ?? null };
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const [{ data: rows, error: rowError }, { data: overrides, error: overrideError }] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("match_result_overrides").select("external_match_id"),
  ]);
  if (rowError) throw rowError;
  if (overrideError) throw overrideError;
  const protectedIds = new Set((overrides ?? []).map((row) => row.external_match_id));

  const sourceByEdition = new Map<string, UniverseSeason[]>();
  for (const season of sourceDataset.seasons) {
    if (season.scope !== "domestic") continue;
    const year = yearOf(season);
    if (!year) continue;
    const edition = `${season.competitionKey}:${year}`;
    sourceByEdition.set(edition, [...(sourceByEdition.get(edition) ?? []), season]);
  }

  const updates: Array<{
    external_phase_id: string;
    competition_key: string;
    edition_year: number;
    payload: UniverseSeason;
    created_by: null;
    updated_at: string;
  }> = [];
  for (const row of rows ?? []) {
    const season = row.payload as UniverseSeason;
    if (season.format !== "league" || !/série\s*a/i.test(season.label)) continue;
    const source = sourceChampion(sourceByEdition.get(`${row.competition_key}:${row.edition_year}`) ?? []);
    if (!source || !season.participants.some((participant) => participant.clubId === source.clubId)) continue;
    const before = leagueChampion(season);
    if (before?.clubId === source.clubId) continue;
    const result = reconcile(season, source.clubId, protectedIds);
    if (result.champion !== source.name) {
      console.error(`FALHOU ${row.competition_key} ${row.edition_year}: esperado ${source.name}, obtido ${result.champion}`);
      continue;
    }
    console.log(`${row.competition_key} ${row.edition_year}: ${before?.name} -> ${source.name} (${result.changed} jogos ajustados)`);
    updates.push({
      external_phase_id: row.external_phase_id,
      competition_key: row.competition_key,
      edition_year: row.edition_year,
      payload: result.season,
      created_by: null,
      updated_at: new Date().toISOString(),
    });
  }

  console.log(`\n${updates.length} edição(ões) a corrigir.${apply ? " Aplicando..." : " Dry-run."}`);
  if (!apply || updates.length === 0) return;
  const { error } = await supabase.from("managed_phases").upsert(updates, { onConflict: "external_phase_id" });
  if (error) throw error;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
