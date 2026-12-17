export function nextEditionYear(competitionKey: string, latestYear: number): number {
  return latestYear + (competitionKey === "brazil-cup" ? 4 : 1);
}
