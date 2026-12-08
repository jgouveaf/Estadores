import type { StandingRow } from "./types";

export interface QualificationRuleSpec {
  id: string;
  name: string;
  kind: "qualification_direct" | "qualification_playoff" | "qualification_secondary" | "promotion" | "relegation";
  fromPosition: number;
  toPosition: number;
  targetCompetitionKey: string;
  targetDivisionLevel?: number;
  priority: number;
  redistributeIfAlreadyQualified?: boolean;
}

export interface QualifiedSlot {
  ruleId: string;
  ruleName: string;
  kind: QualificationRuleSpec["kind"];
  participantId: string;
  position: number;
  targetCompetitionKey: string;
  targetDivisionLevel?: number;
  redistributedFrom?: string;
}

export interface SeasonTransitionPreview {
  championId: string | null;
  runnerUpId: string | null;
  slots: QualifiedSlot[];
  promotedIds: string[];
  relegatedIds: string[];
  internationalIds: string[];
}

/**
 * Resolves champions, promotions, relegations, and international qualification slots
 * with priority ordering and automatic slot redistribution when a club already qualified.
 */
export function resolveSeasonTransitions(
  standings: readonly StandingRow[],
  rules: readonly QualificationRuleSpec[],
  externallyQualifiedIds: ReadonlySet<string> = new Set(),
): SeasonTransitionPreview {
  const orderedRules = [...rules].sort((a, b) => a.priority - b.priority);
  const assignedInternational = new Set<string>(externallyQualifiedIds);
  const slots: QualifiedSlot[] = [];

  for (const rule of orderedRules) {
    const needed = Math.max(0, rule.toPosition - rule.fromPosition + 1);
    let filled = 0;

    for (const row of standings) {
      if (row.position < rule.fromPosition) continue;
      if (filled >= needed) break;

      const isIntl = rule.kind === "qualification_direct"
        || rule.kind === "qualification_playoff"
        || rule.kind === "qualification_secondary";
      if (isIntl && assignedInternational.has(row.participantId)) {
        if (rule.redistributeIfAlreadyQualified) {
          continue;
        }
      }

      if (row.position <= rule.toPosition || rule.redistributeIfAlreadyQualified) {
        if (isIntl) assignedInternational.add(row.participantId);
        slots.push({
          ruleId: rule.id,
          ruleName: rule.name,
          kind: rule.kind,
          participantId: row.participantId,
          position: row.position,
          targetCompetitionKey: rule.targetCompetitionKey,
          targetDivisionLevel: rule.targetDivisionLevel,
        });
        filled += 1;
      }
    }
  }

  return {
    championId: standings[0]?.participantId ?? null,
    runnerUpId: standings[1]?.participantId ?? null,
    slots,
    promotedIds: slots.filter((s) => s.kind === "promotion").map((s) => s.participantId),
    relegatedIds: slots.filter((s) => s.kind === "relegation").map((s) => s.participantId),
    internationalIds: slots
      .filter((s) =>
        s.kind === "qualification_direct"
        || s.kind === "qualification_playoff"
        || s.kind === "qualification_secondary",
      )
      .map((s) => s.participantId),
  };
}
