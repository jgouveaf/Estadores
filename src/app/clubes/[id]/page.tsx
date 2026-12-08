import Link from "next/link";
import { notFound } from "next/navigation";
import { ClubBadge } from "@/components/ClubBadge";
import { SiteShell } from "@/components/SiteShell";
import { loadUniverseDataset } from "@/lib/universe-data";

export const instant = false;

export default async function ClubProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const dataset = await loadUniverseDataset();
  const club = dataset.clubs.find((c) => c.id === id);
  if (!club) notFound();

  const participations = dataset.seasons.filter((s) => s.participants.some((p) => p.clubId === club.id));

  return (
    <SiteShell>
      <div className="space-y-6">
        <section className="sports-card p-6 flex flex-col sm:flex-row sm:items-center gap-5">
          <ClubBadge url={club.badgeUrl} name={club.canonicalName} size={80} />
          <div className="space-y-1">
            <div className="text-xs font-extrabold uppercase tracking-wider" style={{ color: "var(--gold)" }}>
              {club.federationCode ? `Federação ${club.federationCode}` : "Registro Internacional"}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold">{club.canonicalName}</h1>
            <div className="text-xs" style={{ color: "var(--text-muted)" }}>
              ID canônico: <code>{club.id}</code> · {participations.length} participações registradas
            </div>
          </div>
        </section>

        <section className="sports-card p-5 space-y-3">
          <h2 className="text-base font-extrabold">Histórico de Participações</h2>
          <div className="divide-y" style={{ borderColor: "var(--border)" }}>
            {participations.map((s) => (
              <Link
                key={s.id}
                href={`/competicoes/${s.competitionKey}?season=${encodeURIComponent(s.id)}`}
                className="py-3 flex items-center justify-between text-xs hover:opacity-80"
              >
                <div>
                  <div className="font-bold text-sm">{s.competitionName}</div>
                  <div style={{ color: "var(--text-muted)" }}>{s.label}</div>
                </div>
                <span className="font-bold" style={{ color: "var(--accent)" }}>
                  Ver tabela →
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </SiteShell>
  );
}
