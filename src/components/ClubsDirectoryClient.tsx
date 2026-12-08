"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ClubBadge } from "@/components/ClubBadge";
import type { UniverseClub } from "@/lib/universe-data";

export function ClubsDirectoryClient({
  clubs,
  federations,
}: {
  clubs: UniverseClub[];
  federations: string[];
}) {
  const [query, setQuery] = useState("");
  const [fedFilter, setFedFilter] = useState("ALL");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return clubs.filter((c) => {
      if (fedFilter !== "ALL" && (c.federationCode ?? "INTL") !== fedFilter) return false;
      if (q && !c.canonicalName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [clubs, query, fedFilter]);

  return (
    <div className="space-y-5">
      <div className="sports-card p-5 flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold">Cadastro Universal de Clubes</h1>
          <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
            {clubs.length} clubes canônicos com escudos centralizados e separados por federação.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            placeholder="Buscar clube..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
            className="border rounded-md px-3 py-2 text-xs w-48"
          />
          <select
            value={fedFilter}
            onChange={(e) => setFedFilter(e.target.value)}
            style={{ background: "var(--surface-muted)", borderColor: "var(--border)" }}
            className="border rounded-md px-3 py-2 text-xs font-bold"
          >
            <option value="ALL">Todas as federações</option>
            {federations.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
            <option value="INTL">Internacional / Revisão</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
        {filtered.slice(0, 120).map((club) => (
          <Link
            key={club.id}
            href={`/clubes/${club.id}`}
            className="sports-card p-4 flex items-center gap-3 hover:opacity-85 transition-opacity"
          >
            <ClubBadge url={club.badgeUrl} name={club.canonicalName} size={36} />
            <div className="min-w-0">
              <div className="font-bold text-xs sm:text-sm truncate">{club.canonicalName}</div>
              <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {club.federationCode ?? "INTL"} · {club.sourceKeys.length} comp.
              </div>
            </div>
          </Link>
        ))}
      </div>

      {filtered.length > 120 && (
        <p className="text-xs text-center" style={{ color: "var(--text-muted)" }}>
          Exibindo 120 de {filtered.length} clubes encontrados. Refine a busca ou filtre por federação.
        </p>
      )}
    </div>
  );
}
