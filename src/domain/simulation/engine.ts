import { createSeededRng } from "./../competition/scheduler";
import type { FormResult } from "./../competition/types";

export interface ClubStrengthProfile {
  id: string;
  overallStrength?: number; // 0..100 (optional override; derived from attack/defense if omitted)
  attackStrength: number;   // 0..100
  defenseStrength: number;  // 0..100
  recentForm?: FormResult[];
}

export interface SimulationConfig {
  homeAdvantage: number;   // 0..0.5 (default ~0.12)
  randomness: number;      // 0..1 (default 0.25; higher = flatter Elo gap)
  upsetFactor: number;     // 0..1 (default 0.15; boosts underdog variance)
  baseGoalsPerTeam: number; // default 1.28
  seed?: number;
  allowPenalties?: boolean;
}

export interface SimulatedMatchResult {
  homeId: string;
  awayId: string;
  homeScore: number;
  awayScore: number;
  homePenalties: number | null;
  awayPenalties: number | null;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
}

export const DEFAULT_SIMULATION_CONFIG: SimulationConfig = {
  homeAdvantage: 0.12,
  randomness: 0.25,
  upsetFactor: 0.15,
  baseGoalsPerTeam: 1.28,
  allowPenalties: false,
};

function formBonus(form?: FormResult[]): number {
  if (!form || form.length === 0) return 0;
  const recent = form.slice(-5);
  let score = 0;
  for (const r of recent) {
    if (r === "W") score += 1;
    else if (r === "L") score -= 1;
  }
  return (score / recent.length) * 0.08;
}

function samplePoisson(lambda: number, rng: () => number): number {
  const safeLambda = Math.max(0.15, Math.min(lambda, 6.5));
  const L = Math.exp(-safeLambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rng();
  } while (p > L && k < 15);
  return k - 1;
}

export function simulatePenalties(rng: () => number): { homePenalties: number; awayPenalties: number } {
  let home = 0;
  let away = 0;
  for (let i = 0; i < 5; i++) {
    if (rng() < 0.76) home += 1;
    if (rng() < 0.76) away += 1;
    const remHome = 4 - i;
    const remAway = 4 - i;
    if (home > away + remAway || away > home + remHome) {
      return { homePenalties: home, awayPenalties: away };
    }
  }
  while (home === away) {
    const h = rng() < 0.74 ? 1 : 0;
    const a = rng() < 0.74 ? 1 : 0;
    home += h;
    away += a;
  }
  return { homePenalties: home, awayPenalties: away };
}

/**
 * Elo + Poisson football match simulator.
 * Guarantees deterministic reproduction when a numeric seed is supplied.
 */
export function simulateMatch(
  home: ClubStrengthProfile,
  away: ClubStrengthProfile,
  config: Partial<SimulationConfig> = {},
  rng: () => number = createSeededRng(config.seed ?? Date.now()),
): SimulatedMatchResult {
  const cfg = { ...DEFAULT_SIMULATION_CONFIG, ...config };

  const homeOverall = home.overallStrength ?? (home.attackStrength + home.defenseStrength) / 2;
  const awayOverall = away.overallStrength ?? (away.attackStrength + away.defenseStrength) / 2;

  // Elo-style win expectation compresses extreme gaps as randomness/upsetFactor rise
  const gapCompression = Math.max(0.2, 1 - cfg.randomness * 0.65 - cfg.upsetFactor * 0.35);
  const eloDiff = (homeOverall - awayOverall) * gapCompression;
  const eloMultiplier = Math.pow(10, eloDiff / 120);

  const homeAttackVsAwayDef = (home.attackStrength - away.defenseStrength) / 140;
  const awayAttackVsHomeDef = (away.attackStrength - home.defenseStrength) / 140;

  const noiseHome = (rng() - 0.5) * cfg.randomness * 0.45;
  const noiseAway = (rng() - 0.5) * cfg.randomness * 0.45;

  // Occasional upset boost for the underdog
  const underdogIsHome = homeOverall < awayOverall;
  const upsetRoll = rng() < cfg.upsetFactor * 0.45;
  const upsetHomeBoost = upsetRoll && underdogIsHome ? 0.45 : 0;
  const upsetAwayBoost = upsetRoll && !underdogIsHome ? 0.45 : 0;

  const lambdaHome = Math.max(
    0.25,
    cfg.baseGoalsPerTeam *
      (1 + cfg.homeAdvantage + homeAttackVsAwayDef * 0.5 + formBonus(home.recentForm) + noiseHome + upsetHomeBoost) *
      Math.min(1.85, Math.max(0.55, Math.sqrt(eloMultiplier))),
  );

  const lambdaAway = Math.max(
    0.25,
    cfg.baseGoalsPerTeam *
      (1 - cfg.homeAdvantage * 0.35 + awayAttackVsHomeDef * 0.5 + formBonus(away.recentForm) + noiseAway + upsetAwayBoost) *
      Math.min(1.85, Math.max(0.55, 1 / Math.sqrt(eloMultiplier))),
  );

  const homeScore = samplePoisson(lambdaHome, rng);
  const awayScore = samplePoisson(lambdaAway, rng);

  let homePenalties: number | null = null;
  let awayPenalties: number | null = null;
  if (cfg.allowPenalties && homeScore === awayScore) {
    const pens = simulatePenalties(rng);
    homePenalties = pens.homePenalties;
    awayPenalties = pens.awayPenalties;
  }

  return {
    homeId: home.id,
    awayId: away.id,
    homeScore,
    awayScore,
    homePenalties,
    awayPenalties,
    expectedHomeGoals: Math.round(lambdaHome * 100) / 100,
    expectedAwayGoals: Math.round(lambdaAway * 100) / 100,
  };
}

export function simulateBatchMatches(
  fixtures: ReadonlyArray<{ id: string; homeId: string; awayId: string }>,
  profiles: ReadonlyMap<string, ClubStrengthProfile>,
  config: Partial<SimulationConfig> = {},
): Array<SimulatedMatchResult & { matchId: string }> {
  const rng = createSeededRng(config.seed ?? Date.now());
  const defaultProfile = (id: string): ClubStrengthProfile => ({
    id,
    attackStrength: 50,
    defenseStrength: 50,
  });

  return fixtures.map((f) => {
    const home = profiles.get(f.homeId) ?? defaultProfile(f.homeId);
    const away = profiles.get(f.awayId) ?? defaultProfile(f.awayId);
    const res = simulateMatch(home, away, config, rng);
    return { matchId: f.id, ...res };
  });
}
