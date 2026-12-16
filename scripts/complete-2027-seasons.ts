import { execFileSync } from "node:child_process";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { deriveClubStrengths } from "../src/domain/competition/season-plan";
import { simulateBatchMatches, type ClubStrengthProfile } from "../src/domain/simulation/engine";
import type { UniverseDataset, UniverseMatch, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
process.loadEnvFile?.(path.join(process.cwd(), ".env.local"));

function isTarget(season: UniverseSeason): boolean {
  return season.format === "league"
    && /^Série\s+[ABC]\b/i.test(season.label)
    && season.label.includes("2027");
}

function reciprocalKey(match: UniverseMatch): string {
  return `${match.awayClubId}|${match.homeClubId}`;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const dataset = JSON.parse(
    execFileSync("git", ["show", "HEAD:data/normalized/universe.json"], {
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    }),
  ) as UniverseDataset;
  const [{ data: rows, error }, { data: overrides, error: overrideError }] = await Promise.all([
    supabase.from("managed_phases").select("external_phase_id,competition_key,edition_year,payload"),
    supabase.from("match_result_overrides").select(
      "external_match_id,status,home_score,away_score,home_penalties,away_penalties",
    ),
  ]);
  if (error) throw error;
  if (overrideError) throw overrideError;
  const managed = (rows ?? []).map((row) => row.payload as UniverseSeason);
  const strengths = deriveClubStrengths(dataset.clubs, [...dataset.seasons, ...managed]);
  const overrideById = new Map((overrides ?? []).map((override) => [override.external_match_id, override]));
  const protectedIds = new Set(
    (overrides ?? []).filter((override) => override.status !== "scheduled").map((override) => override.external_match_id),
  );
  const updates = [];
  const staleScheduledOverrideIds = new Set<string>();

  for (const row of rows ?? []) {
    const original = row.payload as UniverseSeason;
    if (!isTarget(original)) continue;
    for (const match of original.matches) {
      if (overrideById.get(match.id)?.status === "scheduled") staleScheduledOverrideIds.add(match.id);
    }
    let matches = original.matches.map((match) => {
      const override = overrideById.get(match.id);
      return override && protectedIds.has(match.id) ? {
        ...match,
        status: override.status,
        homeScore: override.home_score,
        awayScore: override.away_score,
        homePenalties: override.home_penalties,
        awayPenalties: override.away_penalties,
      } : match;
    });
    const scheduled = matches.filter((match) => match.status === "scheduled");
    if (scheduled.length === 0) continue;

    const playedByDirection = new Map(
      matches
        .filter((match) => match.status === "played")
        .map((match) => [`${match.homeClubId}|${match.awayClubId}`, match]),
    );
    const copied = new Set<string>();
    matches = matches.map((match) => {
      if (match.status !== "scheduled" || protectedIds.has(match.id)) return match;
      const firstLeg = playedByDirection.get(reciprocalKey(match));
      if (!firstLeg) return match;
      copied.add(match.id);
      return {
        ...match,
        status: "played" as const,
        homeScore: firstLeg.awayScore,
        awayScore: firstLeg.homeScore,
        homePenalties: firstLeg.awayPenalties,
        awayPenalties: firstLeg.homePenalties,
      };
    });

    const remaining = matches.filter(
      (match) => match.status === "scheduled" && !protectedIds.has(match.id),
    );
    if (remaining.length > 0) {
      const profiles = new Map<string, ClubStrengthProfile>();
      for (const participant of original.participants) {
        const strength = strengths.get(participant.clubId) ?? 55;
        profiles.set(participant.teamExternalId, {
          id: participant.teamExternalId,
          overallStrength: strength,
          attackStrength: Math.min(100, strength + 2),
          defenseStrength: Math.max(1, strength - 2),
        });
      }
      const results = simulateBatchMatches(
        remaining.map((match) => ({ id: match.id, homeId: match.homeTeamId, awayId: match.awayTeamId })),
        profiles,
        {
          seed: 2027 + [...original.competitionKey].reduce((sum, char) => sum + char.charCodeAt(0), 0),
          homeAdvantage: 0.12,
          randomness: 0.38,
          upsetFactor: 0.25,
          baseGoalsPerTeam: 1.28,
          allowPenalties: false,
        },
      );
      const resultById = new Map(results.map((result) => [result.matchId, result]));
      matches = matches.map((match) => {
        const result = resultById.get(match.id);
        return result ? {
          ...match,
          status: "played" as const,
          homeScore: result.homeScore,
          awayScore: result.awayScore,
          homePenalties: null,
          awayPenalties: null,
        } : match;
      });
    }

    const season = { ...original, matches };
    const stillScheduled = matches.filter((match) => match.status === "scheduled").length;
    if (stillScheduled > 0) throw new Error(`${original.competitionKey} ainda possui ${stillScheduled} jogos pendentes.`);
    console.log(
      `${original.competitionKey}\t${original.label}\t${scheduled.length} pendentes -> 0\t`
      + `${copied.size} espelhados, ${scheduled.length - copied.size} simulados`,
    );
    updates.push({
      external_phase_id: row.external_phase_id,
      competition_key: row.competition_key,
      edition_year: row.edition_year,
      payload: season,
      created_by: null,
      updated_at: new Date().toISOString(),
    });
  }

  console.log(
    `${updates.length} edição(ões) de 2027 a completar; ${staleScheduledOverrideIds.size} sobrescrita(s) vazia(s) a limpar.`
    + `${apply ? " Aplicando..." : " Dry-run."}`,
  );
  if (!apply) return;
  if (updates.length > 0) {
    const { error: upsertError } = await supabase.from("managed_phases").upsert(updates, { onConflict: "external_phase_id" });
    if (upsertError) throw upsertError;
  }
  const staleIds = [...staleScheduledOverrideIds];
  for (let index = 0; index < staleIds.length; index += 100) {
    const { error: deleteError } = await supabase
      .from("match_result_overrides")
      .delete()
      .in("external_match_id", staleIds.slice(index, index + 100));
    if (deleteError) throw deleteError;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
