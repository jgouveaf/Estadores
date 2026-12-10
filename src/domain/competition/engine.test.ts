import { describe, expect, it } from "vitest";
import { resolveSeasonTransitions } from "./interlink";
import {
  drawIntoGroups,
  generateKnockoutOpeningRound,
  generateRoundRobinSchedule,
  resolveKnockoutTie,
} from "./scheduler";
import { calculateStandings } from "./standings";
import type { Regulation } from "./types";
import { simulateBatchMatches, simulateMatch } from "../simulation/engine";
import { createSeededKnockoutOpening, selectGroupQualifiers } from "./group-to-knockout";

const baseReg: Regulation = {
  format: "league",
  points: { win: 3, draw: 1, loss: 0 },
  tieBreakers: ["points", "wins", "goal_difference", "goals_for", "head_to_head"],
  legs: "double",
  homeAdvantage: 0.1,
  penalties: false,
  extraTime: false,
  thirdPlace: false,
  awayGoals: false,
  zones: { qualificationDirect: 4, qualificationPlayoff: 2, promotion: 0, relegation: 2 },
};

describe("Competition engine", () => {
  it("resolves head-to-head tiebreaker and computes winRate and form", () => {
    const standings = calculateStandings(
      ["A", "B", "C"],
      [
        { id: "m1", homeId: "A", awayId: "B", homeScore: 2, awayScore: 1, status: "played" },
        { id: "m2", homeId: "A", awayId: "C", homeScore: 0, awayScore: 1, status: "played" },
        { id: "m3", homeId: "B", awayId: "C", homeScore: 2, awayScore: 1, status: "played" },
      ],
      {
        ...baseReg,
        tieBreakers: ["points", "head_to_head"],
      },
    );

    expect(standings.map((r) => r.participantId)).toEqual(["A", "B", "C"]);
    expect(standings[0].form).toEqual(["W", "L"]);
    expect(standings[0].winRate).toBe(50);
  });

  it("generates balanced double round-robin without duplicate pairings and handles odd BYEs", () => {
    const schedule = generateRoundRobinSchedule(["T1", "T2", "T3", "T4", "T5"], {
      legs: "double",
      shuffle: true,
      seed: 123,
    });

    const realMatches = schedule.filter((m) => m.status === "scheduled");
    const byes = schedule.filter((m) => m.status === "bye");

    // 5 teams => 5 rounds per leg => 10 rounds total; 2 real matches + 1 BYE per round
    expect(realMatches).toHaveLength(20);
    expect(byes).toHaveLength(10);

    const directedPairs = new Set(realMatches.map((m) => `${m.homeId}->${m.awayId}`));
    expect(directedPairs.size).toBe(20);
  });

  it("draws groups respecting pots and federation separation", () => {
    const participants = [
      { id: "sp1", federationCode: "SP", pot: 1 },
      { id: "rj1", federationCode: "RJ", pot: 1 },
      { id: "sp2", federationCode: "SP", pot: 2 },
      { id: "rj2", federationCode: "RJ", pot: 2 },
    ];
    const groups = drawIntoGroups(participants, {
      groupCount: 2,
      forbidSameFederation: true,
      seed: 99,
    });

    expect(groups).toHaveLength(2);
    for (const g of groups) {
      const feds = g.participants.map((p) => p.federationCode);
      expect(new Set(feds).size).toBe(feds.length);
    }
  });

  it("generates knockout bracket with BYEs and resolves 2-legged and penalty ties", () => {
    const opening = generateKnockoutOpeningRound(["A", "B", "C"], { twoLegged: true });
    expect(opening.some((m) => m.status === "bye")).toBe(true);

    const tiePen = resolveKnockoutTie(
      { homeId: "A", awayId: "B", homeScore: 1, awayScore: 0 },
      { homeId: "B", awayId: "A", homeScore: 1, awayScore: 0, homePenalties: 5, awayPenalties: 4 },
    );
    expect(tiePen).toEqual({ winnerId: "B", decidedBy: "penalties" });
  });

  it("only creates a knockout after every group match is complete", () => {
    const participants = ["A1", "A2", "B1", "B2"].map((id) => ({ id, group: id[0] }));
    const matches = [
      { id: "a", group: "A", homeId: "A1", awayId: "A2", homeScore: 2, awayScore: 0, status: "played" as const },
      { id: "b", group: "B", homeId: "B1", awayId: "B2", homeScore: null, awayScore: null, status: "scheduled" as const },
    ];

    expect(() => selectGroupQualifiers(participants, matches, 1, baseReg)).toThrow("1 partida(s) pendente(s)");
    const completed = matches.map((match) =>
      match.id === "b" ? { ...match, homeScore: 1, awayScore: 0, status: "played" as const } : match,
    );
    const qualifiers = selectGroupQualifiers(participants, completed, 1, baseReg);
    expect(qualifiers.map((qualifier) => qualifier.participantId)).toEqual(["A1", "B1"]);
    expect(createSeededKnockoutOpening(qualifiers, { twoLegged: false, seed: 2026 })).toHaveLength(1);
  });

  it("preserves configured qualifiers and assigns BYEs instead of adding extra teams", () => {
    const groups = ["A", "B", "C", "D", "E"];
    const participants = groups.flatMap((group) => [1, 2, 3].map((seed) => ({ id: `${group}${seed}`, group })));
    const matches = groups.flatMap((group) => [
      { id: `${group}-1`, group, homeId: `${group}1`, awayId: `${group}2`, homeScore: 2, awayScore: 0, status: "played" as const },
      { id: `${group}-2`, group, homeId: `${group}2`, awayId: `${group}3`, homeScore: 1, awayScore: 0, status: "played" as const },
      { id: `${group}-3`, group, homeId: `${group}1`, awayId: `${group}3`, homeScore: 3, awayScore: 0, status: "played" as const },
    ]);

    const qualifiers = selectGroupQualifiers(participants, matches, 2, baseReg);
    expect(qualifiers).toHaveLength(10);
    expect(qualifiers.every((qualifier) => qualifier.position <= 2)).toBe(true);

    const opening = createSeededKnockoutOpening(qualifiers, { twoLegged: false, seed: 2027 });
    expect(opening).toHaveLength(8);
    expect(opening.filter((match) => match.status === "bye")).toHaveLength(6);
  });

  it("builds the Gauchão-style 12-team playoff with four BYEs", () => {
    const groups = ["A", "B", "C"];
    const participants = groups.flatMap((group) =>
      Array.from({ length: 5 }, (_, index) => ({ id: `${group}${index + 1}`, group })),
    );
    const qualifiers = selectGroupQualifiers(participants, [], 4, baseReg);

    expect(qualifiers).toHaveLength(12);
    expect(qualifiers.every((qualifier) => qualifier.position <= 4)).toBe(true);

    const opening = createSeededKnockoutOpening(qualifiers, { twoLegged: false, seed: 2025 });
    expect(opening).toHaveLength(8);
    expect(opening.filter((match) => match.status === "bye")).toHaveLength(4);
  });

  it("simulates deterministically with seed and allows upsets", () => {
    const strong = { id: "strong", attackStrength: 85, defenseStrength: 82 };
    const weak = { id: "weak", attackStrength: 35, defenseStrength: 38 };

    const r1 = simulateMatch(strong, weak, { seed: 2026 });
    const r2 = simulateMatch(strong, weak, { seed: 2026 });
    expect(r1).toEqual(r2);

    const batch = simulateBatchMatches(
      Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, homeId: "strong", awayId: "weak" })),
      new Map([
        ["strong", strong],
        ["weak", weak],
      ]),
      { seed: 777, upsetFactor: 0.25, randomness: 0.3 },
    );
    const strongWins = batch.filter((m) => m.homeScore > m.awayScore).length;
    const nonWins = batch.filter((m) => m.homeScore <= m.awayScore).length;
    expect(strongWins).toBeGreaterThan(nonWins);
    expect(nonWins).toBeGreaterThan(0);
  });

  it("resolves season transitions and redistributes international slots", () => {
    const standings = calculateStandings(
      ["A", "B", "C", "D", "E"],
      [
        { id: "1", homeId: "A", awayId: "E", homeScore: 3, awayScore: 0, status: "played" },
        { id: "2", homeId: "B", awayId: "E", homeScore: 2, awayScore: 0, status: "played" },
        { id: "3", homeId: "C", awayId: "D", homeScore: 1, awayScore: 0, status: "played" },
      ],
      baseReg,
    );

    const preview = resolveSeasonTransitions(
      standings,
      [
        {
          id: "est",
          name: "Estadores Direto",
          kind: "qualification_direct",
          fromPosition: 1,
          toPosition: 2,
          targetCompetitionKey: "estadores",
          priority: 1,
          redistributeIfAlreadyQualified: true,
        },
        {
          id: "rep",
          name: "Pré-Estadores",
          kind: "qualification_playoff",
          fromPosition: 3,
          toPosition: 3,
          targetCompetitionKey: "repescagem",
          priority: 2,
          redistributeIfAlreadyQualified: true,
        },
        {
          id: "rel",
          name: "Rebaixamento",
          kind: "relegation",
          fromPosition: 5,
          toPosition: 5,
          targetCompetitionKey: "serie-b",
          targetDivisionLevel: 2,
          priority: 3,
        },
      ],
      new Set(["A"]), // A already qualified as title holder
    );

    expect(preview.championId).toBe("A");
    expect(preview.internationalIds).toEqual(["B", "C", "D"]);
    expect(preview.relegatedIds).toEqual(["E"]);
  });

  it("allocates the Copa da Federação after Estadores and Pré-Estadores slots", () => {
    const standings = calculateStandings(
      ["A", "B", "C", "D", "E"],
      [
        { id: "1", homeId: "A", awayId: "E", homeScore: 4, awayScore: 0, status: "played" },
        { id: "2", homeId: "B", awayId: "D", homeScore: 2, awayScore: 0, status: "played" },
        { id: "3", homeId: "C", awayId: "D", homeScore: 1, awayScore: 0, status: "played" },
      ],
      baseReg,
    );
    const preview = resolveSeasonTransitions(standings, [
      { id: "direct", name: "Estadores", kind: "qualification_direct", fromPosition: 1, toPosition: 1, targetCompetitionKey: "estadores", priority: 1 },
      { id: "pre", name: "Pré-Estadores", kind: "qualification_playoff", fromPosition: 2, toPosition: 2, targetCompetitionKey: "repescagem", priority: 2 },
      { id: "cup", name: "Copa da Federação", kind: "qualification_secondary", fromPosition: 3, toPosition: 4, targetCompetitionKey: "copa-da-federacao", priority: 3 },
    ]);

    expect(preview.slots.map((slot) => slot.targetCompetitionKey)).toEqual([
      "estadores",
      "repescagem",
      "copa-da-federacao",
      "copa-da-federacao",
    ]);
  });
});
