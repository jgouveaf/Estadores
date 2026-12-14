import fs from "node:fs";
import path from "node:path";
import { isStateChampionship } from "../../src/data/sources";

export interface RawZones {
  first: number;
  first2: number;
  last: number;
  last2: number;
}

export function yearOf(text: string): number {
  const match = text.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  return match ? Number.parseInt(match[1], 10) : 0;
}

export function divisionOf(text: string): string | null {
  const match = text.match(/S[eé]rie\s+([A-Z])\b/i);
  return match ? `Série ${match[1].toUpperCase()}` : null;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name === "fs.json") out.push(full);
  }
  return out;
}

/** Reads the original Copa Fácil zones for every state/division/year. */
export function collectRawZones(
  root = path.join("data", "raw", "copafacil"),
): Map<string, Map<string, Map<number, RawZones>>> {
  const byState = new Map<string, Map<string, Map<number, RawZones>>>();
  for (const key of fs.readdirSync(root)) {
    if (!isStateChampionship(key)) continue;
    const base = path.join(root, key);
    if (!fs.existsSync(base)) continue;
    const byDivision = new Map<string, Map<number, RawZones>>();
    for (const file of walk(base)) {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
      } catch {
        continue;
      }
      for (const phase of Object.values(data)) {
        if (!phase || typeof phase !== "object") continue;
        const record = phase as Record<string, unknown>;
        const title = String(record.title ?? "");
        const year = yearOf(title);
        const division = divisionOf(title);
        if (!year || !division || record.ptsEli !== true) continue;
        const years = byDivision.get(division) ?? new Map<number, RawZones>();
        years.set(year, {
          first: Number(record.first ?? 0),
          first2: Number(record.first2 ?? 0),
          last: Number(record.last ?? 0),
          last2: Number(record.last2 ?? 0),
        });
        byDivision.set(division, years);
      }
    }
    if (byDivision.size > 0) byState.set(key, byDivision);
  }
  return byState;
}

/** Same edition when present, otherwise the closest previous export (or latest). */
export function referenceZones(
  years: Map<number, RawZones>,
  year: number,
): { zones: RawZones; year: number } | null {
  const exact = years.get(year);
  if (exact) return { zones: exact, year };
  const earlier = [...years.entries()]
    .filter(([entryYear]) => entryYear <= year)
    .sort((left, right) => right[0] - left[0])[0];
  if (earlier) return { zones: earlier[1], year: earlier[0] };
  const latest = [...years.entries()].sort((left, right) => right[0] - left[0])[0];
  return latest ? { zones: latest[1], year: latest[0] } : null;
}
