import Link from "next/link";
import { notFound } from "next/navigation";
import { ClubBadge } from "@/components/ClubBadge";
import { SiteShell } from "@/components/SiteShell";
import { loadUniverseDataset } from "@/lib/universe-data";
import { readFile } from "node:fs/promises";
import path from "node:path";

interface ClubRatingRecord {
  clubId: string;
  year: number;
  historicalStrength: number | null;
  dynamicStrength: number | null;
  attackStrength: number | null;
  defenseStrength: number | null;
  competitiveLevel: number | null;
  uncertainty: number;
  confidence: "unknown" | "estimated" | "moderate" | "high";
  isEstimate: boolean;
  sources: string[];
  missingData: string[];
  methodologyVersion: string;
  evidence: {
    nationalMatches: number;
    stateMatches: number;
  };
}

async function loadClubRatings(clubId: string): Promise<ClubRatingRecord[]> {
  try {
    const raw = await readFile(
      path.join(process.cwd(), "data", "normalized", "historical-ratings", "ratings.json"),
      "utf8",
    );
    const ratings = JSON.parse(raw) as ClubRatingRecord[];
    return ratings
      .filter((rating) => rating.clubId === clubId)
      .sort((left, right) => left.year - right.year);
  } catch {
    return [];
  }
}

export const instant = false;

export default async function ClubProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const dataset = await loadUniverseDataset();
  const club = dataset.clubs.find((c) => c.id === id);
  if (!club) notFound();

  const participations = dataset.seasons.filter((s) => s.participants.some((p) => p.clubId === club.id));
  const ratings = await loadClubRatings(club.id);
  const rated = ratings.filter((rating) => rating.historicalStrength !== null);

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
          <div>
            <h2 className="text-base font-extrabold">Força Histórica por Temporada</h2>
            <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
              {rated.length} de {ratings.length} registros possuem evidência. Lacunas permanecem não avaliadas.
            </p>
          </div>
          {ratings.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="text-left" style={{ color: "var(--text-muted)" }}>
                    <th className="p-2">Ano</th>
                    <th className="p-2">Força</th>
                    <th className="p-2">Ataque</th>
                    <th className="p-2">Defesa</th>
                    <th className="p-2">Confiança</th>
                    <th className="p-2">Incerteza</th>
                    <th className="p-2">Evidência</th>
                  </tr>
                </thead>
                <tbody>
                  {ratings.map((rating) => (
                    <tr key={rating.year} className="border-t" style={{ borderColor: "var(--border)" }}>
                      <td className="p-2 font-bold">{rating.year}</td>
                      <td className="p-2">{rating.historicalStrength ?? "Sem dados"}</td>
                      <td className="p-2">{rating.attackStrength ?? "Sem dados"}</td>
                      <td className="p-2">{rating.defenseStrength ?? "Sem dados"}</td>
                      <td className="p-2">{rating.confidence}</td>
                      <td className="p-2">{rating.uncertainty}%</td>
                      <td className="p-2">
                        {rating.evidence.nationalMatches + rating.evidence.stateMatches} partidas
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs" style={{ color: "var(--text-muted)" }}>
              Nenhum registro de rating histórico disponível para este clube.
            </div>
          )}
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
