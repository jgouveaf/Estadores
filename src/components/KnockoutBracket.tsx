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

  return [...tiesMap.values()].sort((a, b) => {
    const aOrder = Number(a.title.match(/#\s*(\d+)/)?.[1]);
    const bOrder = Number(b.title.match(/#\s*(\d+)/)?.[1]);
    if (Number.isFinite(aOrder) && Number.isFinite(bOrder)) return aOrder - bOrder;
    if (Number.isFinite(aOrder)) return -1;
    if (Number.isFinite(bOrder)) return 1;
    return 0;
  });
}

function TieCard({ tie, highlightFinal = false }: { tie: BracketTie; highlightFinal?: boolean }) {
  return (
    <div
      style={{
        background: "var(--surface-muted)",
        borderColor: highlightFinal ? "var(--gold)" : "var(--border)",
      }}
      className="w-full lg:w-44 border rounded-md overflow-hidden text-[11px] shadow-sm"
    >
      {tie.isBye ? (
        <>
          <div className="px-2.5 py-1.5 flex items-center justify-between gap-1.5 border-b" style={{ borderColor: "var(--border)" }}>
            <span className="flex items-center gap-1.5 min-w-0 font-bold truncate">
              <ClubBadge url={tie.homeBadge} name={tie.homeName} size={16} />
              <span className="truncate">{tie.homeName}</span>
            </span>
            <span className="text-[9px] font-bold uppercase shrink-0" style={{ color: "var(--text-muted)" }}>
              BYE
            </span>
          </div>
          <div className="px-2.5 py-1.5 text-center text-[9px] font-semibold" style={{ color: "var(--text-muted)" }}>
            Avança sem partida
          </div>
        </>
      ) : (
        <>
          <div
            className="px-2.5 py-1.5 flex items-center justify-between gap-1.5 border-b"
            style={{
              borderColor: "var(--border)",
              background:
                tie.winnerSide === "home"
                  ? "color-mix(in srgb, var(--accent) 16%, transparent)"
                  : "transparent",
            }}
          >
            <span className="flex items-center gap-1.5 min-w-0 font-semibold">
              <ClubBadge url={tie.homeBadge} name={tie.homeName} size={16} />
              <span className="truncate">{tie.homeName}</span>
            </span>
            <span className="font-extrabold shrink-0">{tie.homeAgg !== null ? tie.homeAgg : "-"}</span>
          </div>
          <div
            className="px-2.5 py-1.5 flex items-center justify-between gap-1.5"
            style={{
              background:
                tie.winnerSide === "away"
                  ? "color-mix(in srgb, var(--accent) 16%, transparent)"
                  : "transparent",
            }}
          >
            <span className="flex items-center gap-1.5 min-w-0 font-semibold">
              <ClubBadge url={tie.awayBadge} name={tie.awayName} size={16} />
              <span className="truncate">{tie.awayName}</span>
            </span>
            <span className="font-extrabold shrink-0">{tie.awayAgg !== null ? tie.awayAgg : "-"}</span>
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
  const rounds = (season.rounds.length > 0 ? season.rounds : [{ id: "__all__", name: "Mata-Mata", number: 1 }])
    .slice()
    .sort((a, b) => a.number - b.number);

  const parsedRounds = rounds
    .map((r) => {
      const rMatches = matches.filter((m) => (r.id === "__all__" ? true : m.roundId === r.id));
      return {
        id: r.id,
        name: r.name,
        ties: buildRoundTies(rMatches, season.participants),
      };
    })
    .filter((column) =>
      column.ties.length > 0
      || (season.id.startsWith("recopa-auto-")
        && /final/i.test(column.name)
        && !/semi/i.test(column.name)),
    );

  if (parsedRounds.length === 0) {
    return (
      <div className="p-6 text-xs" style={{ color: "var(--text-muted)" }}>
        Nenhum confronto eliminatório registrado nesta fase.
      </div>
    );
  }

  // Separate Final & 3rd Place if present (last round has 1 tie, or 2 ties where one is 3rd place)
  const lastRound = parsedRounds[parsedRounds.length - 1];
  const isFinalRound =
    lastRound.name.toLowerCase().includes("final") && !lastRound.name.toLowerCase().includes("semi");
  const preFinalRounds = isFinalRound ? parsedRounds.slice(0, -1) : parsedRounds;

  const isPendingRecopaFinal =
    isFinalRound && season.id.startsWith("recopa-auto-") && lastRound.ties.length === 0;
  const pendingRecopaTie: BracketTie | null = isPendingRecopaFinal
    ? {
        key: "recopa-final-pending",
        title: "Aguardando semifinal",
        homeId: "",
        awayId: "",
        homeName: season.participants[0]?.name ?? "Campeão da Estadores",
        awayName: "Vencedor da semifinal",
        homeBadge: season.participants[0]?.badgeUrl ?? null,
        awayBadge: null,
        legs: [],
        homeAgg: null,
        awayAgg: null,
        penText: null,
        winnerSide: null,
        isBye: false,
      }
    : null;
  const finalTie = isFinalRound
    ? (lastRound.ties.find((t) => !t.title.toLowerCase().includes("3"))
      ?? lastRound.ties[0]
      ?? pendingRecopaTie)
    : null;
  const thirdPlaceTie = isFinalRound
    ? lastRound.ties.find((t) => t !== finalTie && t.title.toLowerCase().includes("3"))
    : null;
  const mobileRounds = parsedRounds.map((round, index) => {
    if (index !== parsedRounds.length - 1 || !pendingRecopaTie) return round;
    return { ...round, ties: [...round.ties, pendingRecopaTie] };
  });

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
    <div className="p-4 sm:p-6">
      <div className="lg:hidden space-y-4">
        {mobileRounds.map((round) => (
          <section key={round.id}>
            <h3
              className="text-[10px] font-extrabold uppercase tracking-wider py-1 px-2 rounded mb-2"
              style={{ background: "var(--surface-muted)", color: "var(--gold)" }}
            >
              {round.name}
            </h3>
            <div className="space-y-2">
              {round.ties.map((tie) => (
                <div key={tie.key} className="space-y-1">
                  {tie.title && (
                    <div className="text-[9px] truncate" style={{ color: "var(--text-muted)" }}>
                      {tie.title}
                    </div>
                  )}
                  <TieCard tie={tie} highlightFinal={tie === finalTie} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="hidden lg:block overflow-x-auto">
      <div className="flex items-stretch justify-center gap-3 min-w-max">
        {/* LEFT HALF: Outer rounds -> Center */}
        {leftColumns.map((col, idx) => (
          <div key={`L-${col.id}`} className="flex flex-col">
            <div
              className="text-[10px] font-extrabold uppercase tracking-wider text-center py-1 px-2 rounded mb-3"
              style={{ background: "var(--surface-muted)", color: "var(--gold)" }}
            >
              {col.name}
            </div>
            <div className="flex-1 flex flex-col justify-around gap-3">
              {col.ties.map((tie) => (
                <div key={tie.key} className="flex items-center">
                  <TieCard tie={tie} />
                  {(idx < leftColumns.length - 1 || finalTie) && (
                    <div className="flex items-center shrink-0" aria-hidden="true">
                      <span className="w-4 h-0.5 inline-block" style={{ background: "var(--border)" }} />
                      <span className="text-[10px] leading-none" style={{ color: "var(--gold)" }}>
                        ▸
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* CENTER: Trophy + Final + 3rd Place */}
        {finalTie && (
          <div className="flex flex-col items-center justify-center px-2">
            <div
              className="text-[10px] font-extrabold uppercase tracking-wider text-center py-1 px-3 rounded mb-3"
              style={{ background: "color-mix(in srgb, var(--gold) 20%, transparent)", color: "var(--gold)" }}
            >
              🏆 Final
            </div>
            <div className="flex-1 flex flex-col items-center justify-center gap-4">
              <div className="text-3xl leading-none" aria-hidden="true">
                🏆
              </div>
              {isPendingRecopaFinal && (
                <div className="text-[10px] font-semibold" style={{ color: "var(--text-muted)" }}>
                  Aguardando a conclusão da semifinal
                </div>
              )}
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
            <div
              className="text-[10px] font-extrabold uppercase tracking-wider text-center py-1 px-2 rounded mb-3"
              style={{ background: "var(--surface-muted)", color: "var(--gold)" }}
            >
              {col.name}
            </div>
            <div className="flex-1 flex flex-col justify-around gap-3">
              {col.ties.map((tie) => (
                <div key={tie.key} className="flex items-center">
                  {(idx > 0 || finalTie) && (
                    <div className="flex items-center shrink-0" aria-hidden="true">
                      <span className="text-[10px] leading-none" style={{ color: "var(--gold)" }}>
                        ◂
                      </span>
                      <span className="w-4 h-0.5 inline-block" style={{ background: "var(--border)" }} />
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
    </div>
  );
}
