import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { simulateMatch } from "../src/domain/simulation/engine";

async function main() {
  const simulations = 1000;
  const matchesPerSimulation = 380;
  let goalSum = 0;
  let drawCount = 0;
  let homeWinCount = 0;
  let awayWinCount = 0;
  let upsetCount = 0;
  let goleadaCount = 0;

  for (let simulation = 1; simulation <= simulations; simulation += 1) {
    for (let match = 1; match <= matchesPerSimulation; match += 1) {
      const result = simulateMatch(
        { id: "strong", attackStrength: 68, defenseStrength: 68, overallStrength: 68 },
        { id: "weak", attackStrength: 52, defenseStrength: 53, overallStrength: 52 },
        { seed: simulation * 100000 + match, randomness: 0.25, upsetFactor: 0.15, homeAdvantage: 0.12 },
      );
      const goals = result.homeScore + result.awayScore;
      goalSum += goals;
      if (result.homeScore === result.awayScore) drawCount += 1;
      else if (result.homeScore > result.awayScore) homeWinCount += 1;
      else awayWinCount += 1;
      if (result.awayScore > result.homeScore) upsetCount += 1;
      if (goals >= 5 || Math.abs(result.homeScore - result.awayScore) >= 4) goleadaCount += 1;
    }
  }

  const totalMatches = simulations * matchesPerSimulation;
  const summary = {
    simulations,
    matchesPerSimulation,
    totalMatches,
    averageGoals: goalSum / totalMatches,
    drawRate: drawCount / totalMatches,
    homeWinRate: homeWinCount / totalMatches,
    awayWinRate: awayWinCount / totalMatches,
    upsetRate: upsetCount / totalMatches,
    goleadaRate: goleadaCount / totalMatches,
  };
  const outputDir = path.join(process.cwd(), "data", "validation");
  await mkdir(outputDir, { recursive: true });
  await writeFile(
    path.join(outputDir, "monte-carlo-1000.json"),
    JSON.stringify(summary, null, 2),
    "utf8",
  );
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
