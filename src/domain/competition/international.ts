export const INTERNATIONAL_SLOT_PLAN = {
  estadoresDirect: 37,
  preEstadores: 32,
  copaPrataDirect: 35,
  copaBronze: 32,
  estadoresTotal: 56,
  copaPrataTotal: 48,
  copaBronzeTotal: 32,
  preEstadoresToEstadores: 19,
  preEstadoresToCopaPrata: 13,
  recopaParticipants: 26,
} as const;

export type InternationalClubCompetition =
  | "estadores"
  | "pre-estadores"
  | "copa-de-prata"
  | "copa-de-bronze"
  | "recopa";

export interface InternationalClubCandidate {
  clubId: string;
  federationCode: string;
  divisionLevel: number;
  position: number;
  active: boolean;
  performanceScore?: number;
  coefficient?: number;
}

export interface PreEstadoresCandidate extends InternationalClubCandidate {
  firstRoundWinner: boolean;
  pointsPerMatch: number;
  goalDifference: number;
  goalsFor: number;
  previousPhasePerformance: number;
  overallPerformance: number;
}

export interface InternationalAllocation {
  estadores: InternationalClubCandidate[];
  preEstadores: InternationalClubCandidate[];
  copaPrata: InternationalClubCandidate[];
  copaBronze: InternationalClubCandidate[];
}

function uniqueActive(candidates: readonly InternationalClubCandidate[]): InternationalClubCandidate[] {
  const result: InternationalClubCandidate[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate.active || seen.has(candidate.clubId)) continue;
    seen.add(candidate.clubId);
    result.push(candidate);
  }
  return result;
}

/**
 * Produces a merit-ordered direct allocation. This is a domain guard and
 * proposal engine: it never invents clubs or substitutes an unavailable
 * federation with an unrelated club.
 */
export function allocateInternationalSlots(
  candidates: readonly InternationalClubCandidate[],
): InternationalAllocation {
  const pool = uniqueActive(candidates).sort((a, b) =>
    a.divisionLevel - b.divisionLevel
    || a.position - b.position
    || (b.coefficient ?? 0) - (a.coefficient ?? 0)
    || (b.performanceScore ?? 0) - (a.performanceScore ?? 0)
    || a.clubId.localeCompare(b.clubId),
  );

  const estadoresDirect = pool.slice(0, INTERNATIONAL_SLOT_PLAN.estadoresDirect);
  const afterEstadores = pool.filter((candidate) =>
    !estadoresDirect.some((selected) => selected.clubId === candidate.clubId),
  );
  const preEstadores = afterEstadores.slice(0, INTERNATIONAL_SLOT_PLAN.preEstadores);
  const afterPre = afterEstadores.filter((candidate) =>
    !preEstadores.some((selected) => selected.clubId === candidate.clubId),
  );
  const copaPrataDirect = afterPre.slice(0, INTERNATIONAL_SLOT_PLAN.copaPrataDirect);
  const afterPrata = afterPre.filter((candidate) =>
    !copaPrataDirect.some((selected) => selected.clubId === candidate.clubId),
  );
  const copaBronze = afterPrata.slice(0, INTERNATIONAL_SLOT_PLAN.copaBronze);

  validateInternationalAllocation({
    estadores: estadoresDirect,
    preEstadores,
    copaPrata: copaPrataDirect,
    copaBronze,
  });
  return {
    estadores: estadoresDirect,
    preEstadores,
    copaPrata: copaPrataDirect,
    copaBronze,
  };
}

export function validateInternationalAllocation(allocation: {
  estadores: readonly InternationalClubCandidate[];
  preEstadores: readonly InternationalClubCandidate[];
  copaPrata: readonly InternationalClubCandidate[];
  copaBronze: readonly InternationalClubCandidate[];
}): void {
  if (allocation.estadores.length !== INTERNATIONAL_SLOT_PLAN.estadoresDirect) {
    throw new Error(`Estadores diretos devem ser 37; encontrados ${allocation.estadores.length}.`);
  }
  if (allocation.preEstadores.length !== INTERNATIONAL_SLOT_PLAN.preEstadores) {
    throw new Error(`Pré-Estadores deve ter 32 participantes; encontrados ${allocation.preEstadores.length}.`);
  }
  if (allocation.copaPrata.length !== INTERNATIONAL_SLOT_PLAN.copaPrataDirect) {
    throw new Error(`Copa de Prata direta deve ter 35 clubes; encontrados ${allocation.copaPrata.length}.`);
  }
  if (allocation.copaBronze.length !== INTERNATIONAL_SLOT_PLAN.copaBronze) {
    throw new Error(`Copa de Bronze deve ter 32 clubes; encontrados ${allocation.copaBronze.length}.`);
  }

  const all = [
    ...allocation.estadores,
    ...allocation.preEstadores,
    ...allocation.copaPrata,
    ...allocation.copaBronze,
  ];
  if (new Set(all.map((candidate) => candidate.clubId)).size !== all.length) {
    throw new Error("Uma vaga internacional foi atribuída ao mesmo clube mais de uma vez.");
  }
}

export function rankPreEstadoresEliminations(
  candidates: readonly PreEstadoresCandidate[],
): PreEstadoresCandidate[] {
  return [...candidates].sort((a, b) =>
    Number(b.firstRoundWinner) - Number(a.firstRoundWinner)
    || b.pointsPerMatch - a.pointsPerMatch
    || b.goalDifference - a.goalDifference
    || b.goalsFor - a.goalsFor
    || b.previousPhasePerformance - a.previousPhasePerformance
    || b.overallPerformance - a.overallPerformance
    || a.clubId.localeCompare(b.clubId),
  );
}

export function distributePreEstadores(
  ranked: readonly PreEstadoresCandidate[],
): { estadores: PreEstadoresCandidate[]; copaPrata: PreEstadoresCandidate[] } {
  if (ranked.length !== INTERNATIONAL_SLOT_PLAN.preEstadores) {
    throw new Error(`Pré-Estadores deve conter 32 clubes; recebidos ${ranked.length}.`);
  }
  return {
    estadores: [...ranked].slice(0, INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores),
    copaPrata: [...ranked].slice(INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores),
  };
}

export function validateFinalInternationalTotals(
  estadoresFinal: readonly InternationalClubCandidate[],
  copaPrataFinal: readonly InternationalClubCandidate[],
  copaBronzeFinal: readonly InternationalClubCandidate[],
): void {
  if (estadoresFinal.length !== INTERNATIONAL_SLOT_PLAN.estadoresTotal) {
    throw new Error(`Estadores deve finalizar com 56 clubes; encontrados ${estadoresFinal.length}.`);
  }
  if (copaPrataFinal.length !== INTERNATIONAL_SLOT_PLAN.copaPrataTotal) {
    throw new Error(`Copa de Prata deve finalizar com 48 clubes; encontrados ${copaPrataFinal.length}.`);
  }
  if (copaBronzeFinal.length !== INTERNATIONAL_SLOT_PLAN.copaBronzeTotal) {
    throw new Error(`Copa de Bronze deve finalizar com 32 clubes; encontrados ${copaBronzeFinal.length}.`);
  }
  const all = [...estadoresFinal, ...copaPrataFinal, ...copaBronzeFinal];
  if (new Set(all.map((candidate) => candidate.clubId)).size !== all.length) {
    throw new Error("As três competições principais possuem participante duplicado.");
  }
}
