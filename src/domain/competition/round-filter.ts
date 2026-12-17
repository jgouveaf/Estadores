import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";

export function matchBelongsToSelectedRound(
  match: UniverseMatch,
  phaseFormat: UniverseSeason["format"],
  round: { id: string; name: string },
): boolean {
  if (round.id === "__all__") return true;
  // Every group generates its own internal round id. The visible round picker
  // represents the shared round number/name, so group phases must match by
  // roundName rather than by the id copied from Group A.
  if (phaseFormat === "groups") return match.roundName === round.name;
  return match.roundId === round.id;
}
