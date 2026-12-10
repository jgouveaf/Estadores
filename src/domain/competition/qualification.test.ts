import { describe, expect, it } from "vitest";
import {
  allocateInternationalFederationQuotas,
  allocateSlotsByFederationPerformance,
  combineApprovedPreEstadoresEntries,
  effectiveQuotas,
  parseApprovedDirectInternationalAllocation,
  parseApprovedPreEstadoresAdvancement,
  rangesFromApprovedDirectAllocation,
  rangesFromFederationQuota,
  selectInternationalEntries,
  standingsForEdition,
  targetForCompetitionKey,
  type FederationQuota,
  type FederationStandingClub,
} from "./qualification";

const QUOTAS: FederationQuota[] = [
  { federationCode: "SP", editionYear: 2025, directSlots: 3, preEstadoresSlots: 1, federationCupSlots: 1 },
  { federationCode: "RJ", editionYear: 2025, directSlots: 2, preEstadoresSlots: 1, federationCupSlots: 1 },
  { federationCode: "MG", editionYear: 2026, directSlots: 4, preEstadoresSlots: 0, federationCupSlots: 0 },
];

function club(federationCode: string, year: number, suffix: string): FederationStandingClub {
  return {
    federationCode,
    year,
    clubId: `${federationCode.toLowerCase()}-${suffix}`,
    name: `${federationCode} ${suffix}`,
    badgeUrl: null,
  };
}

const STANDINGS: FederationStandingClub[] = [
  club("SP", 2025, "1"),
  club("SP", 2025, "2"),
  club("SP", 2025, "3"),
  club("SP", 2025, "4"),
  club("SP", 2025, "5"),
  club("SP", 2024, "old"),
  club("RJ", 2025, "1"),
  club("RJ", 2025, "2"),
  club("RJ", 2025, "3"),
  club("RJ", 2025, "4"),
  club("MG", 2026, "1"),
  club("MG", 2026, "2"),
];

describe("international qualification", () => {
  it("allocates every competition's slots with a minimum per federation and performance-weighted extras", () => {
    const performance = [
      { federationCode: "SP", coefficient: 30 },
      { federationCode: "RJ", coefficient: 20 },
      { federationCode: "AC", coefficient: 1 },
    ];
    expect(allocateSlotsByFederationPerformance(performance, 8)).toEqual([
      { federationCode: "AC", slots: 1 },
      { federationCode: "RJ", slots: 3 },
      { federationCode: "SP", slots: 4 },
    ]);

    const allFederations = Array.from({ length: 26 }, (_, index) => ({
      federationCode: `F${String(index + 1).padStart(2, "0")}`,
      coefficient: index + 1,
    }));
    const quotas = allocateInternationalFederationQuotas(allFederations, 2027);
    expect(quotas).toHaveLength(26);
    expect(quotas.every((quota) =>
      quota.directSlots >= 1
      && quota.preEstadoresSlots >= 1
      && quota.federationCupSlots >= 1
      && (quota.copaBronzeSlots ?? 0) >= 1,
    )).toBe(true);
    expect(quotas.reduce((sum, quota) => sum + quota.directSlots, 0)).toBe(37);
    expect(quotas.reduce((sum, quota) => sum + quota.preEstadoresSlots, 0)).toBe(32);
    expect(quotas.reduce((sum, quota) => sum + quota.federationCupSlots, 0)).toBe(35);
    expect(quotas.reduce((sum, quota) => sum + (quota.copaBronzeSlots ?? 0), 0)).toBe(32);
  });

  it("rejects allocation when all coefficients are missing or the slot minimum cannot fit", () => {
    expect(() => allocateSlotsByFederationPerformance([
      { federationCode: "AC", coefficient: 0 },
      { federationCode: "SP", coefficient: 0 },
    ], 4)).toThrow("Não há coeficientes positivos");
    expect(() => allocateSlotsByFederationPerformance([
      { federationCode: "AC", coefficient: 2 },
      { federationCode: "SP", coefficient: 1 },
    ], 1)).toThrow("não comporta o mínimo");
  });

  it("resolves the competition key to its quota target", () => {
    expect(targetForCompetitionKey("estadores")).toBe("estadores");
    expect(targetForCompetitionKey("repescagem")).toBe("pre-estadores");
    expect(targetForCompetitionKey("copa-da-federacao")).toBe("copa-de-prata");
    expect(targetForCompetitionKey("copa-de-prata")).toBe("copa-de-prata");
    expect(targetForCompetitionKey("copa-de-bronze")).toBe("copa-de-bronze");
    expect(targetForCompetitionKey("recopa")).toBe("recopa");
    expect(targetForCompetitionKey("paulisteirao")).toBeNull();
  });

  it("keeps the latest quota registered per federation up to the edition year", () => {
    const quotas = effectiveQuotas(QUOTAS, 2027);
    const byFederation = new Map(quotas.map((quota) => [quota.federationCode, quota]));
    expect(byFederation.get("SP")?.editionYear).toBe(2025);
    expect(byFederation.get("MG")?.editionYear).toBe(2026);
  });

  it("picks the correct number of clubs for each target", () => {
    const direct = selectInternationalEntries({
      target: "estadores",
      editionYear: 2026,
      quotas: QUOTAS,
      standings: STANDINGS,
    });
    expect(direct.clubs.map((entry) => entry.clubId)).toEqual([
      "mg-1",
      "mg-2",
      "rj-1",
      "rj-2",
      "sp-1",
      "sp-2",
      "sp-3",
    ]);
    expect(direct.missingFederations).toEqual(["MG"]);

    const playoff = selectInternationalEntries({
      target: "pre-estadores",
      editionYear: 2026,
      quotas: QUOTAS,
      standings: STANDINGS,
    });
    expect(playoff.clubs.map((entry) => entry.clubId)).toEqual(["rj-3", "sp-4"]);

    const federationCup = selectInternationalEntries({
      target: "federation-cup",
      editionYear: 2026,
      quotas: QUOTAS,
      standings: STANDINGS,
    });
    expect(federationCup.clubs.map((entry) => entry.clubId)).toEqual(["rj-4", "sp-5"]);
    const allIds = [...direct.clubs, ...playoff.clubs, ...federationCup.clubs].map((entry) => entry.clubId);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(federationCup.missingFederations).toEqual([]);
  });

  it("reuses the previous state standings when the exact year is missing", () => {
    const map = standingsForEdition(STANDINGS, 2027);
    expect(map.get("SP")?.map((entry) => entry.clubId)).toEqual([
      "sp-1",
      "sp-2",
      "sp-3",
      "sp-4",
      "sp-5",
    ]);
  });

  it("reports federations that could not fill their quota", () => {
    const selection = selectInternationalEntries({
      target: "estadores",
      editionYear: 2025,
      quotas: QUOTAS,
      standings: STANDINGS,
    });
    // MG only has a 2026 quota, so it is not part of the 2025 edition.
    expect(selection.missingFederations).toEqual([]);
  });

  it("accepts only an approved proposal shape with 19 and 13 distinct destinations", () => {
    const destinations = Array.from({ length: 32 }, (_, index) => `pre-${index + 1}`);
    expect(parseApprovedPreEstadoresAdvancement({
      preEstadoresProgression: {
        destinations: {
          estadores: destinations.slice(0, 19),
          "copa-de-prata": destinations.slice(19),
        },
      },
    }, 2027)).toEqual({
      editionYear: 2027,
      estadoresClubIds: destinations.slice(0, 19),
      copaPrataClubIds: destinations.slice(19),
    });
    expect(parseApprovedPreEstadoresAdvancement({
      preEstadoresProgression: {
        destinations: {
          estadores: destinations.slice(0, 19),
          "copa-de-prata": [...destinations.slice(19, 31), destinations[0]],
        },
      },
    }, 2027)).toBeNull();
    expect(parseApprovedPreEstadoresAdvancement({}, 2027)).toBeNull();
  });

  it("reads approved destinations and maps every competition to its exact table positions", () => {
    const direct = {
      estadores: Array.from({ length: 37 }, (_, index) => `est-${index}`),
      preEstadores: Array.from({ length: 32 }, (_, index) => `pre-${index}`),
      copaPrataDirect: Array.from({ length: 35 }, (_, index) => `prata-${index}`),
      copaBronze: Array.from({ length: 32 }, (_, index) => `bronze-${index}`),
    };
    const allocation = parseApprovedDirectInternationalAllocation({ direct }, 2027);
    expect(allocation?.assignments).toHaveLength(136);
    expect(parseApprovedDirectInternationalAllocation({
      direct: { ...direct, copaBronze: [direct.estadores[0], ...direct.copaBronze.slice(1)] },
    }, 2027)).toBeNull();

    expect(rangesFromApprovedDirectAllocation([
      { clubId: "est-0", position: 1 },
      { clubId: "est-1", position: 2 },
      { clubId: "pre-0", position: 3 },
      { clubId: "prata-0", position: 5 },
      { clubId: "bronze-0", position: 7 },
    ], allocation?.assignments ?? [], 20)).toEqual([
      { fromPos: 1, toPos: 2, destination: "estadores" },
      { fromPos: 3, toPos: 3, destination: "pre-estadores" },
      { fromPos: 5, toPos: 5, destination: "copa-de-prata" },
      { fromPos: 7, toPos: 7, destination: "copa-de-bronze" },
    ]);
  });

  it("builds contiguous zone ranges from the federation's configured quotas", () => {
    expect(rangesFromFederationQuota({
      federationCode: "SP",
      editionYear: 2027,
      directSlots: 4,
      preEstadoresSlots: 2,
      federationCupSlots: 3,
      copaBronzeSlots: 2,
    }, 20)).toEqual([
      { fromPos: 1, toPos: 4, destination: "estadores" },
      { fromPos: 5, toPos: 6, destination: "pre-estadores" },
      { fromPos: 7, toPos: 9, destination: "copa-de-prata" },
      { fromPos: 10, toPos: 11, destination: "copa-de-bronze" },
    ]);
  });

  it("combines approved Pré destinations into the exact Estadores and Prata totals", () => {
    const directEstadores = Array.from({ length: 37 }, (_, index) => club("SP", 2026, `e-${index}`));
    const preEstadores = Array.from({ length: 19 }, (_, index) => club("RJ", 2027, `pe-${index}`));
    const directPrata = Array.from({ length: 35 }, (_, index) => club("MG", 2026, `p-${index}`));
    const prePrata = Array.from({ length: 13 }, (_, index) => club("RJ", 2027, `pp-${index}`));

    expect(combineApprovedPreEstadoresEntries(directEstadores, preEstadores, "estadores")).toHaveLength(56);
    expect(combineApprovedPreEstadoresEntries(directPrata, prePrata, "copa-de-prata")).toHaveLength(48);
  });

  it("rejects incomplete or overlapping approved entries instead of generating a partial edition", () => {
    const directEstadores = Array.from({ length: 37 }, (_, index) => club("SP", 2026, `e-${index}`));
    const preEstadores = Array.from({ length: 19 }, (_, index) => club("RJ", 2027, `pe-${index}`));
    expect(() => combineApprovedPreEstadoresEntries(
      directEstadores.slice(0, 36),
      preEstadores,
      "estadores",
    )).toThrow("exige 37 vagas diretas e 19 da Pré-Estadores");
    expect(() => combineApprovedPreEstadoresEntries(
      directEstadores,
      [{ ...preEstadores[0], clubId: directEstadores[0].clubId }, ...preEstadores.slice(1)],
      "estadores",
    )).toThrow("clube duplicado");
  });
});
