import type { UniverseSeason } from "./universe-data";

export interface EditionBundle {
  category: string;
  year: string;
  phases: UniverseSeason[];
}

export function isExcludedPaulisteiraoEdition(
  competitionKey: string,
  label: string,
): boolean {
  if (competitionKey !== "paulisteirao") return false;
  const year = Number(label.match(/\b20\d{2}\b/)?.[0]);
  return year >= 2011 && year <= 2024;
}

export function isExcludedCompetitionEdition(
  competitionKey: string,
  label: string,
): boolean {
  return isExcludedPaulisteiraoEdition(competitionKey, label)
    || (competitionKey === "mineirao" && /\b2027\b/.test(label));
}

export function filterKnockoutParticipants<T extends { teamExternalId: string }>(
  participants: readonly T[],
  activeTeamIds: ReadonlySet<string>,
): T[] {
  if (activeTeamIds.size === 0) return [...participants];
  return participants.filter((participant) => activeTeamIds.has(participant.teamExternalId));
}

export function normalizeMineiraoSeriesBAsLeague<T extends UniverseSeason>(season: T): T {
  if (
    season.competitionKey !== "mineirao"
    || !/^Série\s+B\b/i.test(season.label.trim())
  ) {
    return season;
  }
  return {
    ...season,
    format: "league",
    participants: season.participants.map((participant) => ({ ...participant, group: null })),
    matches: season.matches.map((match) => ({ ...match, group: null })),
  };
}

function isKnockoutPhaseName(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("mata") ||
    lower.includes("fase final") ||
    lower.includes("quartas") ||
    lower.includes("semifinal") ||
    lower.includes("final")
  );
}

export function parseCategoryAndYear(
  season: UniverseSeason,
  defaultCategory = "Edição Principal",
): {
  category: string;
  year: string;
  phaseLabel: string;
} {
  const label = season.label.trim();

  // Pattern 1: "Série A - 2025" or "Série B 2026"
  const serieYear = label.match(/^(Série\s+[A-Z0-9]+)\s*[-–—\s]+(\d{4})/i);
  if (serieYear) {
    return {
      category: serieYear[1].replace(/\s+/g, " ").trim(),
      year: serieYear[2],
      phaseLabel: label,
    };
  }

  // Pattern 2: "Série A - Fase Final" (explicit Série without year)
  const serieOnly = label.match(/^(Série\s+[A-Z0-9]+)\b/i);
  if (serieOnly) {
    return {
      category: serieOnly[1].replace(/\s+/g, " ").trim(),
      year: "Histórico",
      phaseLabel: label,
    };
  }

  // Pattern 3: "Estadores 2025 — GRUPOS" or "Brazil Cup 1956 — Mata-Mata"
  const prefixYear = label.match(/^(.+?)\s+(\d{4})\s*[—–-]\s*(.+)$/);
  if (prefixYear) {
    return { category: defaultCategory, year: prefixYear[2], phaseLabel: prefixYear[3].trim() };
  }

  // Pattern 4: Any 4-digit year in label (e.g., "2025 Mata-Mata", "Mata - Mata - 2025")
  const anyYear = label.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  if (anyYear) {
    const cleanedCat = label
      .replace(anyYear[1], "")
      .replace(/[-–—]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanedCat || isKnockoutPhaseName(cleanedCat)) {
      return {
        category: defaultCategory,
        year: anyYear[1],
        phaseLabel: cleanedCat || label,
      };
    }

    return {
      category: cleanedCat,
      year: anyYear[1],
      phaseLabel: label,
    };
  }

  return {
    category: defaultCategory,
    year: "Histórico",
    phaseLabel: label,
  };
}

export function groupSeasonsByCategoryAndYear(seasons: UniverseSeason[]): {
  categories: string[];
  byCategory: Record<string, Record<string, UniverseSeason[]>>;
} {
  // Determine if this competition uses "Série A" as its primary category
  const hasSerieA = seasons.some((s) => /^Série\s+A\b/i.test(s.label.trim()));
  const defaultCat = hasSerieA ? "Série A" : "Edição Principal";

  const byCategory: Record<string, Record<string, UniverseSeason[]>> = {};
  const unyearedByCat: Record<string, UniverseSeason[]> = {};

  for (const s of seasons) {
    const { category, year } = parseCategoryAndYear(s, defaultCat);
    if (year === "Histórico") {
      if (!unyearedByCat[category]) unyearedByCat[category] = [];
      unyearedByCat[category].push(s);
      continue;
    }
    if (!byCategory[category]) byCategory[category] = {};
    if (!byCategory[category][year]) byCategory[category][year] = [];
    byCategory[category][year].push(s);
  }

  // Pair unyeared phases (like "Fase Final" / "Série A - Fase Final") with the sorted years of that category
  for (const [cat, list] of Object.entries(unyearedByCat)) {
    const existingYears = Object.keys(byCategory[cat] ?? {}).sort((a, b) => a.localeCompare(b));
    if (existingYears.length > 0) {
      list.forEach((s, idx) => {
        const targetYear = existingYears[Math.min(idx, existingYears.length - 1)];
        byCategory[cat][targetYear].push(s);
      });
    } else {
      if (!byCategory[cat]) byCategory[cat] = {};
      byCategory[cat]["Histórico"] = list;
    }
  }

  // Sort phases inside each year: league/groups first, knockout last
  for (const cat of Object.keys(byCategory)) {
    for (const yr of Object.keys(byCategory[cat])) {
      byCategory[cat][yr].sort((a, b) => {
        const rank = (f: UniverseSeason["format"]) => (f === "league" ? 0 : f === "groups" ? 1 : 2);
        return rank(a.format) - rank(b.format);
      });
    }
  }

  const categories = Object.keys(byCategory).sort((a, b) => a.localeCompare(b));
  return { categories, byCategory };
}
