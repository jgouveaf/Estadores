import { describe, expect, it } from "vitest";
import {
  addRecopaFinal,
  automaticRecopa,
  buildRecopaSeason,
  championForPhase,
  preEstadoresProgression,
  type PhaseChampion,
} from "./automatic-transition";
import type { SlotClub } from "./slot-allocation";
import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";

function phase(format: UniverseSeason["format"] = "league"): UniverseSeason {
  const participants = Array.from({ length: 32 }, (_, index) => {
    const id = `club-${String(index).padStart(2, "0")}`;
    return {
      teamExternalId: id,
      clubId: id,
      name: id,
      group: format === "groups" ? (index < 16 ? "A" : "B") : null,
      badgeUrl: null,
    };
  });
  return {
    id: "pre-2027",
    competitionKey: "repescagem",
    competitionName: "Pré-Estadores",
    scope: "international",
    federationCode: null,
    label: "Pré-Estadores 2027",
    divisionName: null,
    format,
    twoLegged: false,
    zones: { first: 0, first2: 0, last: 0, last2: 0 },
    participants,
    rounds: [],
    matches: [],
  };
}

function playedMatch(
  id: string,
  homeTeamId: string,
  awayTeamId: string,
  homeScore: number,
  awayScore: number,
): UniverseMatch {
  return {
    id,
    roundId: null,
    roundName: null,
    group: null,
    homeTeamId,
    awayTeamId,
    homeClubId: homeTeamId,
    awayClubId: awayTeamId,
    homeScore,
    awayScore,
    homePenalties: null,
    awayPenalties: null,
    status: "played",
    title: null,
  };
}

function slotClub(clubId: string): SlotClub {
  return {
    clubId,
    federationCode: "SP",
    divisionLevel: 1,
    position: 1,
    active: true,
    performanceScore: 100,
    coefficient: 0,
  };
}

function champion(clubId: string): PhaseChampion {
  return {
    ...slotClub(clubId),
    participant: {
      teamExternalId: `team-${clubId}`,
      clubId,
      name: clubId,
      group: null,
      badgeUrl: null,
    },
  };
}

describe("automatic international progression", () => {
  it("waits until every Pré match is resolved", () => {
    const pending = {
      ...playedMatch("pending", "club-00", "club-01", 0, 0),
      status: "scheduled" as const,
      homeScore: null,
      awayScore: null,
    };
    expect(preEstadoresProgression(phase(), [pending])).toBeNull();
    expect(preEstadoresProgression(phase(), [])).toBeNull();
  });

  it("distributes all 32 clubs into exactly 19 Estadores and 13 Prata places", () => {
    const draws = Array.from({ length: 16 }, (_, index) =>
      playedMatch(`draw-${index}`, `club-${String(index * 2).padStart(2, "0")}`,
        `club-${String(index * 2 + 1).padStart(2, "0")}`, 1, 1),
    );
    const result = preEstadoresProgression(phase(), draws);

    expect(result?.estadores).toHaveLength(19);
    expect(result?.copaPrata).toHaveLength(13);
    expect(new Set([...(result?.estadores ?? []), ...(result?.copaPrata ?? [])]).size).toBe(32);
  });

  it("uses objective tie-breaks deterministically and ignores BYEs as matches", () => {
    const competition = phase();
    const results = [
      playedMatch("decisive", "club-00", "club-01", 2, 0),
      ...Array.from({ length: 15 }, (_, index) =>
        playedMatch(`draw-${index}`, `club-${String(index * 2 + 2).padStart(2, "0")}`,
          `club-${String(index * 2 + 3).padStart(2, "0")}`, 0, 0),
      ),
    ];
    const bye: UniverseMatch = {
      ...playedMatch("bye", "club-31", "club-31", 0, 0),
      status: "bye",
    };

    const withoutBye = preEstadoresProgression(competition, results);
    const withBye = preEstadoresProgression(competition, [...results, bye]);
    expect(withBye?.rankedClubIds).toEqual(withoutBye?.rankedClubIds);
    expect(withBye?.rankedClubIds.slice(0, 2)).toEqual(["club-00", "club-02"]);
  });

  it("does not route an incomplete participant set or duplicate clubs", () => {
    expect(() => preEstadoresProgression(
      { ...phase(), participants: phase().participants.slice(0, 31) },
      [playedMatch("one", "club-00", "club-01", 1, 0)],
    )).toThrow(/32 clubes/);
    const duplicate = phase();
    duplicate.participants[31] = { ...duplicate.participants[31], clubId: "club-00" };
    expect(() => preEstadoresProgression(
      duplicate,
      [playedMatch("one", "club-00", "club-01", 1, 0)],
    )).toThrow(/duplicados/);
  });

  it("does not make a Recopa bracket when any champion is missing or duplicated", () => {
    expect(automaticRecopa({
      estadores: slotClub("estadores"),
      prata: null,
      bronze: slotClub("bronze"),
    })).toBeNull();
    expect(automaticRecopa({
      estadores: slotClub("same"),
      prata: slotClub("same"),
      bronze: slotClub("bronze"),
    })).toBeNull();
  });

  it("uses a knockout final result as champion and not a group-stage leader", () => {
    const groupsPhase = phase("groups");
    const groupResult = playedMatch("group", "club-00", "club-01", 3, 0);
    expect(championForPhase(groupsPhase, [groupResult])).toBeNull();

    const knockout = {
      ...phase("knockout"),
      participants: phase("knockout").participants.slice(0, 2),
      rounds: [
        { id: "semi", name: "Semifinal", number: 1 },
        { id: "final", name: "Final", number: 2 },
      ],
    };
    const finalResult = { ...groupResult, id: "final-match", roundId: "final" };
    expect(championForPhase(knockout, [finalResult])?.clubId).toBe("club-00");
  });

  it("schedules Copa de Prata against Copa de Bronze, then the winner against Estadores", () => {
    const champions = {
      estadores: champion("estadores"),
      prata: champion("prata"),
      bronze: champion("bronze"),
    };
    const bracket = automaticRecopa(champions);
    const season = buildRecopaSeason(champions, 2027);

    expect(bracket?.semifinal).toEqual({ copaPrata: "prata", copaBronze: "bronze" });
    expect(bracket?.final).toEqual({ estadores: "estadores", opponent: "semifinal-winner" });
    expect(season?.rounds.map((round) => round.name)).toEqual(["Semifinal", "Final"]);
    expect(season?.matches).toHaveLength(1);
    expect(season?.matches[0]).toMatchObject({
      homeClubId: "prata",
      awayClubId: "bronze",
      status: "scheduled",
    });

    const semifinalResult = {
      ...season!.matches[0],
      homeScore: 1,
      awayScore: 2,
      status: "played" as const,
    };
    const progressed = addRecopaFinal(season!, [semifinalResult]);
    expect(progressed?.matches[1]).toMatchObject({
      homeClubId: "estadores",
      awayClubId: "bronze",
      status: "scheduled",
      title: "Final",
    });
    expect(addRecopaFinal(progressed!, progressed!.matches)).toBeNull();
  });
});
