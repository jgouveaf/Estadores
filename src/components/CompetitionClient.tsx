"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ClubBadge } from "@/components/ClubBadge";
import { KnockoutBracket } from "@/components/KnockoutBracket";
import { createSeededKnockoutOpening, selectGroupQualifiers } from "@/domain/competition/group-to-knockout";
import { nextEditionYear } from "@/domain/competition/edition-cycle";
import { advanceCompletedKnockout, matchRequiresPenalties, normalizeKnockoutPenalties } from "@/domain/competition/knockout-progression";
import { createSeededRng } from "@/domain/competition/scheduler";
import { championForPhase } from "@/domain/competition/automatic-transition";
import { calculateStandings } from "@/domain/competition/standings";
import { matchBelongsToSelectedRound } from "@/domain/competition/round-filter";
import {
  buildDivisionSnapshot,
  deriveClubStrengths,
  materializeEdition,
  planHistoricalChain,
  planNextEdition,
  type DivisionSnapshot,
  type EditionContext,
  type Participant,
  type PlannedDivision,
} from "@/domain/competition/season-plan";
import {
  selectInternationalEntries,
  internationalReadiness,
  targetForCompetitionKey,
  type InternationalTarget,
} from "@/domain/competition/qualification";
import type { QualificationContext } from "@/lib/qualification-data";
import type { CompetitionRecord, Regulation } from "@/domain/competition/types";
import { simulateBatchMatches, simulatePenalties, type ClubStrengthProfile } from "@/domain/simulation/engine";
import { groupSeasonsByCategoryAndYear, parseCategoryAndYear } from "@/lib/season-grouping";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { UniverseClub, UniverseMatch, UniverseSeason } from "@/lib/universe-data";

interface ChangeLogEntry {
  id: string;
  at: string;
  description: string;
  phaseId: string;
  previousMatches: UniverseMatch[];
}

interface QualificationSlotRule {
  id: string;
  fromPos: number;
  toPos: number;
  destination: string;
  color: string;
}

const BASE_REGULATION: Regulation = {
  format: "league",
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: ["points", "wins", "goal_difference", "goals_for"],
  legs: "double",
  homeAdvantage: 0.12,
  penalties: false,
  extraTime: false,
  thirdPlace: false,
  awayGoals: false,
  zones: { qualificationDirect: 0, qualificationPlayoff: 0, promotion: 0, relegation: 0 },
};

const DESTINATION_OPTIONS = [
  "Estadores (Direto)",
  "Pré-Estadores",
  "Copa de Prata",
  "Copa de Bronze",
  "Série A (Acesso)",
  "Série B (Rebaixamento)",
  "Série C (Rebaixamento)",
  "Copa dos Campeões",
];

/**
 * A division promotes clubs only when there is a division above it. The top
 * division of a state pyramid classifies to the international competitions
 * instead, so the first zone must never be labelled "Acesso" there.
 */
function isTopDivisionSeason(phase: UniverseSeason): boolean {
  if (phase.scope === "international") return true;
  if (/^Série\s+A\b/i.test(phase.label.trim())) return true;
  return !/\bSérie\s+[B-Z]\b/i.test(phase.label);
}

function buildInitialSlotRules(
  phase: UniverseSeason,
  hasMultipleDivisions = false,
  isTopDivision = isTopDivisionSeason(phase),
): QualificationSlotRule[] {
  const rules: QualificationSlotRule[] = [];
  const total = phase.participants.length;
  const relegated = hasMultipleDivisions ? Math.max(0, phase.zones.last2) : 0;
  const qualificationLimit = Math.max(0, total - relegated);
  const extendedZones = phase.zones as typeof phase.zones & {
    federationCup?: number;
    copaBronze?: number;
  };
  if (phase.zones.first > 0 && qualificationLimit > 0) {
    const isGroups = phase.format === "groups";
    rules.push({
      id: "rule-direct",
      fromPos: 1,
      toPos: Math.min(phase.zones.first, qualificationLimit),
      destination: isGroups
        ? "Classificado (Mata-Mata)"
        : isTopDivision
          ? "Estadores (Direto)"
          : "Acesso",
      color: "var(--zone-direct)",
    });
  }
  if (phase.zones.first2 > 0 && phase.zones.first < qualificationLimit) {
    rules.push({
      id: "rule-playoff",
      fromPos: phase.zones.first + 1,
      toPos: Math.min(phase.zones.first + phase.zones.first2, qualificationLimit),
      destination: isTopDivision ? "Pré-Estadores" : "Acesso",
      color: "var(--zone-playoff)",
    });
  }
  let nextInternationalPosition = phase.zones.first + phase.zones.first2 + 1;
  if (isTopDivision && (extendedZones.federationCup ?? 0) > 0 && nextInternationalPosition <= qualificationLimit) {
    const slots = Math.min(
      extendedZones.federationCup ?? 0,
      qualificationLimit - nextInternationalPosition + 1,
    );
    rules.push({
      id: "rule-prata",
      fromPos: nextInternationalPosition,
      toPos: nextInternationalPosition + slots - 1,
      destination: "Copa de Prata",
      color: "var(--zone-silver)",
    });
    nextInternationalPosition += slots;
  }
  if (isTopDivision && (extendedZones.copaBronze ?? 0) > 0 && nextInternationalPosition <= qualificationLimit) {
    const slots = Math.min(
      extendedZones.copaBronze ?? 0,
      qualificationLimit - nextInternationalPosition + 1,
    );
    rules.push({
      id: "rule-bronze",
      fromPos: nextInternationalPosition,
      toPos: nextInternationalPosition + slots - 1,
      destination: "Copa de Bronze",
      color: "#cd7f32",
    });
  }
  if (relegated > 0 && total >= relegated) {
    rules.push({
      id: "rule-rel",
      fromPos: total - relegated + 1,
      toPos: total,
      destination: "Rebaixamento",
      color: "var(--zone-relegation)",
    });
  }
  // A club may qualify internationally and still be relegated. The table has
  // one marker per row, so merge overlapping rules instead of silently hiding
  // the later one.
  const perPosition = Array.from({ length: total }, (_, index) => {
    const position = index + 1;
    const matches = rules.filter((rule) => position >= rule.fromPos && position <= rule.toPos);
    return {
      position,
      destination: matches.map((rule) => rule.destination).join(" + "),
      color: matches.length > 1 ? "var(--gold)" : (matches[0]?.color ?? "transparent"),
    };
  }).filter((entry) => entry.destination);
  const merged: QualificationSlotRule[] = [];
  for (const entry of perPosition) {
    const previous = merged.at(-1);
    if (
      previous &&
      previous.toPos === entry.position - 1 &&
      previous.destination === entry.destination &&
      previous.color === entry.color
    ) {
      previous.toPos = entry.position;
    } else {
      merged.push({
        id: `rule-auto-${entry.position}`,
        fromPos: entry.position,
        toPos: entry.position,
        destination: entry.destination,
        color: entry.color,
      });
    }
  }
  return merged;
}

export function CompetitionClient({
  competitionName,
  federationCode,
  seasons: initialSeasons,
  initialSeasonId,
  qualificationContext,
  allowKnockout = true,
}: {
  competitionName: string;
  federationCode: string | null;
  seasons: UniverseSeason[];
  initialSeasonId?: string;
  qualificationContext?: QualificationContext | null;
  allowKnockout?: boolean;
}) {
  const [seasonsList, setSeasonsList] = useState<UniverseSeason[]>(initialSeasons);
  const { categories, byCategory } = useMemo(
    () => groupSeasonsByCategoryAndYear(seasonsList),
    [seasonsList],
  );
  const initialParsed = useMemo(() => {
    const found = initialSeasons.find((s) => s.id === initialSeasonId) ?? initialSeasons[0];
    return found ? parseCategoryAndYear(found) : { category: categories[0] ?? "", year: "" };
  }, [initialSeasons, initialSeasonId, categories]);

  const [selectedCategory, setSelectedCategory] = useState(
    categories.includes(initialParsed.category) ? initialParsed.category : (categories[0] ?? ""),
  );
  const yearsForCategory = useMemo(
    () => Object.keys(byCategory[selectedCategory] ?? {}).sort((a, b) => b.localeCompare(a)),
    [byCategory, selectedCategory],
  );
  const [selectedYear, setSelectedYear] = useState(
    yearsForCategory.includes(initialParsed.year) ? initialParsed.year : (yearsForCategory[0] ?? ""),
  );

  const yearPhases = useMemo(
    () => byCategory[selectedCategory]?.[selectedYear] ?? [],
    [byCategory, selectedCategory, selectedYear],
  );

  // Active phase for match editing / round navigation (usually league/groups, or knockout if no league)
  const [activePhaseIdx, setActivePhaseIdx] = useState(0);
  const primaryPhase = yearPhases[Math.min(activePhaseIdx, Math.max(0, yearPhases.length - 1))];
  const knockoutPhases = yearPhases.filter((p) => p.format === "knockout");

  // Mutable matches per phase ID
  const [matchesByPhase, setMatchesByPhase] = useState<Record<string, UniverseMatch[]>>(() =>
    Object.fromEntries(initialSeasons.map((s) => [s.id, s.matches])),
  );

  // Configurable regulation slot rules per phase ID
  const [rulesByPhase, setRulesByPhase] = useState<Record<string, QualificationSlotRule[]>>(() =>
    Object.fromEntries(initialSeasons.map((s) => [s.id, buildInitialSlotRules(s, categories.length > 1)])),
  );
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const competitionKey = initialSeasons[0]?.competitionKey ?? "";

  useEffect(() => {
    let cancelled = false;
    fetch("/api/state")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const customForComp = (data.customSeasons ?? []).filter(
          (s: UniverseSeason) => s.competitionKey === competitionKey,
        );
        if (customForComp.length > 0) {
          setSeasonsList((prev) => {
            const existingIds = new Set(prev.map((x) => x.id));
            const additions = customForComp.filter((x: UniverseSeason) => !existingIds.has(x.id));
            return additions.length > 0 ? [...additions, ...prev] : prev;
          });
        }
        if (data.matchOverrides && Object.keys(data.matchOverrides).length > 0) {
          setMatchesByPhase((prev) => ({ ...prev, ...data.matchOverrides }));
        }
        if (data.ruleOverrides && Object.keys(data.ruleOverrides).length > 0) {
          setRulesByPhase((prev) => ({ ...prev, ...data.ruleOverrides }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [competitionKey]);

  async function persistState(patch: {
    customSeasons?: UniverseSeason[];
    matchOverrides?: Record<string, UniverseMatch[]>;
    ruleOverrides?: Record<string, QualificationSlotRule[]>;
  }) {
    setSaveStatus("saving");
    try {
      const res = await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      setSaveStatus(res.ok ? "saved" : "error");
    } catch {
      setSaveStatus("error");
    }
  }

  const [activeTab, setActiveTab] = useState<"table" | "rules" | "champions">("table");
  const [manageMode, setManageMode] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<string>("ALL");
  const [roundIdx, setRoundIdx] = useState(0);
  const [roundPickerOpen, setRoundPickerOpen] = useState(false);

  // Simulation controls
  const [homeAdv, setHomeAdv] = useState(0.12);
  const [randomness, setRandomness] = useState(0.25);
  const [upsetFactor, setUpsetFactor] = useState(0.15);
  const [seed, setSeed] = useState(2026);
  const [pendingPreview, setPendingPreview] = useState<{ phaseId: string; matches: UniverseMatch[] } | null>(null);
  const [history, setHistory] = useState<ChangeLogEntry[]>([]);
  const [persistenceStatus, setPersistenceStatus] = useState<string | null>(null);

  // New Season Auto-Generation Modal/Preview
  const [newSeasonPreview, setNewSeasonPreview] = useState<{
    mode: "next" | "complete";
    nextYear: string;
    warnings: string[];
    divisions: PlannedDivision[];
  } | null>(null);
  const [historicalYear, setHistoricalYear] = useState("");
  const [seasonStatus, setSeasonStatus] = useState<string | null>(null);
  const [knockoutQualifiersPerGroup, setKnockoutQualifiersPerGroup] = useState(
    ["copa-da-federacao", "copa-de-bronze"].includes(initialSeasons[0]?.competitionKey ?? "") ? 2 : 4,
  );
  const [knockoutTwoLegged, setKnockoutTwoLegged] = useState(
    initialSeasons[0]?.competitionKey !== "copa-da-federacao",
  );
  const [knockoutError, setKnockoutError] = useState<string | null>(null);
  const [knockoutPreview, setKnockoutPreview] = useState<{
    season: UniverseSeason;
    qualifierNames: string[];
  } | null>(null);

  // New Rule form state
  const [newRuleFrom, setNewRuleFrom] = useState(1);
  const [newRuleTo, setNewRuleTo] = useState(4);
  const [newRuleDest, setNewRuleDest] = useState(DESTINATION_OPTIONS[0]);
  const [newRuleColor, setNewRuleColor] = useState("var(--zone-direct)");

  useEffect(() => {
    if (!primaryPhase || primaryPhase.scope !== "international" || !qualificationContext) return;
    const target = targetForCompetitionKey(primaryPhase.competitionKey);
    if (!target) return;
    // A Recopa depende dos 26 campeões e usa agenda parcial de seis rodadas;
    // sua geração fica no sincronizador do servidor, não no gerador genérico.
    if (target === "recopa") return;
    const leagueYears = qualificationContext.leagueProgress.map((entry) => entry.year);
    if (leagueYears.length === 0) return;
    const editionYear = Math.max(...leagueYears);
    const editionYearLabel = String(editionYear);
    const existingPhase = seasonsList.find((season) =>
      season.format !== "knockout" && parseCategoryAndYear(season).year === editionYearLabel,
    );
    const template = existingPhase ?? primaryPhase;
    const effectiveMatches = existingPhase ? (matchesByPhase[existingPhase.id] ?? existingPhase.matches) : [];
    if (effectiveMatches.some((match) => match.status === "played")) return;
    const completedFederations = new Set(
      qualificationContext.leagueProgress
        .filter((entry) => entry.year === editionYear && entry.complete)
        .map((entry) => entry.federationCode),
    );
    const selection = selectInternationalEntries({
      target,
      editionYear,
      quotas: qualificationContext.quotas,
      standings: qualificationContext.standings.filter((standing) =>
        standing.year === editionYear && completedFederations.has(standing.federationCode),
      ),
    });
    const preRanking = qualificationContext.preEstadoresRanking.filter((entry) => entry.year === editionYear);
    const preAdvancers = target === "estadores"
      ? preRanking.slice(0, 19)
      : target === "copa-de-prata" || target === "federation-cup"
        ? preRanking.slice(19, 32)
        : [];
    const selectedClubs = [...selection.clubs];
    const selectedClubIds = new Set(selectedClubs.map((club) => club.clubId));
    for (const club of preAdvancers) {
      if (selectedClubIds.has(club.clubId)) continue;
      selectedClubIds.add(club.clubId);
      selectedClubs.push({ ...club, federationCode: "PRE" });
    }
    const currentIds = (existingPhase?.participants ?? []).map((participant) => participant.clubId).sort().join("|");
    const selectedIds = selectedClubs.map((club) => club.clubId).sort().join("|");
    if (existingPhase && currentIds === selectedIds) return;
    const configuredGroupCount = target === "copa-de-prata" || target === "federation-cup"
      ? 12
      : new Set(template.participants.map((participant) => participant.group).filter(Boolean)).size || 8;
    const groupCount = Math.max(1, Math.min(configuredGroupCount, selectedClubs.length));
    const generated = selectedClubs.length < 2 ? {
      ...template,
      id: `auto-${template.competitionKey}-Edição-Principal-${editionYearLabel}`,
      label: `${competitionName} ${editionYearLabel} — GRUPOS`,
      divisionName: "Edição Principal",
      format: "groups" as const,
      twoLegged: true,
      participants: selectedClubs.map((club) => ({
        teamExternalId: club.clubId,
        clubId: club.clubId,
        name: club.name,
        badgeUrl: club.badgeUrl,
        group: null,
      })),
      rounds: [],
      matches: [],
    } : materializeEdition(
      {
        competitionKey: template.competitionKey,
        competitionName,
        scope: template.scope,
        federationCode,
      },
      {
        year: editionYearLabel,
        warnings: [],
        divisions: [{
          category: parseCategoryAndYear(template).category,
          participants: selectedClubs.map((club) => ({
            teamExternalId: club.clubId,
            clubId: club.clubId,
            name: club.name,
            badgeUrl: club.badgeUrl,
            group: null,
          })),
          promotedNames: [],
          relegatedNames: [],
          format: template.format === "knockout" ? "groups" : template.format,
          legs: target === "copa-de-prata" || target === "federation-cup" ? "single" : "double",
          groupCount,
          zones: template.zones,
          createKnockout: false,
          knockout: null,
          promotionCount: 0,
          relegationCount: 0,
          warnings: [],
        }],
      },
      { simulate: false, strengths: new Map() },
    )[0];
    if (!generated) return;
    const synced = existingPhase
      ? { ...generated, id: existingPhase.id, label: existingPhase.label }
      : generated;
    let cancelled = false;
    const sync = async () => {
      const supabase = createBrowserSupabaseClient();
      if (!supabase) return;
      const { error } = await supabase.from("managed_phases").upsert({
        external_phase_id: synced.id,
        competition_key: synced.competitionKey,
        edition_year: editionYear,
        payload: synced,
        created_by: null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "external_phase_id" });
      if (cancelled || error) return;
      setSeasonsList((previous) => existingPhase
        ? previous.map((season) => season.id === synced.id ? synced : season)
        : [synced, ...previous]);
      setMatchesByPhase((previous) => ({ ...previous, [synced.id]: synced.matches }));
      setRulesByPhase((previous) => ({ ...previous, [synced.id]: buildInitialSlotRules(synced) }));
      setSelectedYear(editionYearLabel);
      setActivePhaseIdx(0);
      setPersistenceStatus("Classificados provisórios sincronizados automaticamente.");
    };
    void sync();
    return () => { cancelled = true; };
  }, [competitionName, federationCode, matchesByPhase, primaryPhase, qualificationContext, seasonsList]);

  if (!primaryPhase) {
    return (
      <div className="sports-card p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
        Nenhuma temporada ou fase encontrada para esta competição.
      </div>
    );
  }

  const currentMatches = matchesByPhase[primaryPhase.id] ?? primaryPhase.matches;
  const currentRules = rulesByPhase[primaryPhase.id] ?? [];

  const groupsList = [...new Set(primaryPhase.participants.map((p) => p.group).filter(Boolean))] as string[];
  groupsList.sort();
  const effectiveGroup =
    primaryPhase.format === "groups" && groupsList.length > 0
      ? selectedGroup !== "ALL" && groupsList.includes(selectedGroup)
        ? selectedGroup
        : groupsList[0]
      : null;

  const participantMap = new Map(primaryPhase.participants.map((p) => [p.teamExternalId, p]));
  const rounds =
    primaryPhase.rounds.length > 0
      ? primaryPhase.rounds
      : [{ id: "__all__", name: "Partidas", number: 1 }];
  const safeRoundIdx = Math.min(roundIdx, Math.max(0, rounds.length - 1));
  const currentRound = rounds[safeRoundIdx];

  const displayMatchesSource =
    pendingPreview && pendingPreview.phaseId === primaryPhase.id ? pendingPreview.matches : currentMatches;

  const visibleMatches = displayMatchesSource.filter((match) =>
    matchBelongsToSelectedRound(match, primaryPhase.format, currentRound)
    && (!effectiveGroup || match.group === effectiveGroup),
  );

  function computeStandingsForPhase(phase: UniverseSeason, group?: string | null) {
    const phaseMatches = matchesByPhase[phase.id] ?? phase.matches;
    const targetParticipants = group
      ? phase.participants.filter((p) => p.group === group)
      : phase.participants;
    const ids = targetParticipants.map((p) => p.teamExternalId);
    const idSet = new Set(ids);
    const pMap = new Map(phase.participants.map((p) => [p.teamExternalId, p]));

    const records: CompetitionRecord[] = phaseMatches
      .filter((m) => m.status === "played" || m.status === "bye")
      .filter((m) => idSet.has(m.homeTeamId) && (m.status === "bye" || idSet.has(m.awayTeamId)))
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

    return calculateStandings(ids, records, BASE_REGULATION).map((row) => {
      const info = pMap.get(row.participantId);
      return {
        ...row,
        name: info?.name ?? row.participantId,
        clubId: info?.clubId ?? row.participantId,
        badgeUrl: info?.badgeUrl ?? null,
      };
    });
  }

  const standings = primaryPhase.format === "knockout" ? [] : computeStandingsForPhase(primaryPhase, effectiveGroup);

  const roundStats = (() => {
    const played = visibleMatches.filter((m) => m.status === "played");
    const draws = played.filter((m) => m.homeScore === m.awayScore).length;
    const goals = played.reduce((acc, m) => acc + (m.homeScore ?? 0) + (m.awayScore ?? 0), 0);
    const avg = played.length > 0 ? (goals / played.length).toFixed(2) : "0.00";
    return { total: visibleMatches.length, played: played.length, draws, goals, avg };
  })();

  function handleCategoryChange(cat: string) {
    setSelectedCategory(cat);
    const yrs = Object.keys(byCategory[cat] ?? {}).sort((a, b) => b.localeCompare(a));
    setSelectedYear(yrs[0] ?? "");
    setActivePhaseIdx(0);
    setRoundIdx(0);
    setRoundPickerOpen(false);
    setSelectedGroup("ALL");
    setPendingPreview(null);
  }

  function handleYearChange(yr: string) {
    setSelectedYear(yr);
    setActivePhaseIdx(0);
    setRoundIdx(0);
    setRoundPickerOpen(false);
    setSelectedGroup("ALL");
    setPendingPreview(null);
  }

  function applyMatchesWithUndo(phaseId: string, nextMatches: UniverseMatch[], description: string) {
    const prev = matchesByPhase[phaseId] ?? [];
    setHistory((h) => [
      {
        id: `${Date.now()}-${Math.random()}`,
        at: new Date().toLocaleTimeString("pt-BR"),
        description,
        phaseId,
        previousMatches: prev,
      },
      ...h.slice(0, 19),
    ]);
    setMatchesByPhase((m) => ({ ...m, [phaseId]: nextMatches }));
    void persistState({ matchOverrides: { [phaseId]: nextMatches } });
  }

  function handleUndo() {
    if (history.length === 0) return;
    const [latest, ...rest] = history;
    setMatchesByPhase((m) => ({ ...m, [latest.phaseId]: latest.previousMatches }));
    setHistory(rest);
    void persistState({ matchOverrides: { [latest.phaseId]: latest.previousMatches } });
  }

  function handleSimulateSubset(targetIds: Set<string>) {
    const target = targetForCompetitionKey(primaryPhase.competitionKey);
    const editionYear = Number.parseInt(selectedYear, 10);
    if (primaryPhase.format !== "knockout" && target && qualificationContext && Number.isFinite(editionYear)) {
      const readiness = internationalReadiness({
        target,
        editionYear,
        quotas: qualificationContext.quotas,
        progress: qualificationContext.leagueProgress,
      });
      if (!readiness.ready) {
        setPersistenceStatus(
          `A edição só pode começar quando todas as ligas de ${readiness.sourceYear} terminarem. Pendentes: ${readiness.missingFederations.join(", ")}.`,
        );
        return;
      }
    }
    // Keep simulations already present in the open preview. Starting every
    // click from currentMatches discarded match A when match B was simulated
    // before the preview was confirmed.
    const baseMatches = pendingPreview?.phaseId === primaryPhase.id
      ? pendingPreview.matches
      : currentMatches;
    const fixtures = baseMatches
      .filter((m) => targetIds.has(m.id) && m.status !== "bye")
      .map((m) => ({ id: m.id, homeId: m.homeTeamId, awayId: m.awayTeamId }));
    if (fixtures.length === 0) return;

    const profiles = new Map<string, ClubStrengthProfile>();
    for (const p of primaryPhase.participants) {
      profiles.set(p.teamExternalId, { id: p.teamExternalId, attackStrength: 55, defenseStrength: 55 });
    }

    const results = simulateBatchMatches(fixtures, profiles, {
      homeAdvantage: homeAdv,
      randomness,
      upsetFactor,
      seed,
      // Pênaltis dependem do agregado do confronto, não de uma partida isolada.
      allowPenalties: false,
    });
    const resMap = new Map(results.map((r) => [r.matchId, r]));
    let updated = baseMatches.map((m) => {
      const sim = resMap.get(m.id);
      if (!sim) return m;
      return {
        ...m,
        homeScore: sim.homeScore,
        awayScore: sim.awayScore,
        homePenalties: sim.homePenalties,
        awayPenalties: sim.awayPenalties,
        status: "played" as const,
      };
    });
    if (primaryPhase.format === "knockout") {
      const penaltyRng = createSeededRng(seed ^ 0x5f3759df);
      updated = normalizeKnockoutPenalties(primaryPhase, updated, () => simulatePenalties(penaltyRng));
    }
    setPendingPreview({ phaseId: primaryPhase.id, matches: updated });
    setSeed((s) => s + 1);
  }

  function handleManualScore(matchId: string, side: "home" | "away", rawValue: string) {
    const num = rawValue === "" ? null : Math.max(0, Number.parseInt(rawValue, 10) || 0);
    const updated = currentMatches.map((m) => {
      if (m.id !== matchId) return m;
      const nextHome = side === "home" ? num : m.homeScore;
      const nextAway = side === "away" ? num : m.awayScore;
      return {
        ...m,
        homeScore: nextHome,
        awayScore: nextAway,
        homePenalties: null,
        awayPenalties: null,
        status: nextHome !== null && nextAway !== null ? ("played" as const) : ("scheduled" as const),
      };
    });
    applyMatchesWithUndo(primaryPhase.id, updated, "Placar editado manualmente");
  }

  function handleManualPenalties(matchId: string, side: "home" | "away", rawValue: string) {
    const num = rawValue === "" ? null : Math.max(0, Number.parseInt(rawValue, 10) || 0);
    const updated = currentMatches.map((match) => match.id === matchId
      ? {
          ...match,
          homePenalties: side === "home" ? num : match.homePenalties,
          awayPenalties: side === "away" ? num : match.awayPenalties,
        }
      : match);
    applyMatchesWithUndo(primaryPhase.id, updated, "Pênaltis editados manualmente");
  }

  function buildEditionContext(): EditionContext {
    return {
      competitionKey: primaryPhase.competitionKey,
      competitionName,
      scope: primaryPhase.scope,
      federationCode,
    };
  }

  function latestLeaguePhase(category: string, year?: string): UniverseSeason | null {
    if (year) {
      const phases = byCategory[category]?.[year] ?? [];
      return phases.find((phase) => phase.format !== "knockout") ?? null;
    }
    const years = Object.keys(byCategory[category] ?? {}).sort((a, b) => b.localeCompare(a));
    for (const candidateYear of years) {
      const phase = byCategory[category][candidateYear]?.find((item) => item.format !== "knockout");
      if (phase) return phase;
    }
    return null;
  }

  function buildDivisionSnapshots(year?: string): DivisionSnapshot[] {
    const snapshots: DivisionSnapshot[] = [];
    categories.forEach((category, index) => {
      const phase = latestLeaguePhase(category, year);
      if (!phase || phase.participants.length < 2) return;
      const phaseMatches = matchesByPhase[phase.id] ?? phase.matches;
      const rules = rulesByPhase[phase.id] ?? buildInitialSlotRules(phase, index === 0);
      const snapshot = buildDivisionSnapshot(
        phase,
        index,
        phaseMatches,
        Object.values(byCategory[category] ?? {}).flat(),
        rules,
      );
      // Keep the category label used by the UI so generated labels and division
      // matching stay aligned with the tabs the user sees.
      snapshot.category = category;
      snapshots.push(snapshot);
    });
    return snapshots;
  }

  function buildCarryOverPlanned(): PlannedDivision | null {
    const phase = latestLeaguePhase(categories[0] ?? "Edição Principal");
    if (!phase || phase.participants.length < 2) return null;
    const snapshot = buildDivisionSnapshot(
      phase,
      0,
      matchesByPhase[phase.id] ?? phase.matches,
      Object.values(byCategory).flatMap((years) => Object.values(years).flat()),
      buildInitialSlotRules(phase, true),
    );
    return {
      category: "Edição Principal",
      participants: phase.participants.map((participant) => ({ ...participant, group: null })),
      promotedNames: [],
      relegatedNames: [],
      format: snapshot.format,
      legs: snapshot.legs,
      groupCount: snapshot.groupCount,
      zones: phase.zones,
      createKnockout: Boolean(snapshot.knockout),
      knockout: snapshot.knockout,
      promotionCount: 0,
      relegationCount: 0,
      warnings: [],
    };
  }

  function buildInternationalPlanned(
    target: InternationalTarget,
    year: string,
  ): PlannedDivision | null {
    if (!qualificationContext || qualificationContext.quotas.length === 0) return null;
    const editionYear = Number.parseInt(year, 10);
    if (!Number.isFinite(editionYear)) return null;
    const selection = selectInternationalEntries({
      target,
      editionYear,
      quotas: qualificationContext.quotas,
      // The international edition follows the state leagues of the same year.
      standings: qualificationContext.standings.filter(
        (standing) => standing.year === editionYear,
      ),
    });
    if (selection.clubs.length < 2) return null;

    const base = buildCarryOverPlanned();
    const participants: Participant[] = selection.clubs.map((club) => ({
      teamExternalId: club.clubId,
      clubId: club.clubId,
      name: club.name,
      group: null,
      badgeUrl: club.badgeUrl,
    }));
    return {
      category: "Edição Principal",
      participants,
      promotedNames: [],
      relegatedNames: [],
      format: base?.format ?? "groups",
      legs: base?.legs ?? "single",
      groupCount: base?.groupCount ?? Math.max(1, Math.round(participants.length / 4)),
      zones: base?.zones ?? { first: 0, first2: 0, last: 0, last2: 0 },
      createKnockout: Boolean(base?.knockout),
      knockout: base?.knockout ?? null,
      promotionCount: 0,
      relegationCount: 0,
      warnings: selection.missingFederations.length > 0
        ? [`Cotas incompletas em ${selection.missingFederations.join(", ")}.`]
        : [],
    };
  }

  function buildClubPool(): UniverseClub[] {
    const pool = new Map<string, UniverseClub>();
    for (const season of seasonsList) {
      for (const participant of season.participants) {
        if (pool.has(participant.clubId)) continue;
        pool.set(participant.clubId, {
          id: participant.clubId,
          canonicalName: participant.name,
          federationCode: season.federationCode ?? null,
          slug: participant.clubId,
          badgeUrl: participant.badgeUrl,
          sourceKeys: [],
          externalIds: [],
        });
      }
    }
    return [...pool.values()];
  }

  function currentStrengths(): Map<string, number> {
    return deriveClubStrengths(buildClubPool(), seasonsList, matchesByPhase);
  }

  function registerCreatedSeasons(created: UniverseSeason[]) {
    if (created.length === 0) return;
    const newMatchesMap: Record<string, UniverseMatch[]> = {};
    const newRulesMap: Record<string, QualificationSlotRule[]> = {};
    for (const season of created) {
      newMatchesMap[season.id] = season.matches;
      newRulesMap[season.id] = buildInitialSlotRules(season);
    }
    setSeasonsList((previous) => [...created, ...previous]);
    setMatchesByPhase((previous) => ({ ...previous, ...newMatchesMap }));
    setRulesByPhase((previous) => ({ ...previous, ...newRulesMap }));
  }

  async function persistManagedPhases(seasons: UniverseSeason[]): Promise<string | null> {
    if (seasons.length === 0) return null;
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return "Supabase não está configurado; a temporada ficou apenas nesta sessão.";
    const fallbackYear = Number.parseInt(new Date().getFullYear().toString(), 10);
    const rows = seasons.map((season) => {
      const parsedYear = Number.parseInt(parseCategoryAndYear(season).year, 10);
      return {
        external_phase_id: season.id,
        competition_key: season.competitionKey,
        edition_year: Number.isFinite(parsedYear) ? parsedYear : fallbackYear,
        payload: season,
        created_by: null,
        updated_at: new Date().toISOString(),
      };
    });
    const { error } = await supabase
      .from("managed_phases")
      .upsert(rows, { onConflict: "external_phase_id" });
    return error ? `Erro ao salvar a temporada: ${error.message}` : null;
  }

  function handlePrepareNextSeason() {
    const numericYears = seasonsList
      .map((season) => Number.parseInt(parseCategoryAndYear(season).year, 10))
      .filter((year) => !Number.isNaN(year));
    const latestOverallYear = numericYears.length > 0 ? Math.max(...numericYears) : new Date().getFullYear();
    const nextYear = String(nextEditionYear(primaryPhase.competitionKey, latestOverallYear));

    if (primaryPhase.scope === "international") {
      const target = targetForCompetitionKey(primaryPhase.competitionKey);
      const planned = target ? buildInternationalPlanned(target, nextYear) : null;
      const division = planned ?? buildCarryOverPlanned();
      if (!division) {
        setSeasonStatus("Não há participantes suficientes para gerar a próxima edição internacional.");
        return;
      }
      setNewSeasonPreview({
        mode: "next",
        nextYear,
        warnings: division.warnings,
        divisions: [division],
      });
      setSeasonStatus(null);
      return;
    }

    const snapshots = buildDivisionSnapshots();
    if (snapshots.length === 0) {
      setSeasonStatus("Não há séries com clubes suficientes para gerar a próxima temporada.");
      return;
    }
    const planned = planNextEdition(buildEditionContext(), snapshots, nextYear, buildClubPool());
    const snapshotYears = snapshots
      .map((snapshot) => Number.parseInt(parseCategoryAndYear(snapshot.season).year, 10))
      .filter((year) => !Number.isNaN(year));
    const latestSnapshotYear = snapshotYears.length > 0 ? Math.max(...snapshotYears) : null;
    const behind = snapshots.filter((snapshot) => {
      const year = Number.parseInt(parseCategoryAndYear(snapshot.season).year, 10);
      return latestSnapshotYear !== null && year < latestSnapshotYear;
    });
    const warnings = [...planned.warnings];
    if (behind.length > 0) {
      warnings.unshift(
        `Séries atrasadas: ${behind
          .map((snapshot) => `${snapshot.category} (${parseCategoryAndYear(snapshot.season).year})`)
          .join(", ")}. Complete essas temporadas antes de gerar ${nextYear} para manter a continuidade sem clubes repetidos.`,
      );
    }
    setNewSeasonPreview({
      mode: "next",
      nextYear,
      warnings,
      divisions: planned.divisions,
    });
    setSeasonStatus(null);
  }

  const missingCategoriesInSelectedYear = /^\d{4}$/.test(selectedYear)
    ? categories.filter((c) => !(byCategory[c]?.[selectedYear]?.length))
    : [];

  function handlePrepareMissingDivisions() {
    if (missingCategoriesInSelectedYear.length === 0) return;

    // Collect all clubIds already present in existing divisions of selectedYear
    const alreadyInSelectedYear = new Set<string>();
    for (const cat of categories) {
      const existingPhases = byCategory[cat]?.[selectedYear] ?? [];
      for (const p of existingPhases) {
        for (const part of p.participants) {
          alreadyInSelectedYear.add(part.clubId);
        }
      }
    }

    const divisionsToCreate: PlannedDivision[] = [];

    for (const missingCat of missingCategoriesInSelectedYear) {
      const catYears = Object.keys(byCategory[missingCat] ?? {})
        .filter((y) => y < selectedYear)
        .sort((a, b) => b.localeCompare(a));
      const baseYear = catYears[0];
      if (!baseYear) continue;
      const basePhases = byCategory[missingCat][baseYear] ?? [];
      const basePhase = basePhases.find((phase) => phase.format !== "knockout") ?? basePhases[0];
      if (!basePhase) continue;

      const catIdx = categories.indexOf(missingCat);
      const aboveCat = catIdx > 0 ? categories[catIdx - 1] : null;
      const baseSnapshot = buildDivisionSnapshot(
        basePhase,
        catIdx,
        matchesByPhase[basePhase.id] ?? basePhase.matches,
        Object.values(byCategory[missingCat] ?? {}).flat(),
        buildInitialSlotRules(basePhase, catIdx === 0),
      );

      // Clubs from baseYear of this division that were NOT promoted into an existing higher division of selectedYear
      const retained = basePhase.participants.filter((p) => !alreadyInSelectedYear.has(p.clubId));

      // Clubs from aboveCat's baseYear that are NOT in aboveCat's selectedYear (i.e. relegated from above!)
      const relegatedFromAbove: UniverseSeason["participants"] = [];
      if (aboveCat) {
        const abovePrevPhases = byCategory[aboveCat]?.[baseYear] ?? [];
        const abovePrevPhase =
          abovePrevPhases.find((phase) => phase.format !== "knockout") ?? abovePrevPhases[0];
        if (abovePrevPhase) {
          for (const p of abovePrevPhase.participants) {
            if (!alreadyInSelectedYear.has(p.clubId)) {
              relegatedFromAbove.push(p);
            }
          }
        }
      }

      const seen = new Set<string>();
      const combined: UniverseSeason["participants"] = [];
      for (const p of [...retained, ...relegatedFromAbove]) {
        if (seen.has(p.clubId)) continue;
        seen.add(p.clubId);
        alreadyInSelectedYear.add(p.clubId);
        combined.push({ ...p, group: null });
      }

      divisionsToCreate.push({
        category: missingCat,
        participants: combined,
        promotedNames: [],
        relegatedNames: relegatedFromAbove.map((p) => p.name),
        format: baseSnapshot.format,
        legs: baseSnapshot.legs,
        groupCount: baseSnapshot.groupCount,
        zones: basePhase.zones,
        createKnockout: false,
        knockout: baseSnapshot.knockout,
        promotionCount: 0,
        relegationCount: 0,
        warnings: [],
      });
    }

    if (divisionsToCreate.length > 0) {
      setNewSeasonPreview({
        mode: "complete",
        nextYear: selectedYear,
        warnings: [],
        divisions: divisionsToCreate,
      });
    }
  }

  async function handleConfirmNextSeason() {
    if (!newSeasonPreview) return;
    const context = buildEditionContext();
    const strengths = currentStrengths();
    const createdSeasons = materializeEdition(
      context,
      {
        year: newSeasonPreview.nextYear,
        divisions: newSeasonPreview.divisions,
        warnings: newSeasonPreview.warnings,
      },
      { simulate: false, strengths },
    ).filter((season) => season.participants.length >= 2);

    if (createdSeasons.length === 0) {
      setSeasonStatus("Nenhuma série pôde ser gerada com os clubes disponíveis.");
      return;
    }

    setSeasonStatus("Salvando a temporada no Supabase...");
    const persistError = await persistManagedPhases(createdSeasons);
    registerCreatedSeasons(createdSeasons);
    setSelectedYear(newSeasonPreview.nextYear);
    setNewSeasonPreview(null);
    setRoundIdx(0);
    setSeasonStatus(
      persistError
        ?? `${createdSeasons.length} fase(s) da temporada ${newSeasonPreview.nextYear} foram geradas.`,
    );
  }

  async function handleCreateHistoricalSeason() {
    if (primaryPhase.scope === "international") {
      const targetYear = Number.parseInt(historicalYear, 10);
      if (!Number.isFinite(targetYear)) {
        setSeasonStatus("Informe um ano válido para a edição histórica.");
        return;
      }
      if (seasonsList.some((season) => parseCategoryAndYear(season).year === String(targetYear))) {
        setSeasonStatus(`A edição ${targetYear} já existe nesta competição.`);
        return;
      }
      const target = targetForCompetitionKey(primaryPhase.competitionKey);
      const planned = target ? buildInternationalPlanned(target, String(targetYear)) : null;
      if (!planned) {
        setSeasonStatus(
          `Não há classificados estaduais suficientes de ${targetYear - 1} para criar a edição ${targetYear}.`,
        );
        return;
      }
      const createdSeasons = materializeEdition(
        buildEditionContext(),
        { year: String(targetYear), divisions: [planned], warnings: planned.warnings },
        { simulate: false, strengths: currentStrengths() },
      ).filter((season) => season.participants.length >= 2);
      if (createdSeasons.length === 0) {
        setSeasonStatus("A edição não pôde ser gerada com os classificados disponíveis.");
        return;
      }
      setSeasonStatus("Criando e salvando a edição histórica...");
      const persistError = await persistManagedPhases(createdSeasons);
      registerCreatedSeasons(createdSeasons);
      setSelectedYear(String(targetYear));
      setHistoricalYear("");
      setRoundIdx(0);
      setSeasonStatus(
        persistError
          ?? `Edição ${targetYear} criada com ${planned.participants.length} clubes classificados por ${targetYear - 1}.`,
      );
      return;
    }
    const targetYear = Number.parseInt(historicalYear, 10);
    if (!Number.isFinite(targetYear)) {
      setSeasonStatus("Informe um ano válido para a temporada histórica.");
      return;
    }
    const numericYears = [...new Set(
      seasonsList
        .map((season) => Number.parseInt(parseCategoryAndYear(season).year, 10))
        .filter((year) => !Number.isNaN(year)),
    )].sort((left, right) => left - right);
    const anchorYearNumber = numericYears.find((year) => year > targetYear);
    if (anchorYearNumber === undefined) {
      setSeasonStatus("Não existe temporada posterior para servir de âncora à temporada histórica.");
      return;
    }
    const anchorYear = String(anchorYearNumber);
    const snapshots = buildDivisionSnapshots(anchorYear);
    if (snapshots.length === 0) {
      setSeasonStatus(`Não há séries completas em ${anchorYear} para ancorar a simulação.`);
      return;
    }
    const existingYears = new Set(numericYears.map((year) => String(year)));
    const historical = planHistoricalChain(
      buildEditionContext(),
      snapshots,
      anchorYear,
      String(targetYear),
      buildClubPool(),
      currentStrengths(),
    );
    const toCreate = historical.editions.filter(
      (season) => !existingYears.has(parseCategoryAndYear(season).year),
    );
    if (toCreate.length === 0) {
      setSeasonStatus(historical.warnings[0] ?? "Nenhuma temporada nova pôde ser gerada.");
      return;
    }

    setSeasonStatus("Simulando e salvando a corrente histórica...");
    const persistError = await persistManagedPhases(toCreate);
    registerCreatedSeasons(toCreate);
    setSelectedYear(historical.years[0] ?? String(targetYear));
    setHistoricalYear("");
    setSeasonStatus(
      persistError
        ?? `${historical.years[0]}–${historical.years[historical.years.length - 1]} geradas: ${toCreate.length} fase(s) simuladas.`,
    );
  }

  function handlePrepareKnockout() {
    setKnockoutError(null);
    if (!allowKnockout) return;
    const isRecopaLeague = primaryPhase.competitionKey === "recopa" && primaryPhase.format === "league";
    if (primaryPhase.format !== "groups" && !isRecopaLeague) return;
    if (knockoutPhases.length > 0) {
      setKnockoutError("Esta edição já possui uma fase mata-mata.");
      return;
    }

    try {
      const isCopaPrata = primaryPhase.competitionKey === "copa-da-federacao";
      const qualifiersPerGroup = isCopaPrata ? 2 : knockoutQualifiersPerGroup;
      const twoLegged = isCopaPrata ? false : isRecopaLeague ? true : knockoutTwoLegged;
      const pending = currentMatches.filter((match) => match.status === "scheduled").length;
      if (isRecopaLeague && pending > 0) {
        throw new Error(`A fase de liga ainda tem ${pending} partida(s) pendente(s).`);
      }
      const qualifiers = isRecopaLeague
        ? computeStandingsForPhase(primaryPhase).slice(0, 16).map((row) => ({
            participantId: row.participantId,
            group: "Liga",
            position: row.position,
          }))
        : selectGroupQualifiers(
        primaryPhase.participants.map((participant) => ({
          id: participant.teamExternalId,
          group: participant.group,
        })),
        currentMatches.map((match) => ({
          id: match.id,
          group: match.group,
          homeId: match.homeTeamId,
          awayId: match.awayTeamId,
          homeScore: match.homeScore,
          awayScore: match.awayScore,
          status: match.status,
        })),
        qualifiersPerGroup,
        { ...BASE_REGULATION, legs: primaryPhase.twoLegged ? "double" : "single" },
      );
      const opening = createSeededKnockoutOpening(qualifiers, {
        twoLegged,
        seed: Number.parseInt(selectedYear, 10) || seed,
      });
      const participantById = new Map(primaryPhase.participants.map((participant) => [participant.teamExternalId, participant]));
      const qualifiedParticipants = qualifiers.map((qualifier) => ({
        ...participantById.get(qualifier.participantId)!,
        group: null,
      }));
      const { category: knockoutCategory } = parseCategoryAndYear(primaryPhase);
      const categorySlug = knockoutCategory.replace(/\s+/g, "-");
      const knockoutLabel = /^Série\s+/i.test(knockoutCategory)
        ? `${knockoutCategory} - ${selectedYear} — Mata-Mata`
        : `${competitionName} ${selectedYear} — Mata-Mata`;
      const newId = `auto-${primaryPhase.competitionKey}-${categorySlug}-${selectedYear}-knockout`;
      const roundName = opening[0]?.roundName ?? "Mata-Mata";
      const roundId = `${newId}-r-1`;
      const matches: UniverseMatch[] = opening.map((match, index) => {
        const home = match.homeId ? participantById.get(match.homeId) : null;
        const away = match.awayId ? participantById.get(match.awayId) : null;
        return {
          id: `${newId}-m-${index + 1}`,
          roundId,
          roundName,
          group: null,
          homeTeamId: match.homeId ?? "",
          awayTeamId: match.awayId ?? match.homeId ?? "",
          homeClubId: home?.clubId ?? "",
          awayClubId: away?.clubId ?? home?.clubId ?? "",
          homeScore: null,
          awayScore: null,
          homePenalties: null,
          awayPenalties: null,
          status: match.status,
          title: `Confronto ${match.tieIndex}${twoLegged && match.status !== "bye" ? ` · Jogo ${match.leg}` : ""}`,
        };
      });
      const season: UniverseSeason = {
        id: newId,
        competitionKey: primaryPhase.competitionKey,
        competitionName,
        scope: primaryPhase.scope,
        federationCode,
        label: knockoutLabel,
        divisionName: primaryPhase.divisionName,
        format: "knockout",
        twoLegged,
        zones: { first: 0, first2: 0, last: 0, last2: 0 },
        participants: qualifiedParticipants,
        rounds: [{ id: roundId, name: roundName, number: 1 }],
        matches,
      };
      setKnockoutPreview({
        season,
        qualifierNames: qualifiers.map((qualifier) => {
          const participant = participantById.get(qualifier.participantId);
          return `${qualifier.group}${qualifier.position} · ${participant?.name ?? qualifier.participantId}`;
        }),
      });
    } catch (error) {
      setKnockoutError(error instanceof Error ? error.message : "Não foi possível gerar o mata-mata.");
    }
  }

  async function persistMatchResults(
    matches: UniverseMatch[] = currentMatches,
    phase: UniverseSeason = primaryPhase,
    silent = false,
    editedRoundId?: string | null,
  ) {
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setPersistenceStatus("Supabase não está configurado neste ambiente.");
      return;
    }
    if (!silent) setPersistenceStatus("Salvando resultados...");
    let effectivePhase = phase;
    let effectiveMatches = matches;
    let truncatedDownstream = false;
    if (phase.format === "knockout" && editedRoundId) {
      const editedRound = phase.rounds.find((round) => round.id === editedRoundId);
      if (editedRound) {
        const allowedRoundIds = new Set(
          phase.rounds.filter((round) => round.number <= editedRound.number).map((round) => round.id),
        );
        const downstreamMatches = matches.filter((match) => !allowedRoundIds.has(match.roundId ?? ""));
        if (downstreamMatches.length > 0) {
          truncatedDownstream = true;
          effectiveMatches = matches.filter((match) => allowedRoundIds.has(match.roundId ?? ""));
          effectivePhase = {
            ...phase,
            rounds: phase.rounds.filter((round) => round.number <= editedRound.number),
            matches: effectiveMatches,
          };
          const { error: cleanupError } = await supabase
            .from("match_result_overrides")
            .delete()
            .in("external_match_id", downstreamMatches.map((match) => match.id));
          if (cleanupError) {
            setPersistenceStatus(`Erro ao refazer chaveamento: ${cleanupError.message}`);
            return;
          }
        }
      }
    }
    const { error } = await supabase.from("match_result_overrides").upsert(
      effectiveMatches.map((match) => ({
        external_match_id: match.id,
        competition_key: phase.competitionKey,
        season_external_id: phase.id,
        status: match.status,
        home_score: match.homeScore,
        away_score: match.awayScore,
        home_penalties: match.homePenalties,
        away_penalties: match.awayPenalties,
        reason: "Alteração confirmada pela interface de edição",
        changed_by: null,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "external_match_id" },
    );
    if (error) {
      setPersistenceStatus(`Erro ao salvar: ${error.message}`);
      return;
    }

    const syncYear = Number.parseInt(selectedYear, 10);
    const syncResponse = await fetch("/api/international/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Number.isFinite(syncYear) ? { year: syncYear } : {}),
    });
    if (!syncResponse.ok) {
      setPersistenceStatus("Resultados salvos; a sincronização internacional será repetida ao recarregar.");
    }

    if (phase.format === "knockout") {
      const phaseWithResults = { ...effectivePhase, matches: effectiveMatches };
      const advanced = advanceCompletedKnockout(phaseWithResults);
      if (advanced) {
        const phaseError = await persistManagedPhases([advanced]);
        if (phaseError) {
          setPersistenceStatus(`Resultados salvos; ${phaseError}`);
          return;
        }
        setSeasonsList((previous) => previous.map((item) => item.id === phase.id ? advanced : item));
        setMatchesByPhase((previous) => ({ ...previous, [phase.id]: advanced.matches }));
        setRoundIdx(advanced.rounds.length - 1);
        setPersistenceStatus("Resultados salvos; próxima fase do mata-mata criada.");
        return;
      }
      if (truncatedDownstream) {
        const phaseError = await persistManagedPhases([phaseWithResults]);
        if (phaseError) {
          setPersistenceStatus(`Resultados salvos; ${phaseError}`);
          return;
        }
        setSeasonsList((previous) => previous.map((item) => item.id === phase.id ? phaseWithResults : item));
        setMatchesByPhase((previous) => ({ ...previous, [phase.id]: phaseWithResults.matches }));
        setRoundIdx(phaseWithResults.rounds.length - 1);
        setPersistenceStatus("Resultado salvo; fases posteriores removidas para refazer o chaveamento.");
        return;
      }
    }

    const completeMatches = effectiveMatches.map((match) =>
      match.status === "scheduled" ? { ...match, status: "scheduled" as const } : match,
    );
    if (["estadores", "copa-da-federacao", "copa-de-bronze", "recopa"].includes(phase.competitionKey)) {
      const champion = championForPhase(phase, completeMatches);
      if (champion) {
        const year = Number.parseInt(selectedYear, 10) || new Date().getFullYear();
        const field =
          phase.competitionKey === "estadores" ? "estadores"
          : phase.competitionKey === "copa-da-federacao" ? "prata"
          : phase.competitionKey === "copa-de-bronze" ? "bronze"
          : "recopa";
        const { data: existing } = await supabase
          .from("international_slot_proposals")
          .select("id,distribution")
          .eq("edition_year", year)
          .maybeSingle();
        const distribution = (existing?.distribution as Record<string, unknown> | null) ?? {};
        const champions = (distribution.champions as Record<string, string | null> | undefined) ?? {};
        const nextDistribution = {
          ...distribution,
          champions: { ...champions, [field]: champion.clubId },
        };
        const { error: proposalError } = await supabase
          .from("international_slot_proposals")
          .upsert({
            edition_year: year,
            status: "draft",
            methodology_version: "international-tier-2027-v1",
            distribution: nextDistribution,
            validation_errors: [],
          }, { onConflict: "edition_year,methodology_version" });
        if (proposalError) {
          setPersistenceStatus(`Resultados salvos; campeão pendente: ${proposalError.message}`);
          return;
        }
      }
    }
    setPersistenceStatus("Resultados salvos permanentemente.");
  }

  async function handleConfirmKnockout() {
    if (!knockoutPreview) return;
    const created = knockoutPreview.season;
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setKnockoutError("Supabase não está configurado neste ambiente.");
      return;
    }
    const { error } = await supabase.from("managed_phases").upsert({
      external_phase_id: created.id,
      competition_key: created.competitionKey,
      edition_year: Number.parseInt(selectedYear, 10),
      payload: created,
      created_by: null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "external_phase_id" });
    if (error) {
      setKnockoutError(`Não foi possível salvar o mata-mata: ${error.message}`);
      return;
    }
    setSeasonsList((previous) => [created, ...previous]);
    setMatchesByPhase((previous) => ({ ...previous, [created.id]: created.matches }));
    setRulesByPhase((previous) => ({ ...previous, [created.id]: [] }));
    setKnockoutPreview(null);
    setActivePhaseIdx(1);
    setRoundIdx(0);
  }

  function exportCsv() {
    const header = "Pos,Clube,P,J,V,E,D,GP,GC,SG,Aproveitamento";
    const lines = standings.map(
      (r) =>
        `${r.position},"${r.name.replaceAll('"', '""')}",${r.points},${r.played},${r.wins},${r.draws},${r.losses},${r.goalsFor},${r.goalsAgainst},${r.goalDifference},${r.winRate}%`,
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${primaryPhase.competitionKey}-${selectedCategory}-${selectedYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      {/* Header + Category / Year Hierarchy */}
      <section className="sports-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
              <span style={{ color: "var(--gold)" }}>
                {federationCode ? `Federação ${federationCode}` : "Competição Internacional"}
              </span>
              <span style={{ color: "var(--text-muted)" }}>·</span>
              <span style={{ color: "var(--text-muted)" }}>
                {selectedCategory} · {selectedYear}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{competitionName}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {saveStatus !== "idle" && (
              <span
                className="text-[11px] font-bold px-2.5 py-1 rounded"
                style={{
                  background: "var(--surface-muted)",
                  color:
                    saveStatus === "saved"
                      ? "var(--accent)"
                      : saveStatus === "error"
                        ? "#ef4444"
                        : "var(--gold)",
                }}
              >
                {saveStatus === "saving"
                  ? "Salvando..."
                  : saveStatus === "saved"
                    ? "Salvo ✓"
                    : "Erro ao salvar"}
              </span>
            )}
            {missingCategoriesInSelectedYear.length > 0 && (
              <button
                type="button"
                onClick={handlePrepareMissingDivisions}
                style={{ borderColor: "var(--gold)", color: "var(--gold)" }}
                className="border rounded-md px-3 py-2 text-xs font-extrabold cursor-pointer"
              >
                Completar séries de {selectedYear} ({missingCategoriesInSelectedYear.join(", ")})
              </button>
            )}
            {primaryPhase.scope !== "international" && (
              <button
                type="button"
                onClick={handlePrepareNextSeason}
                style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
                className="border rounded-md px-3 py-2 text-xs font-extrabold cursor-pointer"
              >
                + Nova Temporada
              </button>
            )}
            <div
              className="flex items-center gap-1 border rounded-md px-2 py-1"
              style={{ borderColor: "var(--gold)" }}
            >
              <input
                aria-label="Ano da temporada histórica"
                inputMode="numeric"
                placeholder="Ano"
                value={historicalYear}
                onChange={(event) => setHistoricalYear(event.target.value.replace(/\D/g, "").slice(0, 4))}
                style={{ background: "transparent", color: "var(--text)" }}
                className="w-14 text-xs font-bold outline-none"
              />
              <button
                type="button"
                onClick={handleCreateHistoricalSeason}
                style={{ color: "var(--gold)" }}
                className="text-xs font-extrabold cursor-pointer"
              >
                Criar histórica
              </button>
            </div>
            <button
              type="button"
              onClick={() => setManageMode((value) => !value)}
              style={{
                background: manageMode ? "var(--gold)" : "var(--surface-muted)",
                color: manageMode ? "#111" : "var(--text)",
                borderColor: manageMode ? "var(--gold)" : "var(--border)",
              }}
              className="border rounded-md px-3 py-2 text-xs font-extrabold cursor-pointer"
            >
              {manageMode ? "✓ Modo Editar / Simular" : "Editar Placares / Simular"}
            </button>
          </div>
        </div>

        {/* Step 1: Categories & Step 2: Years */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t" style={{ borderColor: "var(--border)" }}>
          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              1. Categoria / Divisão
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className="px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer"
                  style={{
                    background: selectedCategory === cat ? "var(--accent)" : "var(--surface-muted)",
                    color: selectedCategory === cat ? "#fff" : "var(--text)",
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              2. Ano / Edição
            </div>
            <div className="flex flex-wrap gap-1.5">
              {yearsForCategory.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => handleYearChange(yr)}
                  className="px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer"
                  style={{
                    background: selectedYear === yr ? "var(--gold)" : "var(--surface-muted)",
                    color: selectedYear === yr ? "#111" : "var(--text)",
                  }}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap gap-2 pt-3 border-t" style={{ borderColor: "var(--border)" }}>
          {[
            { id: "table", label: allowKnockout ? "Classificação, Jogos & Mata-Mata" : "Classificação & Jogos" },
            { id: "rules", label: "Regulamento & Vagas" },
            { id: "champions", label: "Edições Arquivadas" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className="px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer"
              style={{
                background: activeTab === tab.id ? "var(--accent)" : "var(--surface-muted)",
                color: activeTab === tab.id ? "#fff" : "var(--text-muted)",
              }}
            >
              {tab.label}
            </button>
          ))}
          {standings.length > 0 && (
            <button
              type="button"
              onClick={exportCsv}
              style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
              className="ml-auto px-3 py-1.5 rounded-md border text-xs font-semibold cursor-pointer"
            >
              Exportar CSV
            </button>
          )}
        </div>
      </section>

      {seasonStatus && (
        <div
          role="status"
          className="sports-card px-4 py-2 text-xs font-semibold"
          style={{ color: "var(--gold)" }}
        >
          {seasonStatus}
        </div>
      )}

      {/* Auto Next Season Preview */}
      {newSeasonPreview && (
        <section
          className="sports-card p-5 space-y-4 border-2"
          style={{ borderColor: "var(--accent)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold">
                {newSeasonPreview.mode === "complete"
                  ? `Completar Séries Faltantes de ${newSeasonPreview.nextYear}`
                  : `Prévia da Temporada ${newSeasonPreview.nextYear} (Acessos e Rebaixamentos Aplicados)`}
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Todas as séries da competição serão geradas automaticamente com os clubes atualizados.
              </p>
              {newSeasonPreview.warnings.length > 0 && (
                <ul className="text-xs mt-1 space-y-0.5" style={{ color: "var(--gold)" }}>
                  {newSeasonPreview.warnings.map((warning) => (
                    <li key={warning}>⚠ {warning}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleConfirmNextSeason}
                style={{ background: "var(--accent)", color: "#fff" }}
                className="px-4 py-2 rounded-md text-xs font-extrabold cursor-pointer"
              >
                Confirmar e Gerar {newSeasonPreview.nextYear}
              </button>
              <button
                type="button"
                onClick={() => setNewSeasonPreview(null)}
                style={{ borderColor: "var(--border)" }}
                className="border px-3 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            {newSeasonPreview.divisions.map((d) => (
              <div
                key={d.category}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="border rounded-lg p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-sm" style={{ color: "var(--gold)" }}>
                    {d.category} ({d.participants.length} clubes)
                  </div>
                  <select
                    aria-label={`Formato de turnos para ${d.category}`}
                    value={d.legs}
                    onChange={(e) => {
                      const val = e.target.value as "single" | "double";
                      setNewSeasonPreview((prev) =>
                        prev
                          ? {
                              ...prev,
                              divisions: prev.divisions.map((item) =>
                                item.category === d.category ? { ...item, legs: val } : item,
                              ),
                            }
                          : null,
                      );
                    }}
                    style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                    className="border rounded px-2 py-1 text-[11px] font-bold"
                  >
                    <option value="single">Só Ida</option>
                    <option value="double">Ida e Volta</option>
                  </select>
                </div>
                <div className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
                  {d.format === "groups"
                    ? `Grupos${d.groupCount ? ` (${d.groupCount})` : ""}`
                    : d.format === "knockout"
                      ? "Mata-Mata"
                      : "Pontos Corridos"}
                  {d.createKnockout ? " + Mata-Mata" : ""}
                </div>
                {d.promotedNames.length > 0 && (
                  <div style={{ color: "var(--accent)" }}>
                    <strong>↑ Promovidos:</strong> {d.promotedNames.join(", ")}
                  </div>
                )}
                {d.relegatedNames.length > 0 && (
                  <div className="text-red-400">
                    <strong>↓ Rebaixados:</strong> {d.relegatedNames.join(", ")}
                  </div>
                )}
                <div className="max-h-32 overflow-y-auto space-y-0.5" style={{ color: "var(--text-muted)" }}>
                  {d.participants.map((p) => (
                    <div key={p.teamExternalId}>• {p.name}</div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {allowKnockout && (primaryPhase.format === "groups" || (primaryPhase.competitionKey === "recopa" && primaryPhase.format === "league")) && knockoutPhases.length === 0 && (
        <section className="sports-card p-5 space-y-4 border" style={{ borderColor: "var(--gold)" }}>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-extrabold uppercase tracking-wider" style={{ color: "var(--gold)" }}>
                Próxima fase: mata-mata
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {primaryPhase.competitionKey === "recopa"
                  ? "Depois das 6 rodadas, os 16 primeiros da tabela única avançam ao mata-mata."
                  : primaryPhase.competitionKey === "copa-da-federacao"
                  ? "Após os 12 grupos terminarem: 1º e 2º de cada grupo + os 8 melhores terceiros, formando 32 clubes."
                  : "Gere a chave usando a classificação final. O sistema completa com os melhores da posição seguinte e usa BYEs quando necessário."}
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {!['copa-da-federacao', 'recopa'].includes(primaryPhase.competitionKey) && <label className="space-y-1 text-xs font-bold">
                <span className="block" style={{ color: "var(--text-muted)" }}>Classificados por grupo</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, ...groupsList.map((group) => primaryPhase.participants.filter((participant) => participant.group === group).length))}
                  value={knockoutQualifiersPerGroup}
                  onChange={(event) => setKnockoutQualifiersPerGroup(Math.max(1, Number.parseInt(event.target.value, 10) || 1))}
                  className="w-24 border rounded px-3 py-2"
                  style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                />
              </label>}
              {!['copa-da-federacao', 'recopa'].includes(primaryPhase.competitionKey) && <label className="flex items-center gap-2 px-3 py-2 border rounded text-xs font-bold" style={{ borderColor: "var(--border)" }}>
                <input
                  type="checkbox"
                  checked={knockoutTwoLegged}
                  onChange={(event) => setKnockoutTwoLegged(event.target.checked)}
                />
                Ida e volta
              </label>}
              <button
                type="button"
                onClick={handlePrepareKnockout}
                className="px-4 py-2 rounded-md text-xs font-extrabold cursor-pointer"
                style={{ background: "var(--gold)", color: "#111" }}
              >
                Gerar mata-mata
              </button>
            </div>
          </div>

          {knockoutError && (
            <div className="rounded-md border border-red-500/50 bg-red-500/10 px-3 py-2 text-xs text-red-300" role="alert">
              {knockoutError}
            </div>
          )}

          {knockoutPreview && (
            <div className="rounded-lg border p-4 space-y-3" style={{ borderColor: "var(--accent)", background: "var(--surface-muted)" }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-extrabold">Prévia: {knockoutPreview.season.rounds[0]?.name}</div>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {knockoutPreview.qualifierNames.length} classificados · {knockoutPreview.season.matches.length} jogos/BYEs na rodada inicial
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={handleConfirmKnockout} className="px-4 py-2 rounded text-xs font-extrabold cursor-pointer" style={{ background: "var(--accent)", color: "#fff" }}>
                    Confirmar e criar mata-mata
                  </button>
                  <button type="button" onClick={() => setKnockoutPreview(null)} className="px-3 py-2 rounded border text-xs font-bold cursor-pointer" style={{ borderColor: "var(--border)" }}>
                    Cancelar
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1 text-xs" style={{ color: "var(--text-muted)" }}>
                {knockoutPreview.qualifierNames.map((name) => <div key={name}>{name}</div>)}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Manage / Simulation Controls */}
      {manageMode && (
        <section className="sports-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wider" style={{ color: "var(--gold)" }}>
                Edição Manual & Simulador (Elo + Poisson)
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Digite os placares diretamente nos jogos ao lado ou simule a rodada/temporada abaixo.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleSimulateSubset(new Set(visibleMatches.map((m) => m.id)))}
                style={{ background: "var(--accent)", color: "#fff" }}
                className="px-3 py-2 rounded-md text-xs font-bold cursor-pointer"
              >
                Simular {currentRound.name}
              </button>
              <button
                type="button"
                onClick={() => void persistMatchResults()}
                style={{ background: "var(--gold)", color: "#111" }}
                className="px-3 py-2 rounded-md text-xs font-extrabold cursor-pointer"
              >
                Salvar alterações
              </button>
              <button
                type="button"
                onClick={() =>
                  handleSimulateSubset(
                    new Set(displayMatchesSource.filter((m) => m.status === "scheduled").map((m) => m.id)),
                  )
                }
                style={{ borderColor: "var(--gold)", color: "var(--gold)" }}
                className="px-3 py-2 rounded-md border text-xs font-bold cursor-pointer"
              >
                Simular Jogos Pendentes
              </button>
              <button
                type="button"
                disabled={history.length === 0}
                onClick={handleUndo}
                style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
                className="px-3 py-2 rounded-md border text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                Desfazer ({history.length})
              </button>
            </div>
          </div>
          {persistenceStatus && (
            <div className="text-xs font-semibold" role="status" style={{ color: "var(--text-muted)" }}>
              {persistenceStatus}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <label className="space-y-1">
              <span className="font-semibold flex justify-between">
                <span>Mando de campo</span>
                <span>{Math.round(homeAdv * 100)}%</span>
              </span>
              <input type="range" min={0} max={0.35} step={0.01} value={homeAdv} onChange={(e) => setHomeAdv(Number(e.target.value))} className="w-full" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold flex justify-between">
                <span>Aleatoriedade</span>
                <span>{Math.round(randomness * 100)}%</span>
              </span>
              <input type="range" min={0} max={1} step={0.05} value={randomness} onChange={(e) => setRandomness(Number(e.target.value))} className="w-full" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold flex justify-between">
                <span>Probabilidade de zebras</span>
                <span>{Math.round(upsetFactor * 100)}%</span>
              </span>
              <input type="range" min={0} max={1} step={0.05} value={upsetFactor} onChange={(e) => setUpsetFactor(Number(e.target.value))} className="w-full" />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">Seed reproduzível</span>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value) || 1)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="w-full border rounded px-2 py-1 text-xs"
              />
            </label>
          </div>

          {pendingPreview && pendingPreview.phaseId === primaryPhase.id && (
            <div
              style={{ background: "color-mix(in srgb, var(--accent) 12%, transparent)", borderColor: "var(--accent)" }}
              className="border rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="text-xs font-semibold">
                Prévia de simulação gerada! Revise os placares antes de confirmar na classificação.
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    applyMatchesWithUndo(primaryPhase.id, pendingPreview.matches, `Simulação aplicada (seed ${seed - 1})`);
                    void persistMatchResults(pendingPreview.matches, primaryPhase, true);
                    setPendingPreview(null);
                  }}
                  style={{ background: "var(--accent)", color: "#fff" }}
                  className="px-3 py-1.5 rounded text-xs font-bold cursor-pointer"
                >
                  Confirmar Resultados
                </button>
                <button
                  type="button"
                  onClick={() => setPendingPreview(null)}
                  style={{ borderColor: "var(--border)" }}
                  className="px-3 py-1.5 rounded border text-xs font-bold cursor-pointer"
                >
                  Descartar
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* MAIN TAB: Table + Rounds + Knockout Bracket together */}
      {activeTab === "table" && (
        <div className="space-y-6">
          {yearPhases.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold" style={{ color: "var(--text-muted)" }}>
                Fase para edição/jogos:
              </span>
              {yearPhases.map((p, idx) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setActivePhaseIdx(idx);
                    setRoundIdx(0);
                    setRoundPickerOpen(false);
                  }}
                  className="px-3 py-1 rounded-md font-bold cursor-pointer"
                  style={{
                    background: idx === activePhaseIdx ? "var(--accent)" : "var(--surface)",
                    color: idx === activePhaseIdx ? "#fff" : "var(--text-muted)",
                    border: "1px solid var(--border)",
                  }}
                >
                  {p.format === "knockout" ? "Mata-Mata" : p.format === "groups" ? "Fase de Grupos" : "Liga"}
                </button>
              ))}
            </div>
          )}

          {primaryPhase.format !== "knockout" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Standings Table */}
              <section className="lg:col-span-7 sports-card overflow-hidden">
                <div className="px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: "var(--border)" }}>
                  <h2 className="text-sm font-extrabold uppercase tracking-wider">Classificação</h2>
                  {groupsList.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {groupsList.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setSelectedGroup(g)}
                          className="px-2.5 py-1 rounded text-xs font-bold cursor-pointer"
                          style={{
                            background: effectiveGroup === g ? "var(--accent)" : "var(--surface-muted)",
                            color: effectiveGroup === g ? "#fff" : "var(--text-muted)",
                          }}
                        >
                          Grupo {g}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="sports-table-wrap">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr style={{ borderColor: "var(--border)", color: "var(--text-muted)" }} className="border-b text-[11px] uppercase">
                        <th className="py-2.5 pl-3 pr-2 text-left sticky left-0 z-10" style={{ background: "var(--surface)" }}>
                          Classificação
                        </th>
                        <th className="py-2.5 px-2 text-center font-bold">P</th>
                        <th className="py-2.5 px-2 text-center">J</th>
                        <th className="py-2.5 px-2 text-center">V</th>
                        <th className="py-2.5 px-2 text-center">E</th>
                        <th className="py-2.5 px-2 text-center">D</th>
                        <th className="py-2.5 px-2 text-center">GP</th>
                        <th className="py-2.5 px-2 text-center">GC</th>
                        <th className="py-2.5 px-2 text-center">SG</th>
                        <th className="py-2.5 px-2 text-center">%</th>
                        <th className="py-2.5 pl-2 pr-3 text-center">Últ. Jogos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {standings.map((row) => {
                        const matchedRule = currentRules.find(
                          (r) => row.position >= r.fromPos && row.position <= r.toPos,
                        );
                        const zoneColor = matchedRule?.color ?? "transparent";

                        return (
                          <tr
                            key={row.participantId}
                            style={{ borderColor: "var(--border)" }}
                            className="border-b last:border-b-0 hover:opacity-90"
                          >
                            <td
                              className="py-2.5 pl-3 pr-2 sticky left-0 z-10"
                              style={{ background: "var(--surface)", borderLeft: `3px solid ${zoneColor}` }}
                            >
                              <div className="flex items-center gap-2 min-w-[140px] max-w-[210px]">
                                <span
                                  className="w-5 text-right font-extrabold shrink-0"
                                  style={{ color: zoneColor === "transparent" ? "var(--text-muted)" : zoneColor }}
                                >
                                  {row.position}
                                </span>
                                <ClubBadge url={row.badgeUrl} name={row.name} size={22} />
                                <Link href={`/clubes/${row.clubId}`} className="font-semibold truncate hover:underline">
                                  {row.name}
                                </Link>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-center font-extrabold">{row.points}</td>
                            <td className="py-2.5 px-2 text-center">{row.played}</td>
                            <td className="py-2.5 px-2 text-center">{row.wins}</td>
                            <td className="py-2.5 px-2 text-center">{row.draws}</td>
                            <td className="py-2.5 px-2 text-center">{row.losses}</td>
                            <td className="py-2.5 px-2 text-center">{row.goalsFor}</td>
                            <td className="py-2.5 px-2 text-center">{row.goalsAgainst}</td>
                            <td className="py-2.5 px-2 text-center">{row.goalDifference}</td>
                            <td className="py-2.5 px-2 text-center">{row.winRate}</td>
                            <td className="py-2.5 pl-2 pr-3">
                              <div className="flex items-center justify-center gap-1">
                                {row.form.map((f, idx) => (
                                  <span
                                    key={idx}
                                    title={f === "W" ? "Vitória" : f === "D" ? "Empate" : "Derrota"}
                                    className="w-2 h-2 rounded-full inline-block"
                                    style={{ background: f === "W" ? "var(--accent)" : f === "D" ? "#9ca3af" : "#ef4444" }}
                                  />
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {currentRules.length > 0 && (
                  <div className="px-4 py-3 flex flex-wrap gap-4 text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {currentRules.map((rule) => (
                      <span key={rule.id} className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: rule.color }} />
                        {rule.fromPos}º–{rule.toPos}º: {rule.destination}
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* Matches Sidebar with Clean Dropdown Grid Round Picker (No horizontal scrollbar!) */}
              <section className="lg:col-span-5 sports-card overflow-visible">
                <div className="px-4 py-3 border-b flex items-center justify-between relative" style={{ borderColor: "var(--border)" }}>
                  <button
                    type="button"
                    disabled={safeRoundIdx <= 0}
                    onClick={() => setRoundIdx((i) => Math.max(0, i - 1))}
                    className="px-2 py-1 rounded text-base font-extrabold disabled:opacity-30 cursor-pointer"
                    style={{ color: "var(--accent)" }}
                    aria-label="Rodada anterior"
                  >
                    ‹
                  </button>

                  <button
                    type="button"
                    onClick={() => setRoundPickerOpen((o) => !o)}
                    className="px-3 py-1.5 rounded-md text-xs sm:text-sm font-extrabold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                    style={{ background: "var(--surface-muted)" }}
                  >
                    <span>{currentRound.name}</span>
                    <span className="text-[10px]">⌄</span>
                  </button>

                  <button
                    type="button"
                    disabled={safeRoundIdx >= rounds.length - 1}
                    onClick={() => setRoundIdx((i) => Math.min(rounds.length - 1, i + 1))}
                    className="px-2 py-1 rounded text-base font-extrabold disabled:opacity-30 cursor-pointer"
                    style={{ color: "var(--accent)" }}
                    aria-label="Próxima rodada"
                  >
                    ›
                  </button>

                  {roundPickerOpen && rounds.length > 1 && (
                    <div
                      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                      className="absolute left-3 right-3 top-14 z-20 border rounded-lg p-3 shadow-xl grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-64 overflow-y-auto"
                    >
                      {rounds.map((r, idx) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setRoundIdx(idx);
                            setRoundPickerOpen(false);
                          }}
                          className="px-2 py-1.5 rounded text-[11px] font-bold text-center cursor-pointer"
                          style={{
                            background: idx === safeRoundIdx ? "var(--accent)" : "var(--surface-muted)",
                            color: idx === safeRoundIdx ? "#fff" : "var(--text)",
                          }}
                        >
                          {r.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold"
                  style={{ borderColor: "var(--border)", color: "var(--text-muted)", background: "var(--surface-muted)" }}
                >
                  <div className="flex flex-wrap gap-3">
                    <span>{roundStats.total} jogos</span>
                    <span>{roundStats.draws} empates</span>
                    <span>{roundStats.goals} gols</span>
                    <span>{roundStats.avg} média</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setManageMode((value) => !value)}
                    className="font-bold cursor-pointer"
                    style={{ color: "var(--gold)" }}
                  >
                    {manageMode ? "Concluir edição" : "✎ Editar placares"}
                  </button>
                </div>

                <div className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {visibleMatches.map((m) => {
                    const h = participantMap.get(m.homeTeamId);
                    const a = participantMap.get(m.awayTeamId);

                    if (m.status === "bye") {
                      return (
                        <div key={m.id} className="px-4 py-3 text-xs flex items-center justify-between">
                          <span className="font-semibold">{h?.name ?? m.homeTeamId}</span>
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded" style={{ background: "var(--surface-muted)", color: "var(--text-muted)" }}>
                            BYE
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div key={m.id} className="px-4 py-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center justify-end gap-2 flex-1 min-w-0 text-right">
                            <span className="font-semibold truncate">{h?.name ?? m.homeTeamId}</span>
                            <ClubBadge url={h?.badgeUrl ?? null} name={h?.name ?? "?"} size={22} />
                          </div>

                          {manageMode ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <input
                                type="number"
                                min={0}
                                value={m.homeScore ?? ""}
                                onChange={(e) => handleManualScore(m.id, "home", e.target.value)}
                                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                                className="w-10 text-center border rounded py-1 font-extrabold text-xs"
                              />
                              <span style={{ color: "var(--text-muted)" }}>×</span>
                              <input
                                type="number"
                                min={0}
                                value={m.awayScore ?? ""}
                                onChange={(e) => handleManualScore(m.id, "away", e.target.value)}
                                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                                className="w-10 text-center border rounded py-1 font-extrabold text-xs"
                              />
                            </div>
                          ) : (
                            <div className="px-2 py-1 rounded font-extrabold text-sm shrink-0" style={{ background: "var(--surface-muted)" }}>
                              {m.status === "played" ? `${m.homeScore} × ${m.awayScore}` : "×"}
                            </div>
                          )}

                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <ClubBadge url={a?.badgeUrl ?? null} name={a?.name ?? "?"} size={22} />
                            <span className="font-semibold truncate">{a?.name ?? m.awayTeamId}</span>
                          </div>
                        </div>

                        {manageMode && (
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => handleSimulateSubset(new Set([m.id]))}
                              className="text-[11px] font-bold cursor-pointer"
                              style={{ color: "var(--accent)" }}
                            >
                              Simular esta partida
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* Knockout Bracket integrated in the same year view! */}
          {primaryPhase.format === "knockout" && (
            <section className="sports-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-extrabold uppercase" style={{ color: "var(--gold)" }}>
                    Simulação do mata-mata
                  </div>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {currentRound.name} · {visibleMatches.filter((match) => match.status === "scheduled").length} jogo(s) pendente(s)
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={safeRoundIdx <= 0}
                    onClick={() => setRoundIdx((index) => Math.max(0, index - 1))}
                    className="px-3 py-2 rounded border text-xs font-bold disabled:opacity-40 cursor-pointer"
                    style={{ borderColor: "var(--border)" }}
                  >
                    Rodada anterior
                  </button>
                  <button
                    type="button"
                    disabled={safeRoundIdx >= rounds.length - 1}
                    onClick={() => setRoundIdx((index) => Math.min(rounds.length - 1, index + 1))}
                    className="px-3 py-2 rounded border text-xs font-bold disabled:opacity-40 cursor-pointer"
                    style={{ borderColor: "var(--border)" }}
                  >
                    Próxima rodada
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSimulateSubset(new Set(visibleMatches.filter((match) => match.status === "scheduled").map((match) => match.id)))}
                    className="px-3 py-2 rounded text-xs font-extrabold cursor-pointer"
                    style={{ background: "var(--accent)", color: "#fff" }}
                  >
                    Simular {currentRound.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => setManageMode((value) => !value)}
                    className="px-3 py-2 rounded border text-xs font-extrabold cursor-pointer"
                    style={{ borderColor: "var(--gold)", color: "var(--gold)" }}
                  >
                    {manageMode ? "Fechar resultados" : "Colocar resultados"}
                  </button>
                </div>
              </div>

              {manageMode && (
                <div className="space-y-2">
                  {visibleMatches.filter((match) => match.status !== "bye").map((match) => {
                    const home = participantMap.get(match.homeTeamId);
                    const away = participantMap.get(match.awayTeamId);
                    const needsPenalties = matchRequiresPenalties(primaryPhase, currentMatches, match.id);
                    return (
                      <div key={match.id} className="border rounded-lg p-3 space-y-2" style={{ borderColor: "var(--border)" }}>
                        <div className="flex items-center justify-center gap-2 text-xs">
                          <span className="w-40 text-right font-bold truncate">{home?.name ?? match.homeTeamId}</span>
                          <input
                            aria-label={`Gols de ${home?.name ?? match.homeTeamId}`}
                            type="number"
                            min={0}
                            value={match.homeScore ?? ""}
                            onChange={(event) => handleManualScore(match.id, "home", event.target.value)}
                            className="w-12 border rounded px-2 py-1 text-center font-extrabold"
                            style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                          />
                          <span>×</span>
                          <input
                            aria-label={`Gols de ${away?.name ?? match.awayTeamId}`}
                            type="number"
                            min={0}
                            value={match.awayScore ?? ""}
                            onChange={(event) => handleManualScore(match.id, "away", event.target.value)}
                            className="w-12 border rounded px-2 py-1 text-center font-extrabold"
                            style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                          />
                          <span className="w-40 font-bold truncate">{away?.name ?? match.awayTeamId}</span>
                        </div>
                        {needsPenalties && (
                          <div className="flex items-center justify-center gap-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                            <span>Pênaltis:</span>
                            <input
                              aria-label={`Pênaltis de ${home?.name ?? match.homeTeamId}`}
                              type="number"
                              min={0}
                              value={match.homePenalties ?? ""}
                              onChange={(event) => handleManualPenalties(match.id, "home", event.target.value)}
                              className="w-12 border rounded px-2 py-1 text-center font-bold"
                              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                            />
                            <span>×</span>
                            <input
                              aria-label={`Pênaltis de ${away?.name ?? match.awayTeamId}`}
                              type="number"
                              min={0}
                              value={match.awayPenalties ?? ""}
                              onChange={(event) => handleManualPenalties(match.id, "away", event.target.value)}
                              className="w-12 border rounded px-2 py-1 text-center font-bold"
                              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => void persistMatchResults(currentMatches, primaryPhase, false, currentRound.id)}
                      className="px-4 py-2 rounded text-xs font-extrabold cursor-pointer"
                      style={{ background: "var(--gold)", color: "#111" }}
                    >
                      Salvar resultados e avançar
                    </button>
                  </div>
                </div>
              )}

              {pendingPreview?.phaseId === primaryPhase.id && (
                <div className="border rounded-lg p-3 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: "var(--accent)" }}>
                  <span className="text-xs font-semibold">Resultados simulados. Confirme para salvar e avançar o chaveamento.</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        applyMatchesWithUndo(primaryPhase.id, pendingPreview.matches, `Simulação do mata-mata (seed ${seed - 1})`);
                        void persistMatchResults(pendingPreview.matches, primaryPhase, true);
                        setPendingPreview(null);
                      }}
                      className="px-3 py-2 rounded text-xs font-extrabold cursor-pointer"
                      style={{ background: "var(--gold)", color: "#111" }}
                    >
                      Confirmar resultados
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingPreview(null)}
                      className="px-3 py-2 rounded border text-xs font-bold cursor-pointer"
                      style={{ borderColor: "var(--border)" }}
                    >
                      Descartar
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {knockoutPhases.length > 0 && (
            <section className="sports-card overflow-hidden">
              <div className="px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: "var(--border)" }}>
                <h2 className="text-sm font-extrabold uppercase tracking-wider" style={{ color: "var(--gold)" }}>
                  Chaveamento Mata-Mata ({selectedYear})
                </h2>
              </div>
              {knockoutPhases.map((kp) => (
                <KnockoutBracket
                  key={kp.id}
                  season={kp}
                  matches={matchesByPhase[kp.id] ?? kp.matches}
                />
              ))}
            </section>
          )}
        </div>
      )}

      {/* TAB: Regulation & Configurable Qualification Slots */}
      {activeTab === "rules" && (
        <section className="sports-card p-5 space-y-5">
          <div>
            <h2 className="text-base font-extrabold">Regulamento & Vagas por Posição</h2>
            <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
              Defina quais posições se classificam para Estadores, Pré-Estadores, Copa de Prata, Copa de Bronze, Acesso ou Rebaixamento.
            </p>
          </div>

          <div className="space-y-2">
            {currentRules.length === 0 && (
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                Nenhuma vaga configurada ainda para esta fase. Adicione abaixo.
              </div>
            )}
            {currentRules.map((r) => (
              <div
                key={r.id}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="border rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-sm inline-block" style={{ background: r.color }} />
                  <strong>
                    {r.fromPos}º ao {r.toPos}º lugar
                  </strong>
                  <span style={{ color: "var(--text-muted)" }}>→</span>
                  <span className="font-bold">{r.destination}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setRulesByPhase((prev) => ({
                      ...prev,
                      [primaryPhase.id]: (prev[primaryPhase.id] ?? []).filter((x) => x.id !== r.id),
                    }))
                  }
                  className="text-red-400 font-bold cursor-pointer"
                >
                  Remover
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-3 border-t text-xs items-end" style={{ borderColor: "var(--border)" }}>
            <label className="space-y-1">
              <span className="font-bold">Posição inicial</span>
              <input
                type="number"
                min={1}
                value={newRuleFrom}
                onChange={(e) => setNewRuleFrom(Number(e.target.value) || 1)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="w-full border rounded px-2 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold">Posição final</span>
              <input
                type="number"
                min={1}
                value={newRuleTo}
                onChange={(e) => setNewRuleTo(Number(e.target.value) || 1)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="w-full border rounded px-2 py-1.5"
              />
            </label>
            <label className="space-y-1 col-span-2 sm:col-span-1">
              <span className="font-bold">Vai para</span>
              <select
                value={newRuleDest}
                onChange={(e) => setNewRuleDest(e.target.value)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="w-full border rounded px-2 py-1.5 font-semibold"
              >
                {DESTINATION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-bold">Cor</span>
              <select
                value={newRuleColor}
                onChange={(e) => setNewRuleColor(e.target.value)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="w-full border rounded px-2 py-1.5 font-semibold"
              >
                <option value="var(--zone-direct)">Azul (Direto/Acesso)</option>
                <option value="var(--zone-playoff)">Ciano (Pré-Estadores)</option>
                <option value="var(--zone-silver)">Prateado (Copa de Prata)</option>
                <option value="var(--zone-relegation)">Vermelho (Rebaixamento)</option>
                <option value="var(--gold)">Dourado (Título/Especial)</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                const rule: QualificationSlotRule = {
                  id: `rule-${Date.now()}`,
                  fromPos: Math.min(newRuleFrom, newRuleTo),
                  toPos: Math.max(newRuleFrom, newRuleTo),
                  destination: newRuleDest,
                  color: newRuleColor,
                };
                setRulesByPhase((prev) => ({
                  ...prev,
                  [primaryPhase.id]: [...(prev[primaryPhase.id] ?? []), rule],
                }));
              }}
              style={{ background: "var(--accent)", color: "#fff" }}
              className="px-3 py-1.5 rounded font-bold cursor-pointer"
            >
              + Adicionar Vaga
            </button>
          </div>
        </section>
      )}

      {/* TAB: Archive */}
      {activeTab === "champions" && (
        <section className="sports-card p-5 space-y-3">
          <h2 className="text-base font-extrabold">Edições e Fases Arquivadas</h2>
          <div className="divide-y" style={{ borderColor: "var(--border)" }}>
            {seasonsList.map((s) => {
              const parsed = parseCategoryAndYear(s);
              return (
                <div key={s.id} className="py-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-sm">{s.label}</div>
                    <div style={{ color: "var(--text-muted)" }}>
                      {parsed.category} · {parsed.year} · {s.participants.length} participantes · {s.matches.length} partidas
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory(parsed.category);
                      setSelectedYear(parsed.year);
                      setActiveTab("table");
                    }}
                    className="px-3 py-1.5 rounded font-bold cursor-pointer"
                    style={{ background: "var(--surface-muted)", color: "var(--accent)" }}
                  >
                    Abrir →
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {manageMode && history.length > 0 && (
        <section className="sports-card p-4 space-y-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
            Histórico de Alterações
          </h3>
          <ul className="space-y-1 text-xs">
            {history.map((h) => (
              <li key={h.id} style={{ color: "var(--text-muted)" }}>
                [{h.at}] {h.description}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
