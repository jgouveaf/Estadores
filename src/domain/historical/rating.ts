export type RatingConfidence = "unknown" | "estimated" | "moderate" | "high";

export interface HistoricalClubRating {
  clubId: string;
  year: number;
  historicalStrength: number;
  dynamicStrength: number;
  attackStrength: number;
  defenseStrength: number;
  competitiveLevel: number;
  uncertainty: number;
  confidence: RatingConfidence;
  isEstimate: boolean;
  sources: readonly string[];
  missingData: readonly string[];
  methodologyVersion: string;
  updatedAt: string;
}

export interface RatingUpdateSignal {
  previous: HistoricalClubRating;
  performanceAdjustment: number;
  promotionAdjustment: number;
  relegationAdjustment: number;
  titleAdjustment: number;
  internationalAdjustment: number;
  decayToMean: number;
}

export function clampRating(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function updateDynamicRating(signal: RatingUpdateSignal): number {
  if (signal.decayToMean < 0 || signal.decayToMean > 1) {
    throw new Error("A regressão à média deve estar entre 0 e 1.");
  }
  const boundedCampaign =
    Math.max(-8, Math.min(8, signal.performanceAdjustment))
    + Math.max(-4, Math.min(4, signal.promotionAdjustment))
    + Math.max(-4, Math.min(4, signal.relegationAdjustment))
    + Math.max(-6, Math.min(6, signal.titleAdjustment))
    + Math.max(-6, Math.min(6, signal.internationalAdjustment));
  const meanReversion = (50 - signal.previous.dynamicStrength) * signal.decayToMean;
  return clampRating(signal.previous.dynamicStrength + boundedCampaign + meanReversion);
}

export function mergeHistoricalAndDynamic(
  historicalStrength: number,
  dynamicStrength: number,
  dynamicInfluence: number,
): number {
  if (dynamicInfluence < 0 || dynamicInfluence > 1) {
    throw new Error("A influência dinâmica deve estar entre 0 e 1.");
  }
  return clampRating(
    historicalStrength * (1 - dynamicInfluence)
    + dynamicStrength * dynamicInfluence,
  );
}
