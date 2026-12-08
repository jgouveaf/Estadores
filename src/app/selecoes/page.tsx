import Link from "next/link";
import { ClubBadge } from "@/components/ClubBadge";
import { SiteShell } from "@/components/SiteShell";
import { loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function StateTeamsPage() {
  const dataset = await loadUniverseDataset();
  const brazilCupSeasons = dataset.seasons.filter((s) => s.competitionKey === "brazil-cup");

  const uniqueTeams = new Map<string, { name: string; badgeUrl: string | null; editions: number }>();
  for (const s of brazilCupSeasons) {
    for (const p of s.participants) {
      const existing = uniqueTeams.get(p.name);
      if (existing) {
        existing.editions += 1;
      } else {
        uniqueTeams.set(p.name, { name: p.name, badgeUrl: p.badgeUrl, editions: 1 });
      }
    }
  }

  const teams = [...uniqueTeams.values()].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <SiteShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold">Seleções Estaduais (Brazil Cup)</h1>
            <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
              Seleções participantes das edições da Brazil Cup.
            </p>
          </div>
          <Link
            href="/competicoes/brazil-cup"
            style={{ background: "var(--accent)", color: "#fff" }}
            className="px-4 py-2 rounded-md text-xs font-bold"
          >
            Abrir Brazil Cup →
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {teams.map((t) => (
            <div key={t.name} className="sports-card p-4 flex items-center gap-3">
              <ClubBadge url={t.badgeUrl} name={t.name} size={32} />
              <div className="min-w-0">
                <div className="font-bold text-xs truncate">{t.name}</div>
                <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {t.editions} fases
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </SiteShell>
  );
}
