import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { getFederationsSummary, loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function FederationsPage() {
  const dataset = await loadUniverseDataset();
  const federations = getFederationsSummary(dataset);

  return (
    <SiteShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold">Federações Estaduais (26 Nações)</h1>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
            Cada unidade federativa possui liga nacional própria, clubes canônicos e histórico independente.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {federations.map((fed) => (
            <div key={fed.code} className="sports-card p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center gap-3">
                <span
                  style={{ background: "var(--surface-muted)", color: "var(--gold)", borderColor: "var(--border)" }}
                  className="w-11 h-11 rounded-lg border grid place-items-center text-sm font-extrabold"
                >
                  {fed.code}
                </span>
                <div>
                  <h2 className="font-extrabold text-base">{fed.competitionName}</h2>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    Federação {fed.code}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs pt-3 border-t" style={{ borderColor: "var(--border)" }}>
                <span style={{ color: "var(--text-muted)" }}>
                  {fed.clubsCount} clubes · {fed.matchesCount} jogos
                </span>
                <Link href={`/competicoes/${fed.competitionKey}`} className="font-bold" style={{ color: "var(--accent)" }}>
                  Ver liga →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </div>
    </SiteShell>
  );
}
