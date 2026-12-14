import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import {
  materializeEdition,
  type Participant,
  type PlannedDivision,
} from "../src/domain/competition/season-plan";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

const apply = process.argv.includes("--apply");
const dataset = JSON.parse(
  execFileSync("git", ["show", "HEAD:data/normalized/universe.json"], {
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
  }),
) as UniverseDataset;

function sourceSeason(competitionKey: string, label: string): UniverseSeason | null {
  return dataset.seasons.find(
    (season) => season.competitionKey === competitionKey && season.label === label,
  ) ?? null;
}

function participantPool(seasons: readonly UniverseSeason[]): Map<string, Participant> {
  const pool = new Map<string, Participant>();
  for (const season of seasons) {
    for (const participant of season.participants) pool.set(participant.clubId, { ...participant, group: null });
  }
  return pool;
}

function expectedSecondDivision(
  previousA: UniverseSeason,
  previousB: UniverseSeason,
  currentA: UniverseSeason,
): Participant[] {
  const pool = participantPool([previousA, previousB, currentA]);
  const previousAIds = new Set(previousA.participants.map((participant) => participant.clubId));
  const previousBIds = new Set(previousB.participants.map((participant) => participant.clubId));
  const currentAIds = new Set(currentA.participants.map((participant) => participant.clubId));
  const promoted = new Set([...currentAIds].filter((clubId) => !previousAIds.has(clubId)));
  const relegated = [...previousAIds].filter((clubId) => !currentAIds.has(clubId));
  const ids = [
    ...[...previousBIds].filter((clubId) => !promoted.has(clubId) && !currentAIds.has(clubId)),
    ...relegated,
  ];
  return [...new Set(ids)].map((clubId) => pool.get(clubId)).filter((item): item is Participant => Boolean(item));
}

function buildSeason(options: {
  competitionKey: string;
  competitionName: string;
  federationCode: string;
  year: number;
  participants: Participant[];
  legs: "single" | "double";
  zones: UniverseSeason["zones"];
}): UniverseSeason {
  const division: PlannedDivision = {
    category: "Série B",
    participants: options.participants,
    promotedNames: [],
    relegatedNames: [],
    format: "league",
    legs: options.legs,
    groupCount: null,
    zones: options.zones,
    createKnockout: false,
    knockout: null,
    promotionCount: options.zones.first,
    relegationCount: 0,
    warnings: [],
  };
  return materializeEdition(
    {
      competitionKey: options.competitionKey,
      competitionName: options.competitionName,
      scope: "domestic",
      federationCode: options.federationCode,
    },
    { year: String(options.year), divisions: [division], warnings: [] },
    { simulate: false, strengths: new Map() },
  )[0];
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: managedRows, error } = await supabase
    .from("managed_phases")
    .select("external_phase_id,competition_key,edition_year,payload");
  if (error) throw error;
  const managed = (managedRows ?? []).map((row) => row.payload as UniverseSeason);
  const findManaged = (key: string, label: string) => managed.find(
    (season) => season.competitionKey === key && season.label === label,
  ) ?? null;

  const updates: Array<{
    external_phase_id: string;
    competition_key: string;
    edition_year: number;
    payload: UniverseSeason;
    created_by: null;
    updated_at: string;
  }> = [];

  // Mineirão 2026: reconstruct B from the real 2025 promotion/relegation membership.
  const mineA25 = sourceSeason("mineirao", "Série A - 2025")!;
  const mineB25 = sourceSeason("mineirao", "Série B - 2025")!;
  const mineA26 = sourceSeason("mineirao", "Série A - 2026")!;
  const mineParticipants = expectedSecondDivision(mineA25, mineB25, mineA26);
  const mineB26 = buildSeason({
    competitionKey: "mineirao",
    competitionName: "Mineirão",
    federationCode: "MG",
    year: 2026,
    participants: mineParticipants,
    legs: "double",
    zones: { first: 3, first2: 0, last: 20, last2: 0 },
  });
  updates.push({
    external_phase_id: "auto-mineirao-Série-B-2026",
    competition_key: "mineirao",
    edition_year: 2026,
    payload: mineB26,
    created_by: null,
    updated_at: new Date().toISOString(),
  });

  // Goianeirão 2026: Copa Fácil contains six Série A stubs with zero games in B.
  const goA25 = sourceSeason("goianeirao", "Série A - 2025")!;
  const goB25 = sourceSeason("goianeirao", "Série B - 2025")!;
  const goA26 = sourceSeason("goianeirao", "Série A - 2026")!;
  const goExpected26 = expectedSecondDivision(goA25, goB25, goA26);
  const goSourceB26 = sourceSeason("goianeirao", "Série B - 2026")!;
  const go26Ids = new Set(goExpected26.map((participant) => participant.clubId));
  const goB26: UniverseSeason = {
    ...goSourceB26,
    participants: goExpected26,
    matches: goSourceB26.matches.filter(
      (match) =>
        match.status === "played" &&
        go26Ids.has(match.homeClubId) &&
        go26Ids.has(match.awayClubId),
    ),
  };
  const usedRoundIds = new Set(goB26.matches.map((match) => match.roundId));
  goB26.rounds = goB26.rounds.filter((round) => usedRoundIds.has(round.id));
  updates.push({
    external_phase_id: goB26.id,
    competition_key: "goianeirao",
    edition_year: 2026,
    payload: goB26,
    created_by: null,
    updated_at: new Date().toISOString(),
  });

  // Goianeirão 2027: carry forward the corrected B and the confirmed A roster.
  const goA27 = findManaged("goianeirao", "Série A - 2027");
  if (!goA27) throw new Error("Série A 2027 do Goianeirão não encontrada.");
  const goExpected27 = expectedSecondDivision(goA26, goB26, goA27);
  const goB27 = buildSeason({
    competitionKey: "goianeirao",
    competitionName: "Goianeirão",
    federationCode: "GO",
    year: 2027,
    participants: goExpected27,
    legs: "single",
    zones: { first: 2, first2: 0, last: 20, last2: 0 },
  });
  updates.push({
    external_phase_id: "auto-goianeirao-Série-B-2027",
    competition_key: "goianeirao",
    edition_year: 2027,
    payload: goB27,
    created_by: null,
    updated_at: new Date().toISOString(),
  });

  for (const update of updates) {
    console.log(
      `${update.payload.label}: ${update.payload.participants.length} clubes, ${update.payload.matches.length} jogos, ` +
      `${update.payload.matches.filter((match) => match.status === "played").length} jogados`,
    );
    console.log(`  ${update.payload.participants.map((participant) => participant.name).join(", ")}`);
  }
  if (!apply) {
    console.log("Dry-run. Use --apply para gravar.");
    return;
  }
  const { error: upsertError } = await supabase
    .from("managed_phases")
    .upsert(updates, { onConflict: "external_phase_id" });
  if (upsertError) throw upsertError;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
