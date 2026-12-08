"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

const NAV_ITEMS = [
  { href: "/", label: "Início" },
  { href: "/federacoes", label: "Federações" },
  { href: "/competicoes?scope=domestic", label: "Nacionais" },
  { href: "/competicoes?scope=international", label: "Internacionais" },
  { href: "/clubes", label: "Clubes" },
  { href: "/selecoes", label: "Seleções" },
  { href: "/historico", label: "Histórico" },
  { href: "/admin", label: "Administração" },
];

export function SiteShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("ue-theme");
      if (saved === "light" || saved === "dark") return saved;
    }
    return "dark";
  });
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("ue-theme", next);
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        className="sticky top-0 z-30 border-b backdrop-blur"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <span
              style={{ borderColor: "var(--gold)", color: "var(--gold)" }}
              className="w-9 h-9 rounded-md border-2 grid place-items-center font-black text-xs tracking-wider"
            >
              UE
            </span>
            <div className="leading-tight">
              <div className="text-xs uppercase tracking-widest font-bold" style={{ color: "var(--gold)" }}>
                Universo
              </div>
              <div className="text-sm font-extrabold tracking-tight">Estadores</div>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const baseHref = item.href.split("?")[0];
              const active = baseHref === "/" ? pathname === "/" : pathname.startsWith(baseHref);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold transition-colors"
                  style={{
                    color: active ? "var(--accent)" : "var(--text-muted)",
                    background: active ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "transparent",
                  }}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Alternar tema claro/escuro"
              style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
              className="px-2.5 py-1.5 rounded-md border text-xs font-semibold hover:opacity-80 cursor-pointer"
            >
              {theme === "dark" ? "☀️ Claro" : "🌙 Escuro"}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Abrir menu"
              style={{ borderColor: "var(--border)" }}
              className="lg:hidden px-2.5 py-1.5 rounded-md border text-xs font-semibold cursor-pointer"
            >
              Menu
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            style={{ background: "var(--surface)", borderColor: "var(--border)" }}
            className="lg:hidden border-t px-4 py-3 grid grid-cols-2 gap-2"
          >
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="px-3 py-2 rounded-md text-xs font-semibold"
                style={{ background: "var(--surface-muted)", color: "var(--text)" }}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">{children}</main>

      <footer
        style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
        className="border-t py-6 px-4 sm:px-6 text-xs"
      >
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row justify-between gap-2">
          <span>Universo Estadores — Plataforma esportiva independente</span>
          <span>Dados migrados e validados sem alteração silenciosa de resultados históricos</span>
        </div>
      </footer>
    </div>
  );
}
