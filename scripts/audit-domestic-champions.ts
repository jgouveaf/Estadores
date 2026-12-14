import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { computeDivisionStandings } from "../src/domain/competition/season-plan";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

const beforeLeagueConversion = JSON.parse(
  execFileSync("git", ["show", "65e7d23^:data/normalized/universe.json"], {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  }),
) as UniverseDataset;
const current = JSON.parse(readFileSync("data/normalized/universe.json", "utf8")) as UniverseDataset;

function yearOf(season: UniverseSeason): string | null {
  return season.label.match(/(?:19|20)\d{2}/)?.[0] ?? null;
}

function leagueChampion(season: UniverseSeason): string | null {
  return computeDivisionStandings(season, season.matches)[0]?.name ?? null;
}

function knockoutChampion(season: UniverseSeason): string | null {
  const played = season.matches.filter((match) => match.status === "played");
  if (played.length === 0) return null;
  const maxRound = Math.max(
    ...played.map((match) => season.rounds.find((round) => round.id === match.roundId)?.number ?? 0),
  );
  const finals = played.filter(
    (match) => (season.rounds.find((round) => round.id === match.roundId)?.number ?? 0) === maxRound,
  );
  if (finals.length === 0) return null;
  const totals = new Map<string, { goals: number; penalties: number; name: string }>();
  const participantByTeam = new Map(season.participants.map((participant) => [participant.teamExternalId, participant]));
  for (const match of finals) {
    for (const [teamId, goals, penalties] of [
      [match.homeTeamId, match.homeScore ?? 0, match.homePenalties ?? 0],
      [match.awayTeamId, match.awayScore ?? 0, match.awayPenalties ?? 0],
    ] as const) {
      const currentTotal = totals.get(teamId) ?? {
        goals: 0,
        penalties: 0,
        name: participantByTeam.get(teamId)?.name ?? teamId,
      };
      currentTotal.goals += goals;
      currentTotal.penalties += penalties;
      totals.set(teamId, currentTotal);
    }
  }
  return [...totals.values()].sort(
    (left, right) => right.goals - left.goals || right.penalties - left.penalties,
  )[0]?.name ?? null;
}

function sourceChampion(phases: UniverseSeason[]): string | null {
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

const sourceByEdition = new Map<string, UniverseSeason[]>();
for (const season of beforeLeagueConversion.seasons) {
  if (season.scope !== "domestic") continue;
  const year = yearOf(season);
  if (!year) continue;
  const key = `${season.competitionKey}:${year}`;
  sourceByEdition.set(key, [...(sourceByEdition.get(key) ?? []), season]);
}

async function main() {
  let liveSeasons: UniverseSeason[] = [];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (url && key) {
    const headers = { apikey: key, Authorization: `Bearer ${key}` };
    const [phaseResponse, overrideResponse] = await Promise.all([
      fetch(`${url}/rest/v1/managed_phases?select=payload`, { headers }),
      fetch(`${url}/rest/v1/match_result_overrides?select=external_match_id,status,home_score,away_score,home_penalties,away_penalties`, { headers }),
    ]);
    const rows = await phaseResponse.json() as Array<{ payload: UniverseSeason }>;
    const overrides = await overrideResponse.json() as Array<{
      external_match_id: string;
      status: UniverseSeason["matches"][number]["status"];
      home_score: number | null;
      away_score: number | null;
      home_penalties: number | null;
      away_penalties: number | null;
    }>;
    const byMatch = new Map(overrides.map((override) => [override.external_match_id, override]));
    liveSeasons = rows.map(({ payload }) => ({
      ...payload,
      matches: payload.matches.map((match) => {
        const override = byMatch.get(match.id);
        return override ? {
          ...match,
          status: override.status,
          homeScore: override.home_score,
          awayScore: override.away_score,
          homePenalties: override.home_penalties,
          awayPenalties: override.away_penalties,
        } : match;
      }),
    }));
  }

let mismatches = 0;
for (const [edition, phases] of [...sourceByEdition].sort()) {
  const [competitionKey, year] = edition.split(":");
  const source = sourceChampion(phases);
  if (!source) continue;
  const converted = liveSeasons.find(
    (season) =>
      season.competitionKey === competitionKey &&
      yearOf(season) === year &&
      season.format === "league" &&
      /série\s*a/i.test(season.label),
  ) ?? current.seasons.find(
    (season) =>
      season.competitionKey === competitionKey &&
      yearOf(season) === year &&
      season.format === "league" &&
      /série\s*a/i.test(season.label),
  );
  const currentChampion = converted ? leagueChampion(converted) : null;
  const status = source === currentChampion ? "OK" : "DIVERGE";
  if (status === "DIVERGE") mismatches += 1;
  console.log(`${status}\t${competitionKey}\t${year}\tCopa Fácil=${source}\tSite=${currentChampion ?? "ausente"}`);
}
console.log(`\nDivergências: ${mismatches}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
