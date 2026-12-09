export interface InternationalResult {
  wins: number;
  draws: number;
  eliminatoryProgress: number;
  title: boolean;
  competitionLevel: 1 | 2 | 3;
  representativeCount: number;
}

export function federationCoefficient(results: readonly InternationalResult[]): number {
  if (results.length === 0) return 0;
  const representatives = results.reduce(
    (total, result) => total + Math.max(1, result.representativeCount),
    0,
  );
  const raw = results.reduce((total, result) => {
    const winPoints = result.wins * 2;
    const drawPoints = result.draws;
    const progressPoints = result.eliminatoryProgress * (0.5 * result.competitionLevel);
    const titlePoints = result.title ? 4 * result.competitionLevel : 0;
    return total + winPoints + drawPoints + progressPoints + titlePoints;
  }, 0);
  return Number((raw / representatives).toFixed(4));
}

export function rollingCoefficient(
  seasonCoefficients: readonly number[],
  latestOnlyCount = 5,
): number {
  const window = seasonCoefficients
    .filter((value) => Number.isFinite(value) && value >= 0)
    .slice(-latestOnlyCount);
  if (window.length === 0) return 0;
  return Number((window.reduce((sum, value) => sum + value, 0) / window.length).toFixed(4));
}
