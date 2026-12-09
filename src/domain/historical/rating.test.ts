import { describe, expect, it } from "vitest";
import { mergeHistoricalAndDynamic, updateDynamicRating } from "./rating";

describe("historical ratings", () => {
  it("merges real and dynamic strengths without exceeding 100", () => {
    expect(mergeHistoricalAndDynamic(80, 60, 0.25)).toBe(75);
    expect(mergeHistoricalAndDynamic(80, 60, 1)).toBe(60);
  });

  it("updates dynamically with bounded evolution and mean reversion", () => {
    const previous = {
      clubId: "a",
      year: 2026,
      historicalStrength: 50,
      dynamicStrength: 90,
      attackStrength: 65,
      defenseStrength: 65,
      competitiveLevel: 1,
      uncertainty: 8,
      confidence: "moderate" as const,
      isEstimate: true,
      sources: ["test"],
      missingData: [],
      methodologyVersion: "test-v1",
      updatedAt: "2026-12-09",
    };
    const next = updateDynamicRating({
      previous,
      performanceAdjustment: 8,
      promotionAdjustment: 0,
      relegationAdjustment: 0,
      titleAdjustment: 0,
      internationalAdjustment: 0,
      decayToMean: 0.1,
    });
    expect(next).toBeGreaterThan(50);
    expect(next).toBeLessThan(100);
  });
});
