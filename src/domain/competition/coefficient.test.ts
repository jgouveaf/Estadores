import { describe, expect, it } from "vitest";
import { federationCoefficient, rollingCoefficient } from "./coefficient";

describe("federation international coefficient", () => {
  it("normalizes points by representatives", () => {
    const value = federationCoefficient([
      { wins: 3, draws: 1, eliminatoryProgress: 2, title: false, competitionLevel: 1, representativeCount: 2 },
      { wins: 2, draws: 0, eliminatoryProgress: 1, title: true, competitionLevel: 2, representativeCount: 2 },
    ]);
    expect(value).toBeGreaterThan(0);
  });

  it("uses only the latest five seasons", () => {
    expect(rollingCoefficient([1, 2, 3, 4, 5, 100], 5)).toBe(22.8);
  });
});
