import { describe, expect, it } from "vitest";
import type { UniverseClub, UniverseSeason } from "../../lib/universe-data";
import {
  buildDivisionSnapshot,
  buildSlotRules,
  countRules,
  deriveClubStrengths,
  inferLegs,
  isPromotionRule,
  isRelegationRule,
  planHistoricalChain,
  planNextEdition,
  sanitizeZones,
  type DivisionSnapshot,
  type Participant,
  type SlotRule,
} from "./season-plan";
import type { StandingRow } from "./types";

const CONTEXT = {
  competitionKey: "paulisteirao",
  competitionName: "Paulisteirão",
  scope: "domestic" as const,
  federationCode: "SP",
};

function participant(clubId: string, name = clubId): Participant {
  return {
    teamExternalId: clubId,
    clubId,
    name,
    group: null,
    badgeUrl: null,
  };
}

function standingRow(clubId: string, position: number): StandingRow & {
  name: string;
  clubId: string;
  badgeUrl: null;
  group: null;
} {
  return {
    participantId: clubId,
    position,
    played: 7,
    wins: 8 - position,
    draws: 0,
    losses: position - 1,
    goalsFor: 20 - position,
    goalsAgainst: position,
    goalDifference: 20 - position * 2,
    points: (8 - position) * 3,
    winRate: 50,
    form: [],
    name: clubId,
    clubId,
    badgeUrl: null,
    group: null,
  };
}

function makeSeason(
  id: string,
  category: string,
  year: string,
  participants: Participant[],
  format: UniverseSeason["format"] = "league",
): UniverseSeason {
  return {
    id,
    competitionKey: CONTEXT.competitionKey,
    competitionName: CONTEXT.competitionName,
    scope: CONTEXT.scope,
    federationCode: CONTEXT.federationCode,
    label: `${category} - ${year}`,
    divisionName: category,
    format,
    twoLegged: false,
    zones: { first: 0, first2: 0, last: 0, last2: 0 },
    participants,
    rounds: [],
    matches: [],
  };
}

function makeSnapshot(
  category: string,
  level: number,
  teams: Participant[],
  rules: SlotRule[],
  year = "2025",
  zones: UniverseSeason["zones"] = { first: 0, first2: 0, last: 0, last2: 0 },
): DivisionSnapshot {
  const season = makeSeason(`${category}-${year}`, category, year, teams);
  season.zones = zones;
  return {
    category,
    level,
    season,
    standings: teams.map((team, index) => standingRow(team.clubId, index + 1)),
    rules,
    format: "league",
    legs: "single",
    groupCount: null,
    knockout: null,
  };
}

const PROMOTION_TWO: SlotRule = {
  id: "promotion",
  fromPos: 1,
  toPos: 2,
  destination: "Acesso",
  color: "var(--zone-direct)",
};

const RELEGATION_TWO: SlotRule = {
  id: "relegation",
  fromPos: 7,
  toPos: 8,
  destination: "Rebaixamento",
  color: "var(--zone-relegation)",
};

const INTERNATIONAL_TWO: SlotRule = {
  id: "international",
  fromPos: 1,
  toPos: 2,
  destination: "Estadores (Direto)",
  color: "var(--zone-direct)",
};

describe("season plan", () => {
  it("sanitizes impossible zones and builds positions from the zones", () => {
    expect(sanitizeZones({ first: 4, first2: 2, last: 20, last2: 4 }, 20)).toEqual({
      first: 4,
      first2: 2,
      last: 0,
      last2: 4,
    });
    expect(sanitizeZones({ first: 4, first2: 0, last: 0, last2: 20 }, 27)).toEqual({
      first: 4,
      first2: 0,
      last: 0,
      last2: 0,
    });

    const rules = buildSlotRules(
      {
        ...makeSeason("a", "Série A", "2025", Array.from({ length: 20 }, (_, index) => participant(`A${index + 1}`))),
        zones: { first: 4, first2: 2, last: 20, last2: 4 },
      },
      { isTopDivision: true },
    );
    expect(rules.map((rule) => [rule.fromPos, rule.toPos, rule.destination])).toEqual([
      [1, 4, "Estadores (Direto)"],
      [5, 6, "Pré-Estadores"],
      [17, 20, "Rebaixamento"],
    ]);
    expect(countRules(rules, isPromotionRule)).toBe(0);
    expect(countRules(rules, isRelegationRule)).toBe(4);
  });

  it("infers single and double legs from the previous edition", () => {
    const teams = Array.from({ length: 20 }, (_, index) => participant(`T${index + 1}`));
    const doubleSeason = {
      ...makeSeason("double", "Série A", "2025", teams),
      matches: Array.from({ length: 380 }, () => ({}) as never),
    };
    const singleSeason = {
      ...makeSeason("single", "Série A", "2025", teams),
      matches: Array.from({ length: 190 }, () => ({}) as never),
    };
    expect(inferLegs(doubleSeason)).toBe("double");
    expect(inferLegs(singleSeason)).toBe("single");
  });

  it("moves every division by position without dropping or duplicating clubs", () => {
    const a = Array.from({ length: 8 }, (_, index) => participant(`A${index + 1}`));
    const b = Array.from({ length: 8 }, (_, index) => participant(`B${index + 1}`));
    const c = Array.from({ length: 8 }, (_, index) => participant(`C${index + 1}`));
    const divisions = [
      makeSnapshot("Série A", 0, a, [INTERNATIONAL_TWO, RELEGATION_TWO]),
      makeSnapshot("Série B", 1, b, [PROMOTION_TWO, RELEGATION_TWO]),
      makeSnapshot("Série C", 2, c, [PROMOTION_TWO]),
    ];
    const pool = [...a, ...b, ...c].map((team) => ({
      id: team.clubId,
      canonicalName: team.name,
      federationCode: "SP",
      slug: team.clubId.toLowerCase(),
      badgeUrl: null,
      sourceKeys: [],
      externalIds: [],
    })) satisfies UniverseClub[];

    const planned = planNextEdition(CONTEXT, divisions, "2026", pool);
    const byCategory = new Map(planned.divisions.map((division) => [division.category, division]));

    expect(byCategory.get("Série A")?.participants.map((team) => team.clubId)).toEqual([
      "A1",
      "A2",
      "A3",
      "A4",
      "A5",
      "A6",
      "B1",
      "B2",
    ]);
    expect(byCategory.get("Série B")?.participants.map((team) => team.clubId)).toEqual([
      "B3",
      "B4",
      "B5",
      "B6",
      "A7",
      "A8",
      "C1",
      "C2",
    ]);
    expect(byCategory.get("Série C")?.participants.map((team) => team.clubId)).toEqual([
      "C3",
      "C4",
      "C5",
      "C6",
      "C7",
      "C8",
      "B7",
      "B8",
    ]);
  });

  it("builds a historical year that reproduces the known future exactly", () => {
    const a2025 = Array.from({ length: 8 }, (_, index) => participant(`A${index + 1}`));
    const b2025 = Array.from({ length: 8 }, (_, index) => participant(`B${index + 1}`));
    const knownDivisions = [
      makeSnapshot(
        "Série A",
        0,
        a2025,
        [INTERNATIONAL_TWO, RELEGATION_TWO],
        "2025",
        { first: 2, first2: 0, last: 0, last2: 2 },
      ),
      makeSnapshot(
        "Série B",
        1,
        b2025,
        [PROMOTION_TWO],
        "2025",
        { first: 2, first2: 0, last: 0, last2: 0 },
      ),
    ];
    const pool = [...a2025, ...b2025].map((team) => ({
      id: team.clubId,
      canonicalName: team.name,
      federationCode: "SP",
      slug: team.clubId.toLowerCase(),
      badgeUrl: null,
      sourceKeys: [],
      externalIds: [],
    })) satisfies UniverseClub[];
    const strengths = new Map(pool.map((club, index) => [club.id, 50 + index]));

    const historical = planHistoricalChain(
      CONTEXT,
      knownDivisions,
      "2025",
      "2024",
      pool,
      strengths,
    );

    expect(historical.years).toEqual(["2024"]);
    const a2024 = historical.editions.find((season) => season.label === "Série A - 2024");
    const b2024 = historical.editions.find((season) => season.label === "Série B - 2024");
    expect(a2024?.matches.every((match) => match.status === "played" || match.status === "bye")).toBe(true);
    expect(b2024?.matches.every((match) => match.status === "played" || match.status === "bye")).toBe(true);

    const generatedDivisions = [
      buildDivisionSnapshot(a2024!, 0, a2024!.matches, historical.editions),
      buildDivisionSnapshot(b2024!, 1, b2024!.matches, historical.editions),
    ];
    const next = planNextEdition(CONTEXT, generatedDivisions, "2025", pool);
    const byCategory = new Map(next.divisions.map((division) => [division.category, division]));

    expect(byCategory.get("Série A")?.participants.map((team) => team.clubId).sort()).toEqual(
      a2025.map((team) => team.clubId).sort(),
    );
    expect(byCategory.get("Série B")?.participants.map((team) => team.clubId).sort()).toEqual(
      b2025.map((team) => team.clubId).sort(),
    );
  });

  it("keeps a club from moving in two consecutive historical transitions", () => {
    const makeTeams = (prefix: string) =>
      Array.from({ length: 8 }, (_, index) => participant(`${prefix}${index + 1}`));
    const a = makeTeams("A");
    const b = makeTeams("B");
    const c = makeTeams("C");

    const twoZones = { first: 2, first2: 0, last: 0, last2: 2 };
    const knownDivisions = [
      makeSnapshot("Série A", 0, a, [RELEGATION_TWO], "2020", twoZones),
      makeSnapshot("Série B", 1, b, [PROMOTION_TWO, RELEGATION_TWO], "2020", twoZones),
      makeSnapshot("Série C", 2, c, [PROMOTION_TWO], "2020", {
        first: 2,
        first2: 0,
        last: 0,
        last2: 0,
      }),
    ];
    const pool = [...a, ...b, ...c].map((team) => ({
      id: team.clubId,
      canonicalName: team.name,
      federationCode: "SP",
      slug: team.clubId.toLowerCase(),
      badgeUrl: null,
      sourceKeys: [],
      externalIds: [],
    })) satisfies UniverseClub[];

    // Strengths overlap across divisions on purpose, so the reverse chain has
    // room to rotate clubs instead of always moving the same ones.
    const strengths = new Map<string, number>();
    a.forEach((team, index) => strengths.set(team.clubId, 90 - index * 4));
    b.forEach((team, index) => strengths.set(team.clubId, 72 - index * 4));
    c.forEach((team, index) => strengths.set(team.clubId, 54 - index * 4));

    const historical = planHistoricalChain(
      CONTEXT,
      knownDivisions,
      "2020",
      "2017",
      pool,
      strengths,
    );
    expect(historical.years).toEqual(["2017", "2018", "2019"]);

    const anchorDivision = new Map<string, string>([
      ...a.map((team) => [team.clubId, "Série A"] as const),
      ...b.map((team) => [team.clubId, "Série B"] as const),
      ...c.map((team) => [team.clubId, "Série C"] as const),
    ]);
    const divisionByClub = (year: string) => {
      const map = new Map<string, string>();
      for (const season of historical.editions) {
        if (!season.label.includes(year)) continue;
        for (const team of season.participants) {
          if (season.divisionName) map.set(team.clubId, season.divisionName);
        }
      }
      return map;
    };
    const years = ["2017", "2018", "2019", "2020"];
    const byYear = new Map(
      years.map((year) => [year, year === "2020" ? anchorDivision : divisionByClub(year)]),
    );
    const movers = (from: string, to: string) => {
      const previous = byYear.get(from)!;
      const next = byYear.get(to)!;
      const moved = new Set<string>();
      for (const [clubId, division] of previous) {
        const nextDivision = next.get(clubId);
        if (nextDivision && nextDivision !== division) moved.add(clubId);
      }
      return moved;
    };

    const first = movers("2017", "2018");
    const second = movers("2018", "2019");
    const third = movers("2019", "2020");
    expect(first.size).toBeGreaterThan(0);
    expect([...first].filter((clubId) => second.has(clubId))).toEqual([]);
    expect([...second].filter((clubId) => third.has(clubId))).toEqual([]);
  });

  it("does not re-apply promotions from a division that is a year behind", () => {
    const a = Array.from({ length: 8 }, (_, index) => participant(`A${index + 1}`));
    const b = Array.from({ length: 8 }, (_, index) => participant(`B${index + 1}`));
    const c = Array.from({ length: 8 }, (_, index) => participant(`C${index + 1}`));
    const extra = Array.from({ length: 4 }, (_, index) => participant(`P${index + 1}`));
    const divisions = [
      makeSnapshot("Série A", 0, a, [RELEGATION_TWO], "2025"),
      makeSnapshot("Série B", 1, b, [PROMOTION_TWO, RELEGATION_TWO], "2025"),
      // Série C stopped one year earlier, so its promotion is already part of
      // the known 2025 Série B and must not be applied to 2026 again.
      makeSnapshot("Série C", 2, c, [PROMOTION_TWO], "2024"),
    ];
    const pool = [...a, ...b, ...c, ...extra].map((team) => ({
      id: team.clubId,
      canonicalName: team.name,
      federationCode: "SP",
      slug: team.clubId.toLowerCase(),
      badgeUrl: null,
      sourceKeys: [],
      externalIds: [],
    })) satisfies UniverseClub[];

    const planned = planNextEdition(CONTEXT, divisions, "2026", pool);
    const allIds = planned.divisions.flatMap((division) =>
      division.participants.map((team) => team.clubId),
    );
    expect(new Set(allIds).size).toBe(allIds.length);

    const serieB = planned.divisions.find((division) => division.category === "Série B");
    expect(serieB?.participants.map((team) => team.clubId)).not.toContain("C1");
    expect(serieB?.participants.map((team) => team.clubId)).not.toContain("C2");
    expect(serieB?.promotedNames).toEqual([]);
  });

  it("derives different strengths for clubs with different histories", () => {
    const strong = participant("strong", "Palmeiras");
    const weak = participant("weak", "Novorizontino");
    const season: UniverseSeason = {
      ...makeSeason("history", "Série A", "2025", [strong, weak]),
      matches: [
        {
          id: "m1",
          roundId: "r1",
          roundName: "1ª Rodada",
          group: null,
          homeTeamId: "strong",
          awayTeamId: "weak",
          homeClubId: "strong",
          awayClubId: "weak",
          homeScore: 4,
          awayScore: 0,
          homePenalties: null,
          awayPenalties: null,
          status: "played",
          title: null,
        },
      ],
      rounds: [{ id: "r1", name: "1ª Rodada", number: 1 }],
    };
    const clubs: UniverseClub[] = [strong, weak].map((team) => ({
      id: team.clubId,
      canonicalName: team.name,
      federationCode: "SP",
      slug: team.clubId,
      badgeUrl: null,
      sourceKeys: [],
      externalIds: [],
    }));
    const strengths = deriveClubStrengths(clubs, [season]);
    expect(strengths.get("strong")!).toBeGreaterThan(strengths.get("weak")!);
  });
});
