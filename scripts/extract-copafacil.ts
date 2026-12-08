import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { officialSources } from "../src/data/sources";

const ENDPOINTS = [
  "info",
  "more_info",
  "teams",
  "fs",
  "m_set",
  "matchs",
  "name_groups",
  "table_itens",
  "places",
] as const;

type Endpoint = (typeof ENDPOINTS)[number];

interface SourceSummary {
  key: string;
  name: string;
  kind: string;
  federationCode?: string;
  eventId: string;
  title: string | null;
  teamsCount: number;
  phasesCount: number;
  roundsCount: number;
  matchesCount: number;
  groupsCount: number;
  byesCount: number;
  files: Record<Endpoint, { status: number; bytes: number; sha256: string; isNull: boolean }>;
}

function extractEventId(url: string): string {
  const parsed = new URL(url);
  return parsed.pathname.replace(/^\/+/, "").split("/")[0];
}

function countKeys(value: unknown): number {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  return Object.keys(value).length;
}

async function main() {
  const copafacilSources = officialSources.filter((s) => s.url.includes("copafacil.com"));
  const baseDir = path.join(process.cwd(), "data", "raw", "copafacil");
  await mkdir(baseDir, { recursive: true });

  const summaries: SourceSummary[] = [];

  for (const source of copafacilSources) {
    const eventId = extractEventId(source.url);
    const dir = path.join(baseDir, source.key);
    await mkdir(dir, { recursive: true });

    const files = {} as SourceSummary["files"];
    const parsed: Partial<Record<Endpoint, unknown>> = {};

    for (const endpoint of ENDPOINTS) {
      const url = `https://firebase-database.b-cdn.net/events/${eventId}/${endpoint}.json`;
      const res = await fetch(url, {
        headers: { "user-agent": "UniversoEstadoresMigration/0.2 (authorized public-source audit)" },
      });
      const text = await res.text();
      const sha256 = createHash("sha256").update(text).digest("hex");
      const trimmed = text.trim();
      const isNull = trimmed === "null" || trimmed === "";
      files[endpoint] = { status: res.status, bytes: Buffer.byteLength(text, "utf8"), sha256, isNull };

      await writeFile(path.join(dir, `${endpoint}.json`), text, "utf8");
      if (res.ok && !isNull) {
        try {
          parsed[endpoint] = JSON.parse(text);
        } catch {
          parsed[endpoint] = null;
        }
      }
    }

    const infoObj = parsed.info as { info?: { title?: string }; m_evt?: boolean } | null;
    const matchsObj = parsed.matchs as Record<string, { team1?: string; team2?: string; evt?: string }> | null;
    let byesCount = 0;
    const subEventIds = new Set<string>();
    if (matchsObj && typeof matchsObj === "object") {
      for (const m of Object.values(matchsObj)) {
        if (m && m.team1 && m.team2 && m.team1 === m.team2) byesCount += 1;
        if (m && typeof m.evt === "string" && m.evt.length > 0) subEventIds.add(m.evt);
      }
    }

    const subEvents: Array<{
      eventId: string;
      title: string | null;
      teamsCount: number;
      phasesCount: number;
      roundsCount: number;
      groupsCount: number;
    }> = [];

    for (const subId of subEventIds) {
      const subDir = path.join(dir, "subevents", subId.replace(/[^a-zA-Z0-9_@-]/g, "_"));
      await mkdir(subDir, { recursive: true });
      const subParsed: Partial<Record<Endpoint, unknown>> = {};
      for (const endpoint of ENDPOINTS) {
        const url = `https://firebase-database.b-cdn.net/events/${encodeURIComponent(subId)}/${endpoint}.json`;
        const res = await fetch(url, {
          headers: { "user-agent": "UniversoEstadoresMigration/0.2 (authorized public-source audit)" },
        });
        const text = await res.text();
        await writeFile(path.join(subDir, `${endpoint}.json`), text, "utf8");
        const trimmed = text.trim();
        if (res.ok && trimmed !== "null" && trimmed !== "") {
          try {
            subParsed[endpoint] = JSON.parse(text);
          } catch {
            subParsed[endpoint] = null;
          }
        }
      }
      const subInfo = subParsed.info as { info?: { title?: string } } | null;
      subEvents.push({
        eventId: subId,
        title: subInfo?.info?.title ?? null,
        teamsCount: countKeys(subParsed.teams),
        phasesCount: countKeys(subParsed.fs),
        roundsCount: countKeys(subParsed.m_set),
        groupsCount: countKeys(subParsed.name_groups),
      });
    }

    const summary: SourceSummary = {
      key: source.key,
      name: source.name,
      kind: source.kind,
      federationCode: source.federationCode,
      eventId,
      title: infoObj?.info?.title ?? null,
      teamsCount: countKeys(parsed.teams),
      phasesCount: countKeys(parsed.fs),
      roundsCount: countKeys(parsed.m_set),
      matchesCount: countKeys(parsed.matchs),
      groupsCount: countKeys(parsed.name_groups),
      byesCount,
      files,
    };
    summaries.push(summary);
    console.log(
      `[${source.key}] title=${summary.title ?? "?"} teams=${summary.teamsCount} phases=${summary.phasesCount} rounds=${summary.roundsCount} matches=${summary.matchesCount} (byes=${summary.byesCount}) groups=${summary.groupsCount}`,
    );
  }

  await writeFile(
    path.join(baseDir, "manifest.json"),
    JSON.stringify({ extractorVersion: "0.2.0", capturedAt: new Date().toISOString(), summaries }, null, 2),
    "utf8",
  );

  const totalTeams = summaries.reduce((acc, s) => acc + s.teamsCount, 0);
  const totalMatches = summaries.reduce((acc, s) => acc + s.matchesCount, 0);
  const totalPhases = summaries.reduce((acc, s) => acc + s.phasesCount, 0);
  console.log(`\nConcluído: ${summaries.length} fontes, ${totalTeams} registros de equipes, ${totalPhases} fases, ${totalMatches} partidas.`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
