export interface FederationQuota {
  federationCode: string;
  editionYear: number;
  directSlots: number;
  preEstadoresSlots: number;
  federationCupSlots: number;
  copaBronzeSlots?: number;
  preAdvanceSlots?: number;
}

export interface FederationStandingClub {
  federationCode: string;
  year: number;
  clubId: string;
  name: string;
  badgeUrl: string | null;
}

export interface FederationLeagueProgress {
  federationCode: string;
  year: number;
  played: number;
  total: number;
  complete: boolean;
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

const TARGET_SLOT_FIELD: Partial<Record<InternationalTarget, keyof FederationQuota>> = {
  estadores: "directSlots",
  "pre-estadores": "preEstadoresSlots",
  "federation-cup": "federationCupSlots",
  "copa-de-prata": "federationCupSlots",
  "copa-de-bronze": "copaBronzeSlots",
};

export function internationalReadiness(options: {
  target: InternationalTarget;
  editionYear: number;
  quotas: readonly FederationQuota[];
  progress: readonly FederationLeagueProgress[];
}): { ready: boolean; sourceYear: number; missingFederations: string[] } {
  const sourceYear = options.editionYear;
  const slotField = TARGET_SLOT_FIELD[options.target];
  if (!slotField && options.target !== "recopa") return { ready: true, sourceYear, missingFederations: [] };
  const progressByFederation = new Map(
    options.progress
      .filter((entry) => entry.year === sourceYear)
      .map((entry) => [entry.federationCode, entry]),
  );
  const missingFederations = effectiveQuotas(options.quotas, options.editionYear)
    .filter((quota) => options.target === "recopa" || (Number(quota[slotField!]) || 0) > 0)
    .filter((quota) => !progressByFederation.get(quota.federationCode)?.complete)
    .map((quota) => quota.federationCode);
  return { ready: missingFederations.length === 0, sourceYear, missingFederations };
}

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
