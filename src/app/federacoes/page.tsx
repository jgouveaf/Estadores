import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";
import { getFederationsSummary, loadUniverseDataset } from "@/lib/universe-data";
import { readFile } from "node:fs/promises";
import path from "node:path";

async function loadCoefficientMap(): Promise<Map<string, { coefficient: number; throughYear: number }>> {
  try {
    const raw = await readFile(
      path.join(process.cwd(), "data", "normalized", "coefficients", "federation-coefficients.json"),
      "utf8",
    );
    const records = JSON.parse(raw) as Array<{
      federationCode: string;
      throughYear: number;
      coefficient: number;
    }>;
    const latest = new Map<string, { coefficient: number; throughYear: number }>();
    for (const record of records) {
      const current = latest.get(record.federationCode);
      if (!current || record.throughYear > current.throughYear) {
        latest.set(record.federationCode, {
          coefficient: record.coefficient,
          throughYear: record.throughYear,
        });
      }
    }
    return latest;
  } catch {
    return new Map();
  }
}

export const instant = false;

export default async function FederationsPage() {
  const dataset = await loadUniverseDataset();
  const federations = getFederationsSummary(dataset);
  const coefficients = await loadCoefficientMap();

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
                  {coefficients.has(fed.code) && (
                    <> · Coeficiente {coefficients.get(fed.code)!.coefficient.toFixed(4)} ({coefficients.get(fed.code)!.throughYear})</>
                  )}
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
