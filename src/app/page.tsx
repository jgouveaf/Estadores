import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { officialSources } from "@/data/sources";
import { getDashboardStats } from "@/lib/queries/dashboard";
import { getFederationsSummary, loadMigrationReport, loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function Home() {
  const [stats, dataset, report] = await Promise.all([
    getDashboardStats(),
    loadUniverseDataset(),
    loadMigrationReport(),
  ]);

  const federations = getFederationsSummary(dataset);
  const internationalSources = officialSources.filter((s) => s.kind === "international");

  const totalClubs = stats.clubs > 0 ? stats.clubs : dataset.clubs.length;
  const totalSeasons = stats.seasons > 0 ? stats.seasons : dataset.seasons.length;
  const totalMatches =
    stats.matches > 0
      ? stats.matches
      : dataset.seasons.reduce((acc, s) => acc + s.matches.length, 0);

  return (
    <SiteShell>
      <section className="sports-card p-6 sm:p-8 mb-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider">
              <span style={{ color: "var(--gold)" }}>26 Federações Estaduais</span>
              <span style={{ color: "var(--text-muted)" }}>·</span>
              <span style={{ color: "var(--accent)" }}>
                {report
                  ? `${report.totals.validatedLeaguePhases}/${report.totals.validatedLeaguePhases + report.totals.mismatchedLeaguePhases} ligas validadas`
                  : "Acervo oficial"}
              </span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
              Universo Estadores
            </h1>
            <p className="text-sm sm:text-base leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Plataforma esportiva independente para consultar classificações históricas,
              administrar ligas e copas, simular partidas com motor Elo + Poisson e gerar novas
              temporadas com acessos, rebaixamentos e vagas internacionais.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/competicoes/paulisteirao"
                style={{ background: "var(--accent)", color: "#fff" }}
                className="px-4 py-2.5 rounded-md text-xs sm:text-sm font-bold"
              >
                Abrir Paulisteirão
              </Link>
              <Link
                href="/competicoes/estadores"
                style={{ borderColor: "var(--border)", background: "var(--surface-muted)" }}
                className="px-4 py-2.5 rounded-md border text-xs sm:text-sm font-bold"
              >
                Ver Estadores
              </Link>
              <Link
                href="/admin"
                style={{ borderColor: "var(--gold)", color: "var(--gold)" }}
                className="px-4 py-2.5 rounded-md border text-xs sm:text-sm font-bold"
              >
                Criar Temporada / Simular
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3 shrink-0">
            {[
              { label: "Clubes", value: totalClubs },
              { label: "Federações", value: federations.length },
              { label: "Fases / Edições", value: totalSeasons },
              { label: "Partidas", value: totalMatches.toLocaleString("pt-BR") },
            ].map((item) => (
              <div
                key={item.label}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="border rounded-lg px-4 py-3"
              >
                <div className="text-xl sm:text-2xl font-extrabold" style={{ color: "var(--gold)" }}>
                  {item.value}
                </div>
                <div className="text-[11px] uppercase tracking-wider font-semibold" style={{ color: "var(--text-muted)" }}>
                  {item.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mb-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-extrabold tracking-tight">Competições Internacionais</h2>
          <Link href="/competicoes?scope=international" className="text-xs font-bold" style={{ color: "var(--accent)" }}>
            Ver todas →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {internationalSources.map((comp) => {
            const compSeasons = dataset.seasons.filter((s) => s.competitionKey === comp.key);
            const compMatches = compSeasons.reduce((acc, s) => acc + s.matches.length, 0);
            return (
              <Link
                key={comp.key}
                href={`/competicoes/${comp.key}`}
                className="sports-card p-5 hover:opacity-90 transition-opacity flex flex-col justify-between gap-4"
              >
                <div>
                  <span
                    className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded"
                    style={{
                      background: "color-mix(in srgb, var(--gold) 15%, transparent)",
                      color: "var(--gold)",
                    }}
                  >
                    {comp.key === "brazil-cup" ? "Seleções Estaduais" : "Internacional de Clubes"}
                  </span>
                  <h3 className="text-xl font-extrabold mt-2">{comp.name}</h3>
                </div>
                <div className="flex items-center justify-between text-xs" style={{ color: "var(--text-muted)" }}>
                  <span>{compSeasons.length} fases/edições</span>
                  <span>{compMatches.toLocaleString("pt-BR")} jogos</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-extrabold tracking-tight">26 Ligas Nacionais</h2>
          <Link href="/federacoes" className="text-xs font-bold" style={{ color: "var(--accent)" }}>
            Ver federações →
          </Link>
        </div>
        <div className="sports-card overflow-hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px" style={{ background: "var(--border)" }}>
            {federations.map((fed) => (
              <Link
                key={fed.competitionKey}
                href={`/competicoes/${fed.competitionKey}`}
                style={{ background: "var(--surface)" }}
                className="p-4 flex items-center justify-between hover:opacity-85 transition-opacity"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    style={{ background: "var(--surface-muted)", color: "var(--gold)", borderColor: "var(--border)" }}
                    className="w-9 h-9 rounded-md border grid place-items-center text-xs font-extrabold shrink-0"
                  >
                    {fed.code}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-sm truncate">{fed.competitionName}</div>
                    <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {fed.clubsCount} clubes · {fed.seasonsCount} edições
                    </div>
                  </div>
                </div>
                <span className="text-xs font-bold shrink-0" style={{ color: "var(--accent)" }}>
                  {fed.matchesCount} jogos
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
