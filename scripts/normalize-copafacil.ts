import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { officialSources } from "../src/data/sources";
import { calculateStandings } from "../src/domain/competition/standings";
import type { CompetitionRecord, Regulation } from "../src/domain/competition/types";
import {
  filterKnockoutParticipants,
  isExcludedCompetitionEdition,
  normalizeMineiraoSeriesBAsLeague,
} from "../src/lib/season-grouping";

interface RawMatch {
  dt?: { qt_g1?: number; qt_g2?: number; qt_p1?: number; qt_p2?: number };
  evt?: string;
  fs?: string;
  m_set?: string;
  st?: number;
  team1?: string;
  team2?: string;
  title?: string;
  pos_eli?: number;
  finished?: number;
}

interface RawTeam {
  name?: string;
  url?: string;
  g?: string;
  dt?: Record<string, { col?: number; dt?: string; g?: string; SH?: boolean }>;
}

interface RawPhase {
  title?: string;
  ptsEli?: boolean;
  double?: boolean;
  first?: number;
  first2?: number;
  last?: number;
  last2?: number;
  show_eli?: boolean;
  show_table?: boolean;
}

interface RawRound {
  fs?: string;
  title?: string;
  m?: number;
}

export interface NormalizedClub {
  id: string;
  federationCode: string | null;
  canonicalName: string;
  slug: string;
  badgeUrl: string | null;
  sourceKeys: string[];
  externalIds: Array<{ sourceKey: string; externalId: string }>;
}

export interface NormalizedSeason {
  id: string;
  competitionKey: string;
  competitionName: string;
  scope: "domestic" | "international";
  federationCode: string | null;
  label: string;
  divisionName: string | null;
  format: "league" | "groups" | "knockout";
  twoLegged: boolean;
  zones: {
    first: number;
    first2: number;
    last: number;
    last2: number;
  };
  participants: Array<{
    teamExternalId: string;
    clubId: string;
    name: string;
    group: string | null;
    badgeUrl: string | null;
  }>;
  rounds: Array<{
    id: string;
    name: string;
    number: number;
  }>;
  matches: Array<{
    id: string;
    roundId: string | null;
    roundName: string | null;
    group: string | null;
    homeTeamId: string;
    awayTeamId: string;
    homeClubId: string;
    awayClubId: string;
    homeScore: number | null;
    awayScore: number | null;
    homePenalties: number | null;
    awayPenalties: number | null;
    status: "played" | "scheduled" | "bye";
    title: string | null;
  }>;
}

interface ValidationEntry {
  competitionKey: string;
  seasonLabel: string;
  phaseTitle: string;
  participantsCount: number;
  matchesCount: number;
  playedCount: number;
  byesCount: number;
  standingsChecked: number;
  standingsMismatches: Array<{ team: string; field: string; expected: number; actual: number }>;
  status: "validated" | "knockout_or_no_table" | "mismatch";
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeNameKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parseDtStats(dtStr?: string): Record<string, number> | null {
  if (!dtStr) return null;
  const out: Record<string, number> = {};
  for (const part of dtStr.split("#")) {
    if (!part) continue;
    const [k, v] = part.split("=");
    if (k !== undefined && v !== undefined && !Number.isNaN(Number(v))) {
      out[k] = Number(v);
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

async function readJsonIfPresent<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "null") return null;
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

const DEFAULT_REGULATION: Regulation = {
  format: "league",
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: ["points", "wins", "goal_difference", "goals_for"],
  legs: "double",
  homeAdvantage: 0.1,
  penalties: false,
  extraTime: false,
  thirdPlace: false,
  awayGoals: false,
  zones: { qualificationDirect: 0, qualificationPlayoff: 0, promotion: 0, relegation: 0 },
};

async function main() {
  const rawBase = path.join(process.cwd(), "data", "raw", "copafacil");
  const normBase = path.join(process.cwd(), "data", "normalized");
  await mkdir(normBase, { recursive: true });

  const copafacilSources = officialSources.filter((s) => s.url.includes("copafacil.com"));

  // Map: `${federationCode || "INTL"}::${normalizedName}` -> NormalizedClub
  const clubRegistry = new Map<string, NormalizedClub>();
  const globalNameIndex = new Map<string, NormalizedClub[]>();
  const seasons: NormalizedSeason[] = [];
  const validationReport: ValidationEntry[] = [];
  const issues: Array<{ competitionKey: string; message: string; severity: "info" | "warning" | "error" }> = [];

  function registerClub(
    name: string,
    federationCode: string | null,
    badgeUrl: string | null,
    sourceKey: string,
    externalId: string,
  ): NormalizedClub {
    const cleanName = name.trim();
    const normName = normalizeNameKey(cleanName);

    // If international, try to find an unambiguous domestic club with the exact same normalized name
    if (!federationCode) {
      const candidates = globalNameIndex.get(normName) ?? [];
      if (candidates.length === 1) {
        const existing = candidates[0];
        if (!existing.sourceKeys.includes(sourceKey)) existing.sourceKeys.push(sourceKey);
        existing.externalIds.push({ sourceKey, externalId });
        if (!existing.badgeUrl && badgeUrl) existing.badgeUrl = badgeUrl;
        return existing;
      }
      if (candidates.length > 1) {
        issues.push({
          competitionKey: sourceKey,
          severity: "warning",
          message: `Clube homônimo "${cleanName}" aparece em múltiplas federações (${candidates.map((c) => c.federationCode).join(", ")}); mantido separado até revisão.`,
        });
      }
    }

    const scopeKey = `${federationCode ?? "INTL"}::${normName}`;
    const existing = clubRegistry.get(scopeKey);
    if (existing) {
      if (!existing.sourceKeys.includes(sourceKey)) existing.sourceKeys.push(sourceKey);
      existing.externalIds.push({ sourceKey, externalId });
      if (!existing.badgeUrl && badgeUrl) existing.badgeUrl = badgeUrl;
      return existing;
    }

    const club: NormalizedClub = {
      id: `${(federationCode ?? "intl").toLowerCase()}-${slugify(cleanName) || externalId}`,
      federationCode,
      canonicalName: cleanName,
      slug: `${(federationCode ?? "intl").toLowerCase()}-${slugify(cleanName) || externalId}`,
      badgeUrl,
      sourceKeys: [sourceKey],
      externalIds: [{ sourceKey, externalId }],
    };
    clubRegistry.set(scopeKey, club);
    if (federationCode) {
      const list = globalNameIndex.get(normName) ?? [];
      list.push(club);
      globalNameIndex.set(normName, list);
    }
    return club;
  }

  for (const source of copafacilSources) {
    const dir = path.join(rawBase, source.key);
    const info = await readJsonIfPresent<{ info?: { title?: string; sub_title?: string }; m_evt?: boolean }>(
      path.join(dir, "info.json"),
    );
    const mainMatches = (await readJsonIfPresent<Record<string, RawMatch>>(path.join(dir, "matchs.json"))) ?? {};

    // Collect units to process: either the main tournament or its subevents
    const units: Array<{
      unitId: string;
      unitDir: string;
      labelPrefix: string | null;
      matchesSubset: Record<string, RawMatch>;
    }> = [];

    const subEventIds = [...new Set(Object.values(mainMatches).map((m) => m.evt).filter(Boolean))] as string[];
    if (info?.m_evt && subEventIds.length > 0) {
      for (const subId of subEventIds) {
        const subDir = path.join(dir, "subevents", subId.replace(/[^a-zA-Z0-9_@-]/g, "_"));
        const subInfo = await readJsonIfPresent<{ info?: { sub_title?: string; title?: string } }>(
          path.join(subDir, "info.json"),
        );
        const filtered: Record<string, RawMatch> = {};
        for (const [mId, m] of Object.entries(mainMatches)) {
          if (m.evt === subId) filtered[mId] = m;
        }
        units.push({
          unitId: subId,
          unitDir: subDir,
          labelPrefix: subInfo?.info?.sub_title ?? subInfo?.info?.title ?? subId,
          matchesSubset: filtered,
        });
      }
    } else {
      units.push({
        unitId: source.key,
        unitDir: dir,
        labelPrefix: null,
        matchesSubset: mainMatches,
      });
    }

    for (const unit of units) {
      const teams = (await readJsonIfPresent<Record<string, RawTeam>>(path.join(unit.unitDir, "teams.json"))) ?? {};
      const phases = (await readJsonIfPresent<Record<string, RawPhase>>(path.join(unit.unitDir, "fs.json"))) ?? {};
      const rounds = (await readJsonIfPresent<Record<string, RawRound>>(path.join(unit.unitDir, "m_set.json"))) ?? {};

      for (const [phaseId, phase] of Object.entries(phases)) {
        const phaseTitle = phase.title?.trim() || "Fase Única";
        if (source.key === "paulisteirao" && phaseTitle.toLowerCase().includes("ultra paulist")) {
          continue;
        }
        const seasonLabel = unit.labelPrefix ? `${unit.labelPrefix} — ${phaseTitle}` : phaseTitle;
        if (isExcludedCompetitionEdition(source.key, seasonLabel)) continue;

        // Collect team IDs that actually appear in matches of this phase
        const activeTeamIdsInMatches = new Set<string>();
        for (const m of Object.values(unit.matchesSubset)) {
          if (m.fs !== phaseId) continue;
          if (m.team1) activeTeamIdsInMatches.add(m.team1);
          if (m.team2) activeTeamIdsInMatches.add(m.team2);
        }

        // Gather participants in this phase (ignore Copa Fácil SH: false stubs with no matches)
        const participants: NormalizedSeason["participants"] = [];
        const teamToClub = new Map<string, string>();
        for (const [teamId, team] of Object.entries(teams)) {
          const dtForPhase = team.dt?.[phaseId];
          if (!dtForPhase) continue;
          if (dtForPhase.SH === false && !activeTeamIdsInMatches.has(teamId)) continue;
          const club = registerClub(
            team.name || `Equipe ${teamId}`,
            source.kind === "league" ? (source.federationCode ?? null) : null,
            team.url ?? null,
            source.key,
            teamId,
          );
          teamToClub.set(teamId, club.id);
          participants.push({
            teamExternalId: teamId,
            clubId: club.id,
            name: club.canonicalName,
            group: dtForPhase.g ?? team.g ?? null,
            badgeUrl: club.badgeUrl,
          });
        }

        // Gather rounds for this phase
        const phaseRounds = Object.entries(rounds)
          .filter(([, r]) => r.fs === phaseId)
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([rId, r], idx) => ({
            id: rId,
            name: r.title?.trim() || `Rodada ${idx + 1}`,
            number: idx + 1,
          }));
        const roundNameMap = new Map(phaseRounds.map((r) => [r.id, r.name]));

        // Gather matches for this phase
        const phaseMatches: NormalizedSeason["matches"] = [];
        let byesCount = 0;
        let playedCount = 0;

        for (const [matchId, m] of Object.entries(unit.matchesSubset)) {
          if (m.fs !== phaseId) continue;
          if (!m.team1 || !m.team2) continue;

          // Ensure teams exist in registry even if dt[phaseId] was missing
          for (const tid of [m.team1, m.team2]) {
            if (!teamToClub.has(tid) && teams[tid]) {
              const club = registerClub(
                teams[tid].name || `Equipe ${tid}`,
                source.kind === "league" ? (source.federationCode ?? null) : null,
                teams[tid].url ?? null,
                source.key,
                tid,
              );
              teamToClub.set(tid, club.id);
              participants.push({
                teamExternalId: tid,
                clubId: club.id,
                name: club.canonicalName,
                group: teams[tid].g ?? null,
                badgeUrl: club.badgeUrl,
              });
            }
          }

          const isBye = m.team1 === m.team2;
          const isPlayed = !isBye && m.st === 3;
          if (isBye) byesCount += 1;
          if (isPlayed) playedCount += 1;

          const homeClubId = teamToClub.get(m.team1) ?? m.team1;
          const awayClubId = teamToClub.get(m.team2) ?? m.team2;
          const teamGroup = teams[m.team1]?.dt?.[phaseId]?.g ?? teams[m.team1]?.g ?? null;

          phaseMatches.push({
            id: matchId,
            roundId: m.m_set ?? null,
            roundName: m.m_set ? (roundNameMap.get(m.m_set) ?? null) : null,
            group: teamGroup,
            homeTeamId: m.team1,
            awayTeamId: m.team2,
            homeClubId,
            awayClubId,
            homeScore: isPlayed ? (m.dt?.qt_g1 ?? 0) : null,
            awayScore: isPlayed ? (m.dt?.qt_g2 ?? 0) : null,
            homePenalties: m.dt?.qt_p1 ?? null,
            awayPenalties: m.dt?.qt_p2 ?? null,
            status: isBye ? "bye" : isPlayed ? "played" : "scheduled",
            title: m.title ?? null,
          });
        }

        const hasGroups = participants.some((p) => p.group !== null);
        const format: NormalizedSeason["format"] = !phase.ptsEli
          ? "knockout"
          : hasGroups
            ? "groups"
            : "league";
        const phaseParticipants = format === "knockout"
          ? filterKnockoutParticipants(participants, activeTeamIdsInMatches)
          : participants;

        const normalizedSeason = normalizeMineiraoSeriesBAsLeague({
          id: `${source.key}::${unit.unitId}::${phaseId}`,
          competitionKey: source.key,
          competitionName: source.name,
          scope: source.kind === "league" ? "domestic" : "international",
          federationCode: source.federationCode ?? null,
          label: seasonLabel,
          divisionName: phaseTitle.includes("-") ? phaseTitle.split("-")[0].trim() : null,
          format,
          twoLegged: Boolean(phase.double),
          zones: {
            first: phase.first ?? 0,
            first2: phase.first2 ?? 0,
            last: phase.last ?? 0,
            last2: phase.last2 ?? 0,
          },
          participants: phaseParticipants,
          rounds: phaseRounds,
          matches: phaseMatches,
        });
        seasons.push(normalizedSeason);

        // Validate standings for league phases (non-grouped) against Copa Fácil's precomputed dt string
        if (normalizedSeason.format === "league" && normalizedSeason.participants.length > 0) {
          const participantIds = normalizedSeason.participants.map((p) => p.teamExternalId);
          const records: CompetitionRecord[] = normalizedSeason.matches
            .filter((m) => m.status === "played" || m.status === "bye")
            .map((m) =>
              m.status === "bye"
                ? { id: m.id, participantId: m.homeTeamId, status: "bye" as const }
                : {
                    id: m.id,
                    homeId: m.homeTeamId,
                    awayId: m.awayTeamId,
                    homeScore: m.homeScore ?? 0,
                    awayScore: m.awayScore ?? 0,
                    status: "played" as const,
                  },
            );

          const computed = calculateStandings(participantIds, records, DEFAULT_REGULATION);
          const computedMap = new Map(computed.map((r) => [r.participantId, r]));
          const mismatches: ValidationEntry["standingsMismatches"] = [];
          let checked = 0;

          for (const p of normalizedSeason.participants) {
            const rawDt = parseDtStats(teams[p.teamExternalId]?.dt?.[phaseId]?.dt);
            const row = computedMap.get(p.teamExternalId);
            if (!rawDt || !row) continue;
            checked += 1;
            const checks: Array<[string, number | undefined, number]> = [
              ["points", rawDt["0"], row.points],
              ["played", rawDt["1"], row.played],
              ["wins", rawDt["2"], row.wins],
              ["draws", rawDt["3"], row.draws],
              ["losses", rawDt["4"], row.losses],
              ["goalsFor", rawDt["5"], row.goalsFor],
              ["goalsAgainst", rawDt["6"], row.goalsAgainst],
              ["goalDifference", rawDt["7"], row.goalDifference],
            ];
            for (const [field, expected, actual] of checks) {
              if (expected !== undefined && expected !== actual) {
                mismatches.push({ team: p.name, field, expected, actual });
              }
            }
          }

          validationReport.push({
            competitionKey: source.key,
            seasonLabel,
            phaseTitle,
            participantsCount: normalizedSeason.participants.length,
            matchesCount: normalizedSeason.matches.length,
            playedCount,
            byesCount,
            standingsChecked: checked,
            standingsMismatches: mismatches,
            status: mismatches.length === 0 ? "validated" : "mismatch",
          });
        } else {
          validationReport.push({
            competitionKey: source.key,
            seasonLabel,
            phaseTitle,
            participantsCount: normalizedSeason.participants.length,
            matchesCount: normalizedSeason.matches.length,
            playedCount,
            byesCount,
            standingsChecked: 0,
            standingsMismatches: [],
            status: "knockout_or_no_table",
          });
        }
      }
    }
  }

  const clubs = [...clubRegistry.values()];
  await writeFile(
    path.join(normBase, "universe.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), clubs, seasons }, null, 2),
    "utf8",
  );

  const validatedCount = validationReport.filter((v) => v.status === "validated").length;
  const mismatchCount = validationReport.filter((v) => v.status === "mismatch").length;
  const report = {
    generatedAt: new Date().toISOString(),
    totals: {
      clubs: clubs.length,
      seasonsOrPhases: seasons.length,
      matches: seasons.reduce((acc, s) => acc + s.matches.length, 0),
      validatedLeaguePhases: validatedCount,
      mismatchedLeaguePhases: mismatchCount,
      issues: issues.length,
    },
    issues,
    phases: validationReport,
  };
  await writeFile(path.join(normBase, "migration-report.json"), JSON.stringify(report, null, 2), "utf8");

  console.log("Normalização e validação concluídas:");
  console.log(JSON.stringify(report.totals, null, 2));
  if (mismatchCount > 0) {
    console.log("Divergências encontradas:");
    for (const v of validationReport.filter((x) => x.status === "mismatch")) {
      console.log(`- [${v.competitionKey}] ${v.seasonLabel}:`, v.standingsMismatches.slice(0, 3));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
