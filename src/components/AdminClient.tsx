"use client";

import { useMemo, useState } from "react";
import { ClubBadge } from "@/components/ClubBadge";
import { CompetitionClient } from "@/components/CompetitionClient";
import {
  drawIntoGroups,
  generateKnockoutOpeningRound,
  generateRoundRobinSchedule,
} from "@/domain/competition/scheduler";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { UniverseClub, UniverseSeason } from "@/lib/universe-data";

export function AdminClient({
  clubs,
  federations,
  competitions,
  qualificationQuotas,
}: {
  clubs: UniverseClub[];
  federations: string[];
  competitions: Array<{ key: string; name: string; federationCode: string | null }>;
  qualificationQuotas: Array<{
    editionYear: number;
    federationCode: string;
    directSlots: number;
    playoffSlots: number;
    federationCupSlots: number;
    copaBronzeSlots: number;
  }>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authStatus, setAuthStatus] = useState<string | null>(null);

  // Season Builder state
  const [compKey, setCompKey] = useState(competitions[0]?.key ?? "paulisteirao");
  const [seasonLabel, setSeasonLabel] = useState("Série A - 2028");
  const [format, setFormat] = useState<"league" | "groups" | "knockout">("league");
  const [legs, setLegs] = useState<"single" | "double">("double");
  const [groupCount, setGroupCount] = useState(4);
  const [directZones, setDirectZones] = useState(4);
  const [playoffZones, setPlayoffZones] = useState(2);
  const [relegationZones, setRelegationZones] = useState(4);
  const [seed, setSeed] = useState(2028);

  // Club picker state
  const [clubSearch, setClubSearch] = useState("");
  const [fedFilter, setFedFilter] = useState("SP");
  const [selectedClubIds, setSelectedClubIds] = useState<string[]>(() =>
    clubs
      .filter((c) => c.federationCode === "SP")
      .slice(0, 8)
      .map((c) => c.id),
  );

  const [generatedSeason, setGeneratedSeason] = useState<UniverseSeason | null>(null);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const filteredClubs = useMemo(() => {
    const q = clubSearch.trim().toLowerCase();
    return clubs.filter((c) => {
      if (fedFilter !== "ALL" && (c.federationCode ?? "INTL") !== fedFilter) return false;
      if (q && !c.canonicalName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [clubs, clubSearch, fedFilter]);

  function toggleClub(id: string) {
    setSelectedClubIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setAuthStatus("Supabase não configurado neste ambiente.");
      return;
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setAuthStatus(`Erro ao entrar: ${error.message}`);
      return;
    }
    const role = data.user?.app_metadata?.role;
    setAuthStatus(
      role === "admin"
        ? `Conectado como administrador (${data.user?.email}).`
        : `Conectado como ${data.user?.email} (sem app_metadata.role = 'admin').`,
    );
  }

  function handleGenerateSeason() {
    setBuilderError(null);
    if (selectedClubIds.length < 2) {
      setBuilderError("Selecione pelo menos 2 clubes para gerar a temporada.");
      return;
    }
    const comp = competitions.find((c) => c.key === compKey);
    const chosen = selectedClubIds
      .map((id) => clubs.find((c) => c.id === id))
      .filter((c): c is UniverseClub => Boolean(c));

    try {
      if (format === "league") {
        const schedule = generateRoundRobinSchedule(
          chosen.map((c) => c.id),
          { legs, shuffle: true, seed },
        );
        const roundNums = [...new Set(schedule.map((m) => m.roundNumber))].sort((a, b) => a - b);
        const rounds = roundNums.map((n) => ({ id: `r-${n}`, name: `${n}ª Rodada`, number: n }));
        const matches = schedule.map((m, idx) => ({
          id: `sim-${seed}-${idx}`,
          roundId: `r-${m.roundNumber}`,
          roundName: m.roundName,
          group: null,
          homeTeamId: m.homeId,
          awayTeamId: m.awayId ?? m.homeId,
          homeClubId: m.homeId,
          awayClubId: m.awayId ?? m.homeId,
          homeScore: null,
          awayScore: null,
          homePenalties: null,
          awayPenalties: null,
          status: m.status,
          title: null,
        }));

        setGeneratedSeason({
          id: `custom-${compKey}-${seed}`,
          competitionKey: compKey,
          competitionName: comp?.name ?? compKey,
          scope: "domestic",
          federationCode: comp?.federationCode ?? null,
          label: seasonLabel,
          divisionName: seasonLabel,
          format: "league",
          twoLegged: legs === "double",
          zones: {
            first: directZones,
            first2: playoffZones,
            last: 0,
            last2: relegationZones,
          },
          participants: chosen.map((c) => ({
            teamExternalId: c.id,
            clubId: c.id,
            name: c.canonicalName,
            group: null,
            badgeUrl: c.badgeUrl,
          })),
          rounds,
          matches,
        });
      } else if (format === "groups") {
        const groups = drawIntoGroups(
          chosen.map((c) => ({ id: c.id, federationCode: c.federationCode })),
          { groupCount: Math.min(groupCount, chosen.length), forbidSameFederation: true, seed },
        );
        const allParticipants: UniverseSeason["participants"] = [];
        const allMatches: UniverseSeason["matches"] = [];
        const roundSet = new Map<number, string>();

        for (const g of groups) {
          const gCode = g.name.replace("Grupo ", "");
          for (const p of g.participants) {
            const c = chosen.find((x) => x.id === p.id)!;
            allParticipants.push({
              teamExternalId: c.id,
              clubId: c.id,
              name: c.canonicalName,
              group: gCode,
              badgeUrl: c.badgeUrl,
            });
          }
          if (g.participants.length >= 2) {
            const sched = generateRoundRobinSchedule(
              g.participants.map((p) => p.id),
              { legs, shuffle: true, seed },
            );
            sched.forEach((m, idx) => {
              roundSet.set(m.roundNumber, m.roundName);
              allMatches.push({
                id: `grp-${gCode}-${seed}-${idx}`,
                roundId: `r-${m.roundNumber}`,
                roundName: m.roundName,
                group: gCode,
                homeTeamId: m.homeId,
                awayTeamId: m.awayId ?? m.homeId,
                homeClubId: m.homeId,
                awayClubId: m.awayId ?? m.homeId,
                homeScore: null,
                awayScore: null,
                homePenalties: null,
                awayPenalties: null,
                status: m.status,
                title: null,
              });
            });
          }
        }

        const rounds = [...roundSet.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([n, name]) => ({ id: `r-${n}`, name, number: n }));

        setGeneratedSeason({
          id: `custom-grp-${compKey}-${seed}`,
          competitionKey: compKey,
          competitionName: comp?.name ?? compKey,
          scope: "domestic",
          federationCode: comp?.federationCode ?? null,
          label: seasonLabel,
          divisionName: seasonLabel,
          format: "groups",
          twoLegged: legs === "double",
          zones: { first: directZones, first2: playoffZones, last: 0, last2: 0 },
          participants: allParticipants,
          rounds,
          matches: allMatches,
        });
      } else {
        const ko = generateKnockoutOpeningRound(
          chosen.map((c) => c.id),
          { twoLegged: legs === "double", shuffle: true, seed },
        );
        const roundName = ko[0]?.roundName ?? "Fase 1";
        setGeneratedSeason({
          id: `custom-ko-${compKey}-${seed}`,
          competitionKey: compKey,
          competitionName: comp?.name ?? compKey,
          scope: "domestic",
          federationCode: comp?.federationCode ?? null,
          label: seasonLabel,
          divisionName: seasonLabel,
          format: "knockout",
          twoLegged: legs === "double",
          zones: { first: 0, first2: 0, last: 0, last2: 0 },
          participants: chosen.map((c) => ({
            teamExternalId: c.id,
            clubId: c.id,
            name: c.canonicalName,
            group: null,
            badgeUrl: c.badgeUrl,
          })),
          rounds: [{ id: "ko-1", name: roundName, number: 1 }],
          matches: ko.map((m, idx) => ({
            id: `ko-${seed}-${idx}`,
            roundId: "ko-1",
            roundName,
            group: null,
            homeTeamId: m.homeId ?? "",
            awayTeamId: m.awayId ?? m.homeId ?? "",
            homeClubId: m.homeId ?? "",
            awayClubId: m.awayId ?? m.homeId ?? "",
            homeScore: null,
            awayScore: null,
            homePenalties: null,
            awayPenalties: null,
            status: m.status,
            title: `${roundName} #${m.tieIndex}${m.leg === 2 ? " (Volta)" : ""}`,
          })),
        });
      }
    } catch (err) {
      setBuilderError(err instanceof Error ? err.message : String(err));
    }
  }

  function exportAllJson() {
    if (!generatedSeason) return;
    const blob = new Blob([JSON.stringify(generatedSeason, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${generatedSeason.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Auth Section */}
      <section className="sports-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold">Painel Administrativo & Criador de Temporadas</h1>
            <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
              Autenticação administrativa via Supabase e gerador completo de competições com seleção de clubes cadastrados.
            </p>
          </div>
          {authStatus && (
            <span className="text-xs font-bold px-3 py-1.5 rounded" style={{ background: "var(--surface-muted)", color: "var(--gold)" }}>
              {authStatus}
            </span>
          )}
        </div>

        <form onSubmit={handleLogin} className="flex flex-wrap gap-2 items-center pt-1">
          <input
            type="email"
            placeholder="E-mail admin"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
            className="border rounded px-3 py-2 text-xs w-56"
          />
          <input
            type="password"
            placeholder="Senha"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
            className="border rounded px-3 py-2 text-xs w-44"
          />
          <button
            type="submit"
            style={{ background: "var(--gold)", color: "#111" }}
            className="px-4 py-2 rounded text-xs font-extrabold cursor-pointer"
          >
            Entrar como Admin
          </button>
        </form>
      </section>

      <section className="sports-card p-5 space-y-4">
        <div>
          <h2 className="text-base font-extrabold">Vagas Estaduais → Competições Internacionais</h2>
          <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
            Cotas por federação para Estadores, Pré-Estadores, Copa de Prata e Copa de Bronze.
          </p>
        </div>
        <div className="sports-table-wrap">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b text-left uppercase" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>
                <th className="p-2">Edição</th>
                <th className="p-2">Federação</th>
                <th className="p-2 text-center">Diretas</th>
                <th className="p-2 text-center">Pré-Estadores</th>
                <th className="p-2 text-center">Copa de Prata</th>
                <th className="p-2 text-center">Copa de Bronze</th>
              </tr>
            </thead>
            <tbody>
              {qualificationQuotas.map((quota) => (
                <tr key={`${quota.editionYear}-${quota.federationCode}`} className="border-b" style={{ borderColor: "var(--border)" }}>
                  <td className="p-2 font-bold">{quota.editionYear}</td>
                  <td className="p-2 font-extrabold">{quota.federationCode}</td>
                  <td className="p-2 text-center" style={{ color: "var(--accent)" }}>{quota.directSlots}</td>
                  <td className="p-2 text-center" style={{ color: "var(--gold)" }}>{quota.playoffSlots}</td>
                  <td className="p-2 text-center text-cyan-300">{quota.federationCupSlots}</td>
                  <td className="p-2 text-center" style={{ color: "var(--zone-bronze)" }}>{quota.copaBronzeSlots}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Season Builder */}
      <section className="sports-card p-5 space-y-5">
        <h2 className="text-base font-extrabold">Criar Nova Temporada / Campeonato</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="font-bold">Competição</span>
            <select
              value={compKey}
              onChange={(e) => setCompKey(e.target.value)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-2 font-semibold"
            >
              {competitions.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-bold">Nome da Temporada / Divisão</span>
            <input
              type="text"
              value={seasonLabel}
              onChange={(e) => setSeasonLabel(e.target.value)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-2"
            />
          </label>

          <label className="space-y-1">
            <span className="font-bold">Formato</span>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as typeof format)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-2 font-semibold"
            >
              <option value="league">Pontos Corridos</option>
              <option value="groups">Fase de Grupos</option>
              <option value="knockout">Mata-Mata</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-bold">Turnos / Ida e Volta</span>
            <select
              value={legs}
              onChange={(e) => setLegs(e.target.value as typeof legs)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-2 font-semibold"
            >
              <option value="double">Turno e Returno (Ida e Volta)</option>
              <option value="single">Turno Único (Jogo Único)</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          {format === "groups" && (
            <label className="space-y-1">
              <span className="font-bold">Qtd. Grupos</span>
              <input
                type="number"
                min={2}
                max={16}
                value={groupCount}
                onChange={(e) => setGroupCount(Number(e.target.value) || 2)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="w-full border rounded px-2.5 py-1.5"
              />
            </label>
          )}
          <label className="space-y-1">
            <span className="font-bold">Vagas Diretas / Acesso</span>
            <input
              type="number"
              min={0}
              value={directZones}
              onChange={(e) => setDirectZones(Number(e.target.value) || 0)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-1.5"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Vagas Pré-Estadores</span>
            <input
              type="number"
              min={0}
              value={playoffZones}
              onChange={(e) => setPlayoffZones(Number(e.target.value) || 0)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-1.5"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Rebaixamento</span>
            <input
              type="number"
              min={0}
              value={relegationZones}
              onChange={(e) => setRelegationZones(Number(e.target.value) || 0)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-1.5"
            />
          </label>
          <label className="space-y-1">
            <span className="font-bold">Seed Sorteio</span>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 1)}
              style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
              className="w-full border rounded px-2.5 py-1.5"
            />
          </label>
        </div>

        {/* Universal Club Multi-Selector */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider" style={{ color: "var(--gold)" }}>
              Selecionar Clubes Cadastrados ({selectedClubIds.length} selecionados)
            </span>
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                placeholder="Filtrar por nome..."
                value={clubSearch}
                onChange={(e) => setClubSearch(e.target.value)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="border rounded px-2.5 py-1.5 text-xs w-44"
              />
              <select
                value={fedFilter}
                onChange={(e) => setFedFilter(e.target.value)}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="border rounded px-2.5 py-1.5 text-xs font-bold"
              >
                <option value="ALL">Todas federações</option>
                {federations.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setSelectedClubIds([])}
                style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
                className="border rounded px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Limpar seleção
              </button>
            </div>
          </div>

          <div
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 max-h-64 overflow-y-auto p-2 border rounded-lg"
            style={{ borderColor: "var(--border)", background: "var(--surface-muted)" }}
          >
            {filteredClubs.slice(0, 100).map((c) => {
              const checked = selectedClubIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleClub(c.id)}
                  style={{
                    background: checked ? "color-mix(in srgb, var(--accent) 18%, var(--surface))" : "var(--surface)",
                    borderColor: checked ? "var(--accent)" : "var(--border)",
                  }}
                  className="border rounded p-2 flex items-center gap-2 text-left text-xs cursor-pointer"
                >
                  <ClubBadge url={c.badgeUrl} name={c.canonicalName} size={20} />
                  <span className="truncate font-semibold">{c.canonicalName}</span>
                </button>
              );
            })}
          </div>
        </div>

        {builderError && <div className="text-xs font-bold text-red-400">{builderError}</div>}

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleGenerateSeason}
            style={{ background: "var(--accent)", color: "#fff" }}
            className="px-4 py-2.5 rounded-md text-xs font-extrabold cursor-pointer"
          >
            Gerar Tabela & Rodadas
          </button>
          {generatedSeason && (
            <button
              type="button"
              onClick={exportAllJson}
              style={{ borderColor: "var(--border)" }}
              className="border px-4 py-2.5 rounded-md text-xs font-bold cursor-pointer"
            >
              Exportar Temporada (JSON)
            </button>
          )}
        </div>
      </section>

      {generatedSeason && (
        <CompetitionClient
          competitionName={`${generatedSeason.competitionName} (Nova Temporada)`}
          federationCode={generatedSeason.federationCode}
          seasons={[generatedSeason]}
          initialSeasonId={generatedSeason.id}
        />
      )}
    </div>
  );
}
