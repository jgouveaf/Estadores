import { INTERNATIONAL_SLOT_PLAN } from "./international";

export interface FederationQuota {
  federationCode: string;
  editionYear: number;
  directSlots: number;
  preEstadoresSlots: number;
  federationCupSlots: number;
  copaBronzeSlots?: number;
  preAdvanceSlots?: number;
}

export interface FederationPerformanceScore {
  federationCode: string;
  coefficient: number;
}

export function allocateSlotsByFederationPerformance(
  performance: readonly FederationPerformanceScore[],
  totalSlots: number,
  minimumPerFederation = 1,
): Array<{ federationCode: string; slots: number }> {
  const sorted = [...performance].sort((left, right) =>
    left.federationCode.localeCompare(right.federationCode),
  );
  if (sorted.length === 0 || new Set(sorted.map((entry) => entry.federationCode)).size !== sorted.length) {
    throw new Error("A distribuição exige federações únicas.");
  }
  if (
    !Number.isInteger(totalSlots)
    || !Number.isInteger(minimumPerFederation)
    || minimumPerFederation < 1
    || totalSlots < sorted.length * minimumPerFederation
  ) {
    throw new Error("O total de vagas não comporta o mínimo garantido por federação.");
  }
  if (sorted.some((entry) => !Number.isFinite(entry.coefficient) || entry.coefficient < 0)) {
    throw new Error("Coeficiente federativo inválido.");
  }
  const totalWeight = sorted.reduce((sum, entry) => sum + entry.coefficient, 0);
  if (totalWeight <= 0) throw new Error("Não há coeficientes positivos para distribuir as vagas.");

  const remainingSlots = totalSlots - sorted.length * minimumPerFederation;
  const shares = sorted.map((entry) => ({
    federationCode: entry.federationCode,
    coefficient: entry.coefficient,
    share: remainingSlots * entry.coefficient / totalWeight,
  }));
  const quotas = new Map(shares.map((entry) => [
    entry.federationCode,
    minimumPerFederation + Math.floor(entry.share),
  ]));
  let unassignedSlots = totalSlots - [...quotas.values()].reduce((sum, count) => sum + count, 0);
  const remainderOrder = [...shares].sort((left, right) =>
    (right.share - Math.floor(right.share)) - (left.share - Math.floor(left.share))
    || right.coefficient - left.coefficient
    || left.federationCode.localeCompare(right.federationCode),
  );
  for (const entry of remainderOrder) {
    if (unassignedSlots === 0) break;
    quotas.set(entry.federationCode, (quotas.get(entry.federationCode) ?? 0) + 1);
    unassignedSlots -= 1;
  }

  return sorted.map(({ federationCode }) => ({
    federationCode,
    slots: quotas.get(federationCode) ?? minimumPerFederation,
  }));
}

export function allocateInternationalFederationQuotas(
  performance: readonly FederationPerformanceScore[],
  editionYear: number,
): FederationQuota[] {
  const competitionSlots = [
    { field: "directSlots", total: INTERNATIONAL_SLOT_PLAN.estadoresDirect },
    { field: "preEstadoresSlots", total: INTERNATIONAL_SLOT_PLAN.preEstadores },
    { field: "federationCupSlots", total: INTERNATIONAL_SLOT_PLAN.copaPrataDirect },
    { field: "copaBronzeSlots", total: INTERNATIONAL_SLOT_PLAN.copaBronze },
  ] as const;
  const allocations = new Map(
    performance.map(({ federationCode }) => [
      federationCode,
      {
        federationCode,
        editionYear,
        directSlots: 0,
        preEstadoresSlots: 0,
        federationCupSlots: 0,
        copaBronzeSlots: 0,
      },
    ]),
  );
  for (const { field, total } of competitionSlots) {
    for (const quota of allocateSlotsByFederationPerformance(performance, total)) {
      const federationQuota = allocations.get(quota.federationCode);
      if (!federationQuota) throw new Error(`Federação sem quota-base: ${quota.federationCode}.`);
      federationQuota[field] = quota.slots;
    }
  }
  return [...allocations.values()].sort((left, right) =>
    left.federationCode.localeCompare(right.federationCode),
  );
}

export interface FederationStandingClub {
  federationCode: string;
  year: number;
  clubId: string;
  name: string;
  badgeUrl: string | null;
  position?: number;
}

export type InternationalTarget =
  | "estadores"
  | "pre-estadores"
  | "federation-cup"
  | "copa-de-prata"
  | "copa-de-bronze"
  | "recopa";

export interface InternationalSelection {
  target: InternationalTarget;
  editionYear: number;
  clubs: FederationStandingClub[];
  missingFederations: string[];
}

export interface ApprovedPreEstadoresAdvancement {
  editionYear: number;
  estadoresClubIds: string[];
  copaPrataClubIds: string[];
}

export type DirectInternationalDestination =
  | "estadores"
  | "pre-estadores"
  | "copa-de-prata"
  | "copa-de-bronze";

export interface ApprovedDirectInternationalAllocation {
  editionYear: number;
  assignments: Array<{ clubId: string; destination: DirectInternationalDestination }>;
}

export interface InternationalPlacementRange {
  fromPos: number;
  toPos: number;
  destination: DirectInternationalDestination;
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function parseApprovedDirectInternationalAllocation(
  distribution: unknown,
  editionYear: number,
): ApprovedDirectInternationalAllocation | null {
  const direct = objectRecord(objectRecord(distribution).direct);
  const destinations: Array<{
    key: string;
    destination: DirectInternationalDestination;
    expected: number;
  }> = [
    { key: "estadores", destination: "estadores", expected: INTERNATIONAL_SLOT_PLAN.estadoresDirect },
    { key: "preEstadores", destination: "pre-estadores", expected: INTERNATIONAL_SLOT_PLAN.preEstadores },
    { key: "copaPrataDirect", destination: "copa-de-prata", expected: INTERNATIONAL_SLOT_PLAN.copaPrataDirect },
    { key: "copaBronze", destination: "copa-de-bronze", expected: INTERNATIONAL_SLOT_PLAN.copaBronze },
  ];
  const assignments: ApprovedDirectInternationalAllocation["assignments"] = [];
  for (const { key, destination, expected } of destinations) {
    const clubIds = direct[key];
    if (
      !Array.isArray(clubIds)
      || clubIds.length !== expected
      || !clubIds.every((clubId) => typeof clubId === "string" && clubId.trim().length > 0)
    ) return null;
    assignments.push(...(clubIds as string[]).map((clubId) => ({ clubId, destination })));
  }
  if (new Set(assignments.map((entry) => entry.clubId)).size !== assignments.length) return null;
  return { editionYear, assignments };
}

export function rangesFromApprovedDirectAllocation(
  rankedClubs: readonly Pick<FederationStandingClub, "clubId" | "position">[],
  assignments: readonly ApprovedDirectInternationalAllocation["assignments"][number][],
  participantCount: number,
): InternationalPlacementRange[] {
  const destinationByClub = new Map(assignments.map((assignment) => [
    assignment.clubId,
    assignment.destination,
  ]));
  const placed = rankedClubs
    .filter((club): club is typeof club & { position: number } =>
      Number.isInteger(club.position)
      && (club.position as number) >= 1
      && (club.position as number) <= participantCount
      && destinationByClub.has(club.clubId),
    )
    .map((club) => ({
      position: club.position,
      destination: destinationByClub.get(club.clubId)!,
    }))
    .sort((left, right) => left.position - right.position);
  const ranges: InternationalPlacementRange[] = [];
  for (const placement of placed) {
    const previous = ranges[ranges.length - 1];
    if (
      previous
      && previous.destination === placement.destination
      && previous.toPos + 1 === placement.position
    ) {
      previous.toPos = placement.position;
    } else {
      ranges.push({
        fromPos: placement.position,
        toPos: placement.position,
        destination: placement.destination,
      });
    }
  }
  return ranges;
}

export function rangesFromFederationQuota(
  quota: FederationQuota,
  participantCount: number,
): InternationalPlacementRange[] {
  const categories: Array<{
    slots: number;
    destination: DirectInternationalDestination;
  }> = [
    { slots: quota.directSlots, destination: "estadores" },
    { slots: quota.preEstadoresSlots, destination: "pre-estadores" },
    { slots: quota.federationCupSlots, destination: "copa-de-prata" },
    { slots: quota.copaBronzeSlots ?? 0, destination: "copa-de-bronze" },
  ];
  const ranges: InternationalPlacementRange[] = [];
  let nextPosition = 1;
  for (const { slots, destination } of categories) {
    const boundedSlots = Math.max(0, Math.trunc(slots));
    const lastPosition = Math.min(participantCount, nextPosition + boundedSlots - 1);
    if (boundedSlots > 0 && nextPosition <= lastPosition) {
      ranges.push({ fromPos: nextPosition, toPos: lastPosition, destination });
    }
    nextPosition += boundedSlots;
  }

  return ranges;
}

export function parseApprovedPreEstadoresAdvancement(
  distribution: unknown,
  editionYear: number,
): ApprovedPreEstadoresAdvancement | null {
  const progression = objectRecord(objectRecord(distribution).preEstadoresProgression);
  const destinations = objectRecord(progression.destinations);
  const estadores = destinations.estadores;
  const copaPrata = destinations["copa-de-prata"];
  if (
    !Array.isArray(estadores)
    || !Array.isArray(copaPrata)
    || estadores.length !== INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores
    || copaPrata.length !== INTERNATIONAL_SLOT_PLAN.preEstadoresToCopaPrata
    || !estadores.every((clubId) => typeof clubId === "string" && clubId.length > 0)
    || !copaPrata.every((clubId) => typeof clubId === "string" && clubId.length > 0)
  ) return null;

  const allIds = [...estadores, ...copaPrata] as string[];
  if (new Set(allIds).size !== INTERNATIONAL_SLOT_PLAN.preEstadores) return null;
  return {
    editionYear,
    estadoresClubIds: estadores as string[],
    copaPrataClubIds: copaPrata as string[],
  };
}

export function combineApprovedPreEstadoresEntries(
  directEntries: readonly FederationStandingClub[],
  preEntries: readonly FederationStandingClub[],
  destination: "estadores" | "copa-de-prata",
): FederationStandingClub[] {
  const expectedDirect = destination === "estadores"
    ? INTERNATIONAL_SLOT_PLAN.estadoresDirect
    : INTERNATIONAL_SLOT_PLAN.copaPrataDirect;
  const expectedPre = destination === "estadores"
    ? INTERNATIONAL_SLOT_PLAN.preEstadoresToEstadores
    : INTERNATIONAL_SLOT_PLAN.preEstadoresToCopaPrata;
  const expectedTotal = destination === "estadores"
    ? INTERNATIONAL_SLOT_PLAN.estadoresTotal
    : INTERNATIONAL_SLOT_PLAN.copaPrataTotal;
  if (directEntries.length !== expectedDirect || preEntries.length !== expectedPre) {
    throw new Error(
      `${destination} exige ${expectedDirect} vagas diretas e ${expectedPre} da Pré-Estadores.`,
    );
  }
  const entries = [...directEntries, ...preEntries];
  if (
    entries.some((entry) => !entry.clubId)
    || new Set(entries.map((entry) => entry.clubId)).size !== expectedTotal
  ) {
    throw new Error(`A edição de ${destination} contém clube duplicado ou identificador ausente.`);
  }
  return entries;
}

const TARGET_SLOT_FIELD: Partial<Record<InternationalTarget, keyof FederationQuota>> = {
  estadores: "directSlots",
  "pre-estadores": "preEstadoresSlots",
  "federation-cup": "federationCupSlots",
  "copa-de-prata": "federationCupSlots",
  "copa-de-bronze": "copaBronzeSlots",
};

function startPositionForTarget(target: InternationalTarget, quota: FederationQuota): number {
  if (target === "estadores") return 0;
  if (target === "pre-estadores") return quota.directSlots;
  if (target === "federation-cup" || target === "copa-de-prata") {
    return quota.directSlots + quota.preEstadoresSlots;
  }
  return quota.directSlots + quota.preEstadoresSlots + (quota.federationCupSlots ?? 0);
}

/**
 * Uses the most recent quota registered for each federation at or before the
 * target edition. This keeps future editions working before an explicit quota
 * for that exact year exists.
 */
export function effectiveQuotas(
  quotas: readonly FederationQuota[],
  editionYear: number,
): FederationQuota[] {
  const byFederation = new Map<string, FederationQuota>();
  for (const quota of quotas) {
    if (quota.editionYear > editionYear) continue;
    const current = byFederation.get(quota.federationCode);
    if (!current || quota.editionYear > current.editionYear) {
      byFederation.set(quota.federationCode, quota);
    }
  }
  return [...byFederation.values()].sort((left, right) =>
    left.federationCode.localeCompare(right.federationCode),
  );
}

/**
 * Picks, per federation, the most recent final standings at or before the target
 * edition. If a state league for the exact year is not available yet, the
 * previous season is reused instead of leaving the federation without clubs.
 */
export function standingsForEdition(
  standings: readonly FederationStandingClub[],
  editionYear: number,
): Map<string, FederationStandingClub[]> {
  const yearByFederation = new Map<string, number>();
  for (const club of standings) {
    if (club.year > editionYear) continue;
    const current = yearByFederation.get(club.federationCode);
    if (current === undefined || club.year > current) {
      yearByFederation.set(club.federationCode, club.year);
    }
  }

  const byFederation = new Map<string, FederationStandingClub[]>();
  for (const club of standings) {
    if (yearByFederation.get(club.federationCode) !== club.year) continue;
    const list = byFederation.get(club.federationCode) ?? [];
    list.push(club);
    byFederation.set(club.federationCode, list);
  }
  return byFederation;
}

export function selectInternationalEntries(options: {
  target: InternationalTarget;
  editionYear: number;
  quotas: readonly FederationQuota[];
  standings: readonly FederationStandingClub[];
}): InternationalSelection {
  const slotField = TARGET_SLOT_FIELD[options.target];
  if (!slotField) {
    return {
      target: options.target,
      editionYear: options.editionYear,
      clubs: [],
      missingFederations: [],
    };
  }
  const standingsByFederation = standingsForEdition(options.standings, options.editionYear);
  const selected: FederationStandingClub[] = [];
  const seen = new Set<string>();
  const missingFederations: string[] = [];

  for (const quota of effectiveQuotas(options.quotas, options.editionYear)) {
    const slots = Number(quota[slotField]) || 0;
    if (slots <= 0) continue;
    const federationStandings = standingsByFederation.get(quota.federationCode) ?? [];
    const startPosition = startPositionForTarget(options.target, quota);
    let taken = 0;
    for (const club of federationStandings.slice(startPosition)) {
      if (taken >= slots) break;
      if (seen.has(club.clubId)) continue;
      seen.add(club.clubId);
      selected.push(club);
      taken += 1;
    }
    if (taken < slots) missingFederations.push(quota.federationCode);
  }

  return {
    target: options.target,
    editionYear: options.editionYear,
    clubs: selected,
    missingFederations,
  };
}

export function targetForCompetitionKey(key: string): InternationalTarget | null {
  if (key === "estadores") return "estadores";
  if (key === "repescagem") return "pre-estadores";
  if (key === "copa-da-federacao" || key === "copa-de-prata") return "copa-de-prata";
  if (key === "copa-de-bronze") return "copa-de-bronze";
  if (key === "recopa") return "recopa";
  return null;
}
