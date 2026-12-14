import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import type { UniverseDataset, UniverseSeason } from "../src/lib/universe-data";

function yearOf(season: UniverseSeason): number | null {
  const year = Number.parseInt(season.label.match(/(?:19|20)\d{2}/)?.[0] ?? "", 10);
  return Number.isFinite(year) ? year : null;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado.");
  // Audit what production receives from the committed dataset. The worktree
  // may contain an unfinished local migration and must not create false hits.
  const dataset = JSON.parse(
    execFileSync("git", ["show", "HEAD:data/normalized/universe.json"], {
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    }),
  ) as UniverseDataset;
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase.from("managed_phases").select("payload");
  if (error) throw error;
  const managed = (data ?? []).map((row) => row.payload as UniverseSeason);
  const managedLabels = new Set(managed.map((season) => `${season.competitionKey}:${season.label}`));
  const effective = [
    ...managed,
    ...dataset.seasons.filter(
      (season) => !managedLabels.has(`${season.competitionKey}:${season.label}`),
    ),
  ].filter((season) => season.scope === "domestic" && season.format !== "knockout");

  const editions = new Map<string, UniverseSeason[]>();
  for (const season of effective) {
    const year = yearOf(season);
    if (!year) continue;
    const edition = `${season.competitionKey}:${year}`;
    editions.set(edition, [...(editions.get(edition) ?? []), season]);
  }
  let duplicates = 0;
  for (const [edition, seasons] of editions) {
    const membership = new Map<string, { name: string; divisions: string[] }>();
    for (const season of seasons) {
      for (const participant of season.participants) {
        const entry = membership.get(participant.clubId) ?? { name: participant.name, divisions: [] };
        entry.divisions.push(season.label);
        membership.set(participant.clubId, entry);
      }
    }
    for (const entry of membership.values()) {
      if (new Set(entry.divisions).size < 2) continue;
      duplicates += 1;
      console.log(`DUP\t${edition}\t${entry.name}\t${entry.divisions.join(" | ")}`);
    }
  }
  console.log(`Duplicidades entre divisões: ${duplicates}`);
  if (duplicates > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
