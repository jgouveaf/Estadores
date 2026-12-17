"use client";

import { ClubBadge } from "@/components/ClubBadge";
import type { UniverseMatch, UniverseSeason } from "@/lib/universe-data";

interface BracketTie {
  key: string;
  title: string;
  homeId: string;
  awayId: string;
  homeName: string;
  awayName: string;
  homeBadge: string | null;
  awayBadge: string | null;
  legs: Array<{
    homeScore: number | null;
    awayScore: number | null;
    homePen: number | null;
    awayPen: number | null;
    status: string;
  }>;
  homeAgg: number | null;
  awayAgg: number | null;
  penText: string | null;
  winnerSide: "home" | "away" | null;
  isBye: boolean;
}

function buildRoundTies(
  matches: UniverseMatch[],
  participants: UniverseSeason["participants"],
): BracketTie[] {
  const pMap = new Map(participants.map((p) => [p.teamExternalId, p]));
  const tiesMap = new Map<string, BracketTie>();

  for (const m of matches) {
    const pairKey =
      m.status === "bye" ? `bye-${m.id}` : [m.homeTeamId, m.awayTeamId].sort().join("::");

    const existing = tiesMap.get(pairKey);
    const h = pMap.get(m.homeTeamId);
    const a = pMap.get(m.awayTeamId);

    if (!existing) {
      tiesMap.set(pairKey, {
        key: pairKey,
        title: m.title ?? "",
        homeId: m.homeTeamId,
        awayId: m.awayTeamId,
        homeName: h?.name ?? m.homeTeamId,
        awayName: a?.name ?? m.awayTeamId,
        homeBadge: h?.badgeUrl ?? null,
        awayBadge: a?.badgeUrl ?? null,
        legs: [
          {
            homeScore: m.homeScore,
            awayScore: m.awayScore,
            homePen: m.homePenalties,
            awayPen: m.awayPenalties,
            status: m.status,
          },
        ],
        homeAgg: m.status === "played" ? (m.homeScore ?? 0) : null,
        awayAgg: m.status === "played" ? (m.awayScore ?? 0) : null,
        penText:
          m.homePenalties !== null && m.awayPenalties !== null
            ? `${m.homePenalties}×${m.awayPenalties} pên.`
            : null,
        winnerSide: null,
        isBye: m.status === "bye",
      });
    } else {
      const flipped = m.homeTeamId !== existing.homeId;
      const gHome = m.status === "played" ? (flipped ? (m.awayScore ?? 0) : (m.homeScore ?? 0)) : 0;
      const gAway = m.status === "played" ? (flipped ? (m.homeScore ?? 0) : (m.awayScore ?? 0)) : 0;
      existing.legs.push({
        homeScore: flipped ? m.awayScore : m.homeScore,
        awayScore: flipped ? m.homeScore : m.awayScore,
        homePen: flipped ? m.awayPenalties : m.homePenalties,
        awayPen: flipped ? m.homePenalties : m.awayPenalties,
        status: m.status,
      });
      if (m.status === "played") {
        existing.homeAgg = (existing.homeAgg ?? 0) + gHome;
        existing.awayAgg = (existing.awayAgg ?? 0) + gAway;
      }
      if (m.homePenalties !== null && m.awayPenalties !== null) {
        const pH = flipped ? m.awayPenalties : m.homePenalties;
        const pA = flipped ? m.homePenalties : m.awayPenalties;
        existing.penText = `${pH}×${pA} pên.`;
      }
    }
  }

  for (const tie of tiesMap.values()) {
    if (tie.isBye) {
      tie.winnerSide = "home";
      continue;
    }
    const allPlayed = tie.legs.every((l) => l.status === "played");
    if (!allPlayed || tie.homeAgg === null || tie.awayAgg === null) continue;
    if (tie.homeAgg > tie.awayAgg) tie.winnerSide = "home";
    else if (tie.awayAgg > tie.homeAgg) tie.winnerSide = "away";
    else {
      const last = tie.legs[tie.legs.length - 1];
      if (last.homePen !== null && last.awayPen !== null && last.homePen !== last.awayPen) {
        tie.winnerSide = last.homePen > last.awayPen ? "home" : "away";
      }
    }
  }

  return [...tiesMap.values()];
}

function TieCard({ tie, highlightFinal = false }: { tie: BracketTie; highlightFinal?: boolean }) {
  return (
    <div
      style={{
        background: highlightFinal
          ? "linear-gradient(145deg, color-mix(in srgb, var(--gold) 14%, var(--surface)), var(--surface-muted))"
          : "linear-gradient(145deg, var(--surface), var(--surface-muted))",
        borderColor: highlightFinal ? "var(--gold)" : "var(--border)",
        boxShadow: highlightFinal
          ? "0 0 0 1px color-mix(in srgb, var(--gold) 25%, transparent), 0 16px 36px rgba(0,0,0,.28)"
          : "0 8px 22px rgba(0,0,0,.18)",
      }}
      className="w-52 border rounded-xl overflow-hidden text-[11px] transition-transform hover:-translate-y-0.5"
    >
      {tie.isBye ? (
        <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
          <span className="flex items-center gap-1.5 font-bold truncate">
            <ClubBadge url={tie.homeBadge} name={tie.homeName} size={16} />
            <span className="truncate">{tie.homeName}</span>
          </span>
          <span className="text-[9px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
            BYE
          </span>
        </div>
      ) : (
        <>
          <div
            className="px-3 py-2 flex items-center justify-between gap-2 border-b"
            style={{
              borderColor: "var(--border)",
              borderLeft: tie.winnerSide === "home" ? "3px solid var(--accent)" : "3px solid transparent",
              background:
                tie.winnerSide === "home"
                  ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                  : "transparent",
              opacity: tie.winnerSide === "away" ? 0.62 : 1,
            }}
          >
            <span className="flex items-center gap-1.5 min-w-0 font-semibold">
              <ClubBadge url={tie.homeBadge} name={tie.homeName} size={16} />
              <span className="truncate">{tie.homeName}</span>
            </span>
            <span className="min-w-6 rounded-md px-1.5 py-0.5 text-center font-black shrink-0" style={{ background: "var(--surface-muted)" }}>
              {tie.homeAgg !== null ? tie.homeAgg : "-"}
            </span>
          </div>
          <div
            className="px-3 py-2 flex items-center justify-between gap-2"
            style={{
              borderLeft: tie.winnerSide === "away" ? "3px solid var(--accent)" : "3px solid transparent",
              background:
                tie.winnerSide === "away"
                  ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                  : "transparent",
              opacity: tie.winnerSide === "home" ? 0.62 : 1,
            }}
          >
            <span className="flex items-center gap-1.5 min-w-0 font-semibold">
              <ClubBadge url={tie.awayBadge} name={tie.awayName} size={16} />
              <span className="truncate">{tie.awayName}</span>
            </span>
            <span className="min-w-6 rounded-md px-1.5 py-0.5 text-center font-black shrink-0" style={{ background: "var(--surface-muted)" }}>
              {tie.awayAgg !== null ? tie.awayAgg : "-"}
            </span>
          </div>
          {tie.penText && (
            <div
              className="px-2 py-0.5 text-[9px] font-bold text-center border-t"
              style={{ borderColor: "var(--border)", color: "var(--gold)" }}
            >
              {tie.penText}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function KnockoutBracket({
  season,
  matches,
}: {
  season: UniverseSeason;
  matches: UniverseMatch[];
}) {
  const rounds = season.rounds.length > 0 ? season.rounds : [{ id: "__all__", name: "Mata-Mata", number: 1 }];

  const parsedRounds = rounds
    .map((r) => {
      const rMatches = matches.filter((m) => (r.id === "__all__" ? true : m.roundId === r.id));
      return {
        id: r.id,
        name: r.name,
        ties: buildRoundTies(rMatches, season.participants),
      };
    })
    .filter((c) => c.ties.length > 0);

  if (parsedRounds.length === 0) {
    return (
      <div className="p-6 text-xs" style={{ color: "var(--text-muted)" }}>
        Nenhum confronto eliminatório registrado nesta fase.
      </div>
    );
  }

  // Separate Final & 3rd Place if present (last round has 1 tie, or 2 ties where one is 3rd place)
  const lastRound = parsedRounds[parsedRounds.length - 1];
  // "Oitavas de Final" and "Quartas de Final" contain the word "final",
  // but only the round literally named Final belongs in the center column.
  const isFinalRound = lastRound.name.trim().toLowerCase() === "final";
  const preFinalRounds = isFinalRound ? parsedRounds.slice(0, -1) : parsedRounds;

  const finalTie = isFinalRound
    ? (lastRound.ties.find((t) => !t.title.toLowerCase().includes("3")) ?? lastRound.ties[0])
    : null;
  const thirdPlaceTie = isFinalRound
    ? lastRound.ties.find((t) => t !== finalTie && t.title.toLowerCase().includes("3"))
    : null;

  // Split each pre-final round symmetrically into Left (first half) and Right (second half)
  const leftColumns = preFinalRounds.map((col) => {
    const mid = Math.ceil(col.ties.length / 2);
    return { ...col, ties: col.ties.slice(0, mid) };
  });

  const rightColumns = [...preFinalRounds]
    .reverse()
    .map((col) => {
      const mid = Math.ceil(col.ties.length / 2);
      return { ...col, ties: col.ties.slice(mid) };
    })
    .filter((col) => col.ties.length > 0);

  return (
    <div
      className="p-4 sm:p-7 overflow-x-auto"
      style={{
        background: "radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--gold) 8%, transparent), transparent 34%)",
      }}
    >
      <div className="mb-5 flex items-center justify-center gap-4 text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
        <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: "var(--accent)" }} /> Classificado</span>
        <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: "var(--border)" }} /> Aguardando resultado</span>
      </div>
      <div className="flex items-stretch justify-center gap-5 min-w-max">
        {/* LEFT HALF: Outer rounds -> Center */}
        {leftColumns.map((col, idx) => (
          <div key={`L-${col.id}`} className="flex flex-col">
            <div className="mb-4 text-center">
              <div className="text-[10px] font-black uppercase tracking-[0.18em]" style={{ color: "var(--gold)" }}>{col.name}</div>
              <div className="mx-auto mt-2 h-px w-12" style={{ background: "linear-gradient(90deg, transparent, var(--gold), transparent)" }} />
            </div>
            <div className="flex-1 flex flex-col justify-around gap-3">
              {col.ties.map((tie) => (
                <div key={tie.key} className="flex items-center">
                  <TieCard tie={tie} />
                  {(idx < leftColumns.length - 1 || finalTie) && (
                    <div className="flex h-5 w-8 items-center shrink-0" aria-hidden="true">
                      <span className="h-px flex-1" style={{ background: "linear-gradient(90deg, var(--border), var(--gold))" }} />
                      <span
                        className="h-0 w-0"
                        style={{
                          borderTop: "4px solid transparent",
                          borderBottom: "4px solid transparent",
                          borderLeft: "6px solid var(--gold)",
                        }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* CENTER: Trophy + Final + 3rd Place */}
        {finalTie && (
          <div className="flex flex-col items-center justify-center px-4">
            <div
              className="text-[10px] font-black uppercase tracking-[0.2em] text-center py-2 px-5 rounded-full mb-3 border"
              style={{ background: "color-mix(in srgb, var(--gold) 20%, transparent)", color: "var(--gold)" }}
            >
              🏆 Final
            </div>
            <div className="flex-1 flex flex-col items-center justify-center gap-4">
              <div className="text-4xl leading-none drop-shadow-lg" aria-hidden="true">
                🏆
              </div>
              <TieCard tie={finalTie} highlightFinal />
              {thirdPlaceTie && (
                <div className="space-y-1.5 pt-2">
                  <div className="text-[10px] font-bold uppercase text-center" style={{ color: "var(--text-muted)" }}>
                    3º Lugar
                  </div>
                  <TieCard tie={thirdPlaceTie} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* RIGHT HALF: Center <- Outer rounds */}
        {rightColumns.map((col, idx) => (
          <div key={`R-${col.id}`} className="flex flex-col">
            <div className="mb-4 text-center">
              <div className="text-[10px] font-black uppercase tracking-[0.18em]" style={{ color: "var(--gold)" }}>{col.name}</div>
              <div className="mx-auto mt-2 h-px w-12" style={{ background: "linear-gradient(90deg, transparent, var(--gold), transparent)" }} />
            </div>
            <div className="flex-1 flex flex-col justify-around gap-3">
              {col.ties.map((tie) => (
                <div key={tie.key} className="flex items-center">
                  {(idx > 0 || finalTie) && (
                    <div className="flex h-5 w-8 items-center shrink-0" aria-hidden="true">
                      <span
                        className="h-0 w-0"
                        style={{
                          borderTop: "4px solid transparent",
                          borderBottom: "4px solid transparent",
                          borderRight: "6px solid var(--gold)",
                        }}
                      />
                      <span className="h-px flex-1" style={{ background: "linear-gradient(90deg, var(--gold), var(--border))" }} />
                    </div>
                  )}
                  <TieCard tie={tie} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
