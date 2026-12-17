import { describe, expect, it } from "vitest";
import {
  effectiveQuotas,
  internationalReadiness,
  selectInternationalEntries,
  standingsForEdition,
  targetForCompetitionKey,
  type FederationQuota,
  type FederationStandingClub,
} from "./qualification";

const QUOTAS: FederationQuota[] = [
  { federationCode: "SP", editionYear: 2025, directSlots: 3, preEstadoresSlots: 1, federationCupSlots: 1, copaBronzeSlots: 1 },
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

    const bronze = selectInternationalEntries({
      target: "copa-de-bronze",
      editionYear: 2026,
      quotas: QUOTAS,
      standings: [...STANDINGS, club("SP", 2025, "6")],
    });
    expect(bronze.clubs.map((entry) => entry.clubId)).toEqual(["sp-6"]);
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

  it("only unlocks an international edition after every required source league finishes", () => {
    const locked = internationalReadiness({
      target: "copa-de-prata",
      editionYear: 2026,
      quotas: QUOTAS,
      progress: [
        { federationCode: "SP", year: 2026, played: 10, total: 10, complete: true },
        { federationCode: "RJ", year: 2026, played: 9, total: 10, complete: false },
      ],
    });
    expect(locked).toEqual({ ready: false, sourceYear: 2026, missingFederations: ["RJ"] });
    expect(internationalReadiness({
      target: "copa-de-prata",
      editionYear: 2026,
      quotas: QUOTAS,
      progress: [
        { federationCode: "SP", year: 2026, played: 10, total: 10, complete: true },
        { federationCode: "RJ", year: 2026, played: 10, total: 10, complete: true },
      ],
    }).ready).toBe(true);

    expect(internationalReadiness({
      target: "recopa",
      editionYear: 2026,
      quotas: QUOTAS,
      progress: [
        { federationCode: "SP", year: 2026, played: 10, total: 10, complete: true },
        { federationCode: "RJ", year: 2026, played: 9, total: 10, complete: false },
      ],
    }).missingFederations).toContain("RJ");
  });
});
