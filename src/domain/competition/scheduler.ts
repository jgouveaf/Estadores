export interface ScheduledMatch {
  roundNumber: number;
  roundName: string;
  homeId: string;
  awayId: string | null;
  status: "scheduled" | "bye";
  leg: 1 | 2;
}

export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generates a balanced round-robin schedule using the circle method.
 * Odd participant counts automatically receive a BYE per round.
 */
export function generateRoundRobinSchedule(
  participantIds: readonly string[],
  options: { legs: "single" | "double"; shuffle?: boolean; seed?: number },
): ScheduledMatch[] {
  if (participantIds.length < 2) {
    throw new Error("São necessários pelo menos 2 participantes para gerar tabela.");
  }
  const unique = new Set(participantIds);
  if (unique.size !== participantIds.length) {
    throw new Error("Lista de participantes contém IDs duplicados.");
  }

  const rng = createSeededRng(options.seed ?? 42);
  const teams = options.shuffle ? shuffleWithRng(participantIds, rng) : [...participantIds];
  const hasBye = teams.length % 2 === 1;
  if (hasBye) teams.push("__BYE__");

  const n = teams.length;
  const roundsPerLeg = n - 1;
  const firstLeg: ScheduledMatch[] = [];

  const rotating = teams.slice(1);
  const fixed = teams[0];

  for (let r = 0; r < roundsPerLeg; r++) {
    const roundNumber = r + 1;
    const roundName = `${roundNumber}ª Rodada`;
    const order = [fixed, ...rotating];

    for (let i = 0; i < n / 2; i++) {
      const t1 = order[i];
      const t2 = order[n - 1 - i];
      const swap = (r + i) % 2 === 1;
      const home = swap ? t2 : t1;
      const away = swap ? t1 : t2;

      if (home === "__BYE__" || away === "__BYE__") {
        const real = home === "__BYE__" ? away : home;
        firstLeg.push({
          roundNumber,
          roundName,
          homeId: real,
          awayId: null,
          status: "bye",
          leg: 1,
        });
      } else {
        firstLeg.push({
          roundNumber,
          roundName,
          homeId: home,
          awayId: away,
          status: "scheduled",
          leg: 1,
        });
      }
    }

    rotating.unshift(rotating.pop()!);
  }

  if (options.legs === "single") return firstLeg;

  const secondLeg: ScheduledMatch[] = firstLeg.map((m) => {
    const roundNumber = m.roundNumber + roundsPerLeg;
    return {
      roundNumber,
      roundName: `${roundNumber}ª Rodada`,
      homeId: m.status === "bye" ? m.homeId : m.awayId!,
      awayId: m.status === "bye" ? null : m.homeId,
      status: m.status,
      leg: 2,
    };
  });

  return [...firstLeg, ...secondLeg];
}

export interface DrawParticipant {
  id: string;
  federationCode?: string | null;
  pot?: number | null;
}

export interface DrawnGroup {
  name: string;
  participants: DrawParticipant[];
}

/**
 * Draws participants into balanced groups, respecting pots and optional federation separation.
 */
export function drawIntoGroups(
  participants: readonly DrawParticipant[],
  options: { groupCount: number; forbidSameFederation?: boolean; seed?: number },
): DrawnGroup[] {
  if (options.groupCount < 1) throw new Error("Quantidade de grupos deve ser >= 1.");
  if (participants.length < options.groupCount) {
    throw new Error("Participantes insuficientes para a quantidade de grupos.");
  }

  const rng = createSeededRng(options.seed ?? 101);
  const groups: DrawnGroup[] = Array.from({ length: options.groupCount }, (_, i) => ({
    name: `Grupo ${String.fromCharCode(65 + i)}`,
    participants: [],
  }));

  const pots = new Map<number, DrawParticipant[]>();
  for (const p of participants) {
    const potKey = p.pot ?? 1;
    const list = pots.get(potKey) ?? [];
    list.push(p);
    pots.set(potKey, list);
  }

  const sortedPots = [...pots.entries()].sort((a, b) => a[0] - b[0]);
  for (const [, potMembers] of sortedPots) {
    const shuffled = shuffleWithRng(potMembers, rng);
    for (const candidate of shuffled) {
      const sortedGroups = [...groups].sort((a, b) => a.participants.length - b.participants.length);
      const target =
        (options.forbidSameFederation && candidate.federationCode
          ? sortedGroups.find(
              (g) => !g.participants.some((m) => m.federationCode === candidate.federationCode),
            )
          : undefined) ?? sortedGroups[0];
      target.participants.push(candidate);
    }
  }

  return groups;
}

export interface KnockoutSlotMatch {
  roundIndex: number;
  roundName: string;
  tieIndex: number;
  homeId: string | null;
  awayId: string | null;
  leg: 1 | 2;
  status: "scheduled" | "bye";
  isThirdPlace: boolean;
}

function knockoutRoundName(tiesCount: number): string {
  if (tiesCount === 1) return "Final";
  if (tiesCount === 2) return "Semifinal";
  if (tiesCount === 4) return "Quartas de Final";
  if (tiesCount === 8) return "Oitavas de Final";
  return `Fase de ${tiesCount * 2}`;
}

/**
 * Generates the opening knockout round (with BYEs padded to next power of 2).
 */
export function generateKnockoutOpeningRound(
  participantIds: readonly string[],
  options: { twoLegged: boolean; shuffle?: boolean; seed?: number },
): KnockoutSlotMatch[] {
  if (participantIds.length < 2) throw new Error("Mata-mata exige ao menos 2 participantes.");
  const rng = createSeededRng(options.seed ?? 77);
  const ordered = options.shuffle ? shuffleWithRng(participantIds, rng) : [...participantIds];

  let bracketSize = 2;
  while (bracketSize < ordered.length) bracketSize *= 2;

  const padded: Array<string | null> = [...ordered];
  while (padded.length < bracketSize) padded.push(null);

  const tiesCount = bracketSize / 2;
  const roundName = knockoutRoundName(tiesCount);
  const matches: KnockoutSlotMatch[] = [];

  for (let i = 0; i < tiesCount; i++) {
    const home = padded[i];
    const away = padded[bracketSize - 1 - i];
    if (home && away) {
      matches.push({
        roundIndex: 1,
        roundName,
        tieIndex: i + 1,
        homeId: home,
        awayId: away,
        leg: 1,
        status: "scheduled",
        isThirdPlace: false,
      });
      if (options.twoLegged) {
        matches.push({
          roundIndex: 1,
          roundName,
          tieIndex: i + 1,
          homeId: away,
          awayId: home,
          leg: 2,
          status: "scheduled",
          isThirdPlace: false,
        });
      }
    } else {
      matches.push({
        roundIndex: 1,
        roundName,
        tieIndex: i + 1,
        homeId: home ?? away,
        awayId: null,
        leg: 1,
        status: "bye",
        isThirdPlace: false,
      });
    }
  }

  return matches;
}

export interface TieLegResult {
  homeId: string;
  awayId: string;
  homeScore: number;
  awayScore: number;
  homePenalties?: number | null;
  awayPenalties?: number | null;
}

export function resolveKnockoutTie(
  leg1: TieLegResult,
  leg2?: TieLegResult | null,
  options: { awayGoals?: boolean } = {},
): { winnerId: string | null; decidedBy: "regular" | "away_goals" | "penalties" | "pending" } {
  const teamA = leg1.homeId;
  const teamB = leg1.awayId;

  const goalsA = leg1.homeScore + (leg2 ? leg2.awayScore : 0);
  const goalsB = leg1.awayScore + (leg2 ? leg2.homeScore : 0);

  if (goalsA > goalsB) return { winnerId: teamA, decidedBy: "regular" };
  if (goalsB > goalsA) return { winnerId: teamB, decidedBy: "regular" };

  if (options.awayGoals && leg2) {
    const awayGoalsA = leg2.awayScore;
    const awayGoalsB = leg1.awayScore;
    if (awayGoalsA > awayGoalsB) return { winnerId: teamA, decidedBy: "away_goals" };
    if (awayGoalsB > awayGoalsA) return { winnerId: teamB, decidedBy: "away_goals" };
  }

  const lastLeg = leg2 ?? leg1;
  if (
    lastLeg.homePenalties !== null &&
    lastLeg.homePenalties !== undefined &&
    lastLeg.awayPenalties !== null &&
    lastLeg.awayPenalties !== undefined &&
    lastLeg.homePenalties !== lastLeg.awayPenalties
  ) {
    const penWinner =
      lastLeg.homePenalties > lastLeg.awayPenalties ? lastLeg.homeId : lastLeg.awayId;
    return { winnerId: penWinner, decidedBy: "penalties" };
  }

  return { winnerId: null, decidedBy: "pending" };
}
