import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { competitionRoadmap, officialSources } from "@/data/sources";
import { loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function CompetitionsIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>;
}) {
  const { scope } = await searchParams;
  const dataset = await loadUniverseDataset();

  const sources = officialSources.filter((s) => {
    if (s.kind === "award") return false;
    if (scope === "domestic") return s.kind === "league";
    if (scope === "international") return s.kind === "international";
    return true;
  });

  const title =
    scope === "domestic"
      ? "Competições Nacionais (26 Ligas Estaduais)"
      : scope === "international"
        ? "Competições Internacionais"
        : "Todas as Competições";

  return (
    <SiteShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold">{title}</h1>
          <div className="flex gap-2 text-xs font-bold">
            <Link
              href="/competicoes"
              className="px-3 py-1.5 rounded-md"
              style={{
                background: !scope ? "var(--accent)" : "var(--surface)",
                color: !scope ? "#fff" : "var(--text-muted)",
              }}
            >
              Todas
            </Link>
            <Link
              href="/competicoes?scope=domestic"
              className="px-3 py-1.5 rounded-md"
              style={{
                background: scope === "domestic" ? "var(--accent)" : "var(--surface)",
                color: scope === "domestic" ? "#fff" : "var(--text-muted)",
              }}
            >
              Nacionais
            </Link>
            <Link
              href="/competicoes?scope=international"
              className="px-3 py-1.5 rounded-md"
              style={{
                background: scope === "international" ? "var(--accent)" : "var(--surface)",
                color: scope === "international" ? "#fff" : "var(--text-muted)",
              }}
            >
              Internacionais
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {sources.map((src) => {
            const compSeasons = dataset.seasons.filter((s) => s.competitionKey === src.key);
            const matches = compSeasons.reduce((acc, s) => acc + s.matches.length, 0);
            return (
              <Link
                key={src.key}
                href={`/competicoes/${src.key}`}
                className="sports-card p-5 hover:opacity-90 transition-opacity space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase" style={{ color: "var(--gold)" }}>
                    {src.federationCode ?? "Internacional"}
                  </span>
                  <span className="text-xs font-bold" style={{ color: "var(--accent)" }}>
                    {compSeasons.length} edições
                  </span>
                </div>
                <h2 className="text-lg font-extrabold">{src.name}</h2>
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                  {matches.toLocaleString("pt-BR")} partidas registradas
                </div>
              </Link>
            );
          })}
        </div>

        <section className="sports-card p-5 space-y-3">
          <div>
            <h2 className="text-base font-extrabold">Hierarquia & Competições Propostas</h2>
            <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
              Ordem de prioridade definida para expansão do Universo Estadores (novas competições marcadas como proposta até oficialização).
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {competitionRoadmap.map((item) => (
              <div
                key={item.key}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="border rounded-md p-3 space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold" style={{ color: "var(--gold)" }}>
                    {item.priority}ª Prioridade
                  </span>
                  <span
                    className="px-2 py-0.5 rounded text-[10px] font-bold uppercase"
                    style={{
                      background:
                        item.status === "existing"
                          ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                          : "color-mix(in srgb, var(--gold) 18%, transparent)",
                      color: item.status === "existing" ? "var(--accent)" : "var(--gold)",
                    }}
                  >
                    {item.status === "existing" ? "Existente" : "Proposta"}
                  </span>
                </div>
                <div className="font-bold text-sm">{item.name}</div>
                <div style={{ color: "var(--text-muted)" }}>{item.equivalent}</div>
                {item.notes && <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>{item.notes}</div>}
              </div>
            ))}
          </div>
        </section>
      </div>
    </SiteShell>
  );
}
