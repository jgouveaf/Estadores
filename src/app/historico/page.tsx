import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { loadMigrationReport, loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function HistoryPage() {
  const [dataset, report] = await Promise.all([loadUniverseDataset(), loadMigrationReport()]);

  return (
    <SiteShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold">Arquivo Histórico & Validação da Migração</h1>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
            Auditoria matemática das {dataset.seasons.length} fases/temporadas migradas do Copa Fácil.
          </p>
        </div>

        {report && (
          <section className="sports-card p-5 space-y-4">
            <h2 className="text-base font-extrabold">Relatório de Integridade</h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              {[
                { label: "Clubes canônicos", value: report.totals.clubs },
                { label: "Fases / Edições", value: report.totals.seasonsOrPhases },
                { label: "Partidas", value: report.totals.matches.toLocaleString("pt-BR") },
                { label: "Ligas validadas", value: `${report.totals.validatedLeaguePhases}/${report.totals.validatedLeaguePhases + report.totals.mismatchedLeaguePhases}` },
                { label: "Divergências", value: report.totals.mismatchedLeaguePhases },
              ].map((item) => (
                <div
                  key={item.label}
                  style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                  className="border rounded-lg p-3"
                >
                  <div className="text-lg font-extrabold" style={{ color: "var(--gold)" }}>
                    {item.value}
                  </div>
                  <div style={{ color: "var(--text-muted)" }}>{item.label}</div>
                </div>
              ))}
            </div>

            {report.issues.length > 0 && (
              <div className="space-y-2 pt-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: "var(--gold)" }}>
                  Alertas de Homônimos para Revisão ({report.issues.length})
                </h3>
                <div className="max-h-60 overflow-y-auto border rounded-md p-3 text-xs space-y-1" style={{ borderColor: "var(--border)" }}>
                  {report.issues.map((issue, idx) => (
                    <div key={idx} style={{ color: "var(--text-muted)" }}>
                      <strong>[{issue.competitionKey}]</strong> {issue.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        <section className="sports-card p-5 space-y-3">
          <h2 className="text-base font-extrabold">Edições Arquivadas</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {dataset.seasons.slice(0, 45).map((s) => (
              <Link
                key={s.id}
                href={`/competicoes/${s.competitionKey}?season=${encodeURIComponent(s.id)}`}
                style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
                className="border rounded-md p-3 flex items-center justify-between hover:opacity-85"
              >
                <div className="min-w-0">
                  <div className="font-bold truncate">{s.competitionName}</div>
                  <div className="truncate" style={{ color: "var(--text-muted)" }}>
                    {s.label}
                  </div>
                </div>
                <span className="font-bold shrink-0 ml-2" style={{ color: "var(--accent)" }}>
                  {s.matches.length}j
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </SiteShell>
  );
}
