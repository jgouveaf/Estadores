export interface SlotClub {
  clubId: string;
  federationCode: string;
  divisionLevel: number;
  position: number;
  active: boolean;
  performanceScore: number;
  coefficient: number;
}

export interface SlotAllocation {
  estadoresDirect: SlotClub[];
  preEstadores: SlotClub[];
  copaPrataDirect: SlotClub[];
  copaBronze: SlotClub[];
  preToEstadores: SlotClub[];
  preToCopaPrata: SlotClub[];
  estadoresFinal: SlotClub[];
  copaPrataFinal: SlotClub[];
  copaBronzeFinal: SlotClub[];
}

export const SLOT_LIMITS = {
  estadoresDirect: 37,
  preEstadores: 32,
  copaPrataDirect: 35,
  copaBronze: 32,
  estadoresFinal: 56,
  copaPrataFinal: 48,
  copaBronzeFinal: 32,
  preToEstadores: 19,
  preToCopaPrata: 13,
} as const;

function compareMerit(left: SlotClub, right: SlotClub): number {
  return left.divisionLevel - right.divisionLevel
    || left.position - right.position
    || right.coefficient - left.coefficient
    || right.performanceScore - left.performanceScore
    || left.clubId.localeCompare(right.clubId);
}

function dedupeActive(clubs: readonly SlotClub[]): SlotClub[] {
  const seen = new Set<string>();
  return clubs.filter((club) => {
    if (!club.active || seen.has(club.clubId)) return false;
    seen.add(club.clubId);
    return true;
  });
}

export function allocateInternationalSlots(
  allClubs: readonly SlotClub[],
  preCandidates?: readonly SlotClub[],
): SlotAllocation {
  const pool = dedupeActive(allClubs).sort(compareMerit);
  const estadoresDirect = pool.slice(0, SLOT_LIMITS.estadoresDirect);
  const used = new Set(estadoresDirect.map((club) => club.clubId));

  const prePool = dedupeActive(preCandidates ?? pool.filter((club) => !used.has(club.clubId)))
    .sort(compareMerit);
  const preEstadores = prePool.slice(0, SLOT_LIMITS.preEstadores);
  const preUsed = new Set(preEstadores.map((club) => club.clubId));

  const prataCandidates = pool.filter((club) => !used.has(club.clubId) && !preUsed.has(club.clubId));
  const copaPrataDirect = prataCandidates.slice(0, SLOT_LIMITS.copaPrataDirect);
  const prataUsed = new Set(copaPrataDirect.map((club) => club.clubId));

  const bronzeCandidates = pool.filter((club) =>
    !used.has(club.clubId) && !preUsed.has(club.clubId) && !prataUsed.has(club.clubId),
  );
  const copaBronze = bronzeCandidates.slice(0, SLOT_LIMITS.copaBronze);

  const rankedPre = [...preEstadores].sort((left, right) =>
    right.performanceScore - left.performanceScore
    || right.coefficient - left.coefficient
    || right.position * -1 - left.position * -1,
  );
  const preToEstadores = rankedPre.slice(0, SLOT_LIMITS.preToEstadores);
  const preToCopaPrata = rankedPre.slice(SLOT_LIMITS.preToEstadores);
  const estadoresFinal = [...estadoresDirect, ...preToEstadores];
  const copaPrataFinal = [...copaPrataDirect, ...preToCopaPrata];
  const copaBronzeFinal = [...copaBronze];

  validateAllocation({
    estadoresDirect,
    preEstadores,
    copaPrataDirect,
    copaBronze,
    preToEstadores,
    preToCopaPrata,
    estadoresFinal,
    copaPrataFinal,
    copaBronzeFinal,
  });
  return {
    estadoresDirect,
    preEstadores,
    copaPrataDirect,
    copaBronze,
    preToEstadores,
    preToCopaPrata,
    estadoresFinal,
    copaPrataFinal,
    copaBronzeFinal,
  };
}

export function validateAllocation(allocation: SlotAllocation): void {
  if (allocation.estadoresDirect.length !== SLOT_LIMITS.estadoresDirect)
    throw new Error("Estadores diretos: 37 obrigatórios.");
  if (allocation.preEstadores.length !== SLOT_LIMITS.preEstadores)
    throw new Error("Pré-Estadores: 32 obrigatórios.");
  if (allocation.copaPrataDirect.length !== SLOT_LIMITS.copaPrataDirect)
    throw new Error("Copa de Prata direta: 35 obrigatórios.");
  if (allocation.copaBronze.length !== SLOT_LIMITS.copaBronze)
    throw new Error("Copa de Bronze: 32 obrigatórios.");
  if (allocation.preToEstadores.length !== SLOT_LIMITS.preToEstadores)
    throw new Error("Pré-Estadores→Estadores: 19 obrigatórios.");
  if (allocation.preToCopaPrata.length !== SLOT_LIMITS.preToCopaPrata)
    throw new Error("Pré-Estadores→Prata: 13 obrigatórios.");
  if (allocation.estadoresFinal.length !== SLOT_LIMITS.estadoresFinal)
    throw new Error("Estadores final: 56 obrigatórios.");
  if (allocation.copaPrataFinal.length !== SLOT_LIMITS.copaPrataFinal)
    throw new Error("Copa de Prata final: 48 obrigatórios.");
  if (allocation.copaBronzeFinal.length !== SLOT_LIMITS.copaBronzeFinal)
    throw new Error("Copa de Bronze final: 32 obrigatórios.");

  const all = [
    ...allocation.estadoresFinal,
    ...allocation.copaPrataFinal,
    ...allocation.copaBronzeFinal,
  ];
  if (new Set(all.map((club) => club.clubId)).size !== all.length)
    throw new Error("Participante duplicado nas competições principais.");
}

export function buildRecopaParticipants(
  estadoresChampion: SlotClub | null,
  prataChampion: SlotClub | null,
  bronzeChampion: SlotClub | null,
): SlotClub[] {
  return [estadoresChampion, prataChampion, bronzeChampion]
    .filter((club): club is SlotClub => Boolean(club))
    .filter((club, index, clubs) =>
      clubs.findIndex((candidate) => candidate.clubId === club.clubId) === index,
    );
}

export function isPhaseComplete(matches: readonly { status: string }[]): boolean {
  return matches.length > 0
    && matches.every((match) => match.status === "played" || match.status === "bye");
}
