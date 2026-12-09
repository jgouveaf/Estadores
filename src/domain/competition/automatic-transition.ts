import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";
import { computeDivisionStandings } from "./season-plan";
import { buildRecopaParticipants, isPhaseComplete, type SlotClub } from "./slot-allocation";

export interface InternationalChampions {
  estadores: SlotClub | null;
  prata: SlotClub | null;
  bronze: SlotClub | null;
}

export function championForPhase(
  phase: UniverseSeason,
  matches: readonly UniverseMatch[],
): SlotClub | null {
  if (!isPhaseComplete(matches)) return null;
  const standings = computeDivisionStandings(phase, matches);
  const champion = standings[0];
  if (!champion) return null;
  return {
    clubId: champion.clubId,
    federationCode: "",
    divisionLevel: 1,
    position: 1,
    active: true,
    performanceScore: champion.points,
    coefficient: 0,
  };
}

export function automaticRecopa(champions: InternationalChampions): SlotClub[] {
  return buildRecopaParticipants(
    champions.estadores,
    champions.prata,
    champions.bronze,
  );
}
