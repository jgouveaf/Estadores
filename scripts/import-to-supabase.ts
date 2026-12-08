import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { officialSources } from "../src/data/sources";
import type { MigrationReport, UniverseDataset } from "../src/lib/universe-data";

async function loadEnvLocal() {
  try {
    const raw = await readFile(path.join(process.cwd(), ".env.local"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^([^#=]+)=(.*)$/);
      if (match && !process.env[match[1].trim()]) {
        process.env[match[1].trim()] = match[2].trim().replace(/^"|"$/g, "");
      }
    }
  } catch {
    // ignore
  }
}

async function main() {
  await loadEnvLocal();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    console.error("Erro: defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env.local para importar ao Supabase.");
    process.exitCode = 1;
    return;
  }

  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const dataset = JSON.parse(
    await readFile(path.join(process.cwd(), "data", "normalized", "universe.json"), "utf8"),
  ) as UniverseDataset;
  const report = JSON.parse(
    await readFile(path.join(process.cwd(), "data", "normalized", "migration-report.json"), "utf8"),
  ) as MigrationReport;

  console.log(`Iniciando importação idempotente: ${dataset.clubs.length} clubes, ${dataset.seasons.length} fases/temporadas...`);

  // 1. Federations
  const leagueSources = officialSources.filter((s) => s.kind === "league");
  const federationRows = leagueSources.map((s) => ({
    code: s.federationCode!,
    name: `Federação ${s.name}`,
    short_name: s.federationCode!,
  }));

  const { data: feds, error: fedErr } = await supabase
    .from("federations")
    .upsert(federationRows, { onConflict: "code" })
    .select("id, code");
  if (fedErr) throw fedErr;
  const fedMap = new Map((feds ?? []).map((f) => [f.code, f.id]));

  const { data: intlFed } = await supabase
    .from("federations")
    .upsert({ code: "INTL", name: "Confederação Estadores", short_name: "INTL" }, { onConflict: "code" })
    .select("id, code")
    .single();
  if (intlFed) fedMap.set("INTL", intlFed.id);

  // 2. Competitions
  const compRows = officialSources
    .filter((s) => s.kind !== "award")
    .map((s) => ({
      federation_id: s.federationCode ? (fedMap.get(s.federationCode) ?? null) : null,
      name: s.name,
      slug: s.key,
      participant_kind: s.key === "brazil-cup" ? "state_team" : "club",
      scope: s.kind === "league" ? "domestic" : "international",
    }));

  const { data: comps, error: compErr } = await supabase
    .from("competitions")
    .upsert(compRows, { onConflict: "slug" })
    .select("id, slug");
  if (compErr) throw compErr;
  const compMap = new Map((comps ?? []).map((c) => [c.slug, c.id]));

  // 3. Clubs (deduplicate by slug and by federation_id + canonical_name within batch)
  const seenSlugs = new Set<string>();
  const seenFedNames = new Set<string>();
  const clubRows: Array<{
    federation_id: string;
    canonical_name: string;
    slug: string;
  }> = [];
  const clubSlugByDatasetId = new Map<string, string>();

  for (const c of dataset.clubs) {
    const fedId = fedMap.get(c.federationCode ?? "INTL")!;
    const fedNameKey = `${fedId}::${c.canonicalName}`;
    if (seenFedNames.has(fedNameKey)) {
      const existing = clubRows.find((r) => r.federation_id === fedId && r.canonical_name === c.canonicalName);
      if (existing) clubSlugByDatasetId.set(c.id, existing.slug);
      continue;
    }
    let uniqueSlug = c.slug;
    let suffix = 2;
    while (seenSlugs.has(uniqueSlug)) {
      uniqueSlug = `${c.slug}-${suffix++}`;
    }
    seenSlugs.add(uniqueSlug);
    seenFedNames.add(fedNameKey);
    clubRows.push({
      federation_id: fedId,
      canonical_name: c.canonicalName,
      slug: uniqueSlug,
    });
    clubSlugByDatasetId.set(c.id, uniqueSlug);
  }

  const clubDbIdBySlug = new Map<string, string>();
  for (let i = 0; i < clubRows.length; i += 200) {
    const chunk = clubRows.slice(i, i + 200);
    const { data, error } = await supabase
      .from("clubs")
      .upsert(chunk, { onConflict: "slug" })
      .select("id, slug");
    if (error) throw error;
    for (const row of data ?? []) clubDbIdBySlug.set(row.slug, row.id);
  }

  // 4. Seasons, Stages, Entries & Matches (for club competitions)
  let importedSeasons = 0;
  let importedMatches = 0;

  for (const s of dataset.seasons) {
    const compId = compMap.get(s.competitionKey);
    if (!compId) continue;

    // Ensure unique season label per competition
    const { data: seasonRow, error: seasonErr } = await supabase
      .from("seasons")
      .upsert(
        {
          competition_id: compId,
          label: s.label,
          status: "completed",
        },
        { onConflict: "competition_id,label" },
      )
      .select("id")
      .single();
    if (seasonErr) throw seasonErr;
    importedSeasons += 1;

    const { data: regRow, error: regErr } = await supabase
      .from("regulation_versions")
      .upsert(
        {
          season_id: seasonRow.id,
          version: 1,
          rules: {
            format: s.format,
            points: { win: 3, draw: 1, loss: 0 },
            tieBreakers: ["points", "wins", "goal_difference", "goals_for"],
            legs: s.twoLegged ? "double" : "single",
            zones: s.zones,
          },
        },
        { onConflict: "season_id,version" },
      )
      .select("id")
      .single();
    if (regErr) throw regErr;

    const { data: stageRow, error: stageErr } = await supabase
      .from("stages")
      .upsert(
        {
          season_id: seasonRow.id,
          name: s.label,
          stage_type: s.format === "knockout" ? "knockout" : s.format === "groups" ? "groups" : "league",
          sort_order: 1,
          regulation_version_id: regRow.id,
        },
        { onConflict: "season_id,sort_order" },
      )
      .select("id")
      .single();
    if (stageErr) throw stageErr;

    if (s.competitionKey === "brazil-cup") {
      // State teams handled separately; skip club entries for brazil-cup
      continue;
    }

    // Season entries
    const entryByTeamExternalId = new Map<string, string>();
    const entryRows: Array<{ season_id: string; club_id: string; status: string }> = [];
    const seenClubIdsInSeason = new Set<string>();

    for (const p of s.participants) {
      const slug = clubSlugByDatasetId.get(p.clubId);
      const clubDbId = slug ? clubDbIdBySlug.get(slug) : undefined;
      if (!clubDbId || seenClubIdsInSeason.has(clubDbId)) continue;
      seenClubIdsInSeason.add(clubDbId);
      entryRows.push({ season_id: seasonRow.id, club_id: clubDbId, status: "confirmed" });
    }

    if (entryRows.length > 0) {
      const { data: entries, error: entErr } = await supabase
        .from("season_entries")
        .upsert(entryRows, { onConflict: "season_id,club_id,state_team_id" })
        .select("id, club_id");
      if (entErr) throw entErr;
      const clubToEntry = new Map((entries ?? []).map((e) => [e.club_id, e.id]));
      for (const p of s.participants) {
        const slug = clubSlugByDatasetId.get(p.clubId);
        const clubDbId = slug ? clubDbIdBySlug.get(slug) : undefined;
        const entryId = clubDbId ? clubToEntry.get(clubDbId) : undefined;
        if (entryId) entryByTeamExternalId.set(p.teamExternalId, entryId);
      }
    }

    // Check if matches already exist for this stage (idempotency)
    const { count: existingMatchCount } = await supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("stage_id", stageRow.id);

    if ((existingMatchCount ?? 0) === 0 && s.matches.length > 0) {
      const matchRows = s.matches
        .map((m) => {
          const homeEntryId = entryByTeamExternalId.get(m.homeTeamId);
          const awayEntryId = m.status === "bye" ? null : entryByTeamExternalId.get(m.awayTeamId);
          if (!homeEntryId) return null;
          if (m.status !== "bye" && (!awayEntryId || awayEntryId === homeEntryId)) return null;
          return {
            season_id: seasonRow.id,
            stage_id: stageRow.id,
            home_entry_id: homeEntryId,
            away_entry_id: m.status === "bye" ? null : awayEntryId,
            status: m.status,
            home_score: m.homeScore,
            away_score: m.awayScore,
            home_penalties: m.homePenalties,
            away_penalties: m.awayPenalties,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      for (let i = 0; i < matchRows.length; i += 500) {
        const chunk = matchRows.slice(i, i + 500);
        const { error: mErr } = await supabase.from("matches").insert(chunk);
        if (mErr) throw mErr;
        importedMatches += chunk.length;
      }
    }
  }

  // 5. Audit batch & validation issues
  const { data: batch, error: batchErr } = await supabase
    .from("import_batches")
    .insert({
      source_key: "copafacil-all",
      status: "completed",
      extractor_version: "0.2.0",
      counters: report.totals,
      started_at: dataset.generatedAt || new Date().toISOString(),
      finished_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (batchErr) throw batchErr;

  if (report.issues.length > 0 && batch) {
    await supabase.from("validation_issues").insert(
      report.issues.map((issue) => ({
        batch_id: batch.id,
        entity_type: "club",
        severity: issue.severity === "warning" ? "warning" : "info",
        code: "HOMONYM_OR_REVIEW",
        message: `[${issue.competitionKey}] ${issue.message}`,
      })),
    );
  }

  console.log(
    `Importação concluída: ${feds?.length ?? 0} federações, ${comps?.length ?? 0} competições, ${clubRows.length} clubes, ${importedSeasons} fases/temporadas, ${importedMatches} partidas.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
