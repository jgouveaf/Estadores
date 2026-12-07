import Link from "next/link";
import { officialSources } from "@/data/sources";
import { getDashboardStats } from "@/lib/queries/dashboard";

const nav = ["Competições", "Classificações", "Calendário", "Clubes", "Federações", "Bola de Ouro", "Arquivo"];

export const instant = false;

export default async function Home() {
  const stats = await getDashboardStats();
  const cards = [["Clubes", stats.clubs], ["Competições", stats.competitions], ["Temporadas", stats.seasons], ["Partidas", stats.matches]];
  return (
    <main>
      <header className="topbar">
        <Link className="brand" href="/"><span className="brand-mark">UE</span><span>Universo<br /><b>Estadores</b></span></Link>
        <nav>{nav.map((item) => <a key={item} href={`#${item.toLowerCase().replaceAll(" ", "-")}`}>{item}</a>)}</nav>
        <button className="admin-button">Painel administrativo</button>
      </header>
      <section className="hero">
        <div className="eyebrow">O futebol de 26 nações estaduais</div>
        <h1>Uma história inteira.<br /><em>Agora em um só lugar.</em></h1>
        <p>Competições, clubes, seleções e premiações do Universo Estadores, preservados com fonte e histórico verificáveis.</p>
        <div className="hero-actions"><a className="primary" href="#competicoes">Explorar competições</a><a className="secondary" href="#arquivo">Consultar arquivo</a></div>
        <div className="status"><span className={stats.connected ? "online" : "pending"} />{stats.connected ? "Banco conectado" : "Aguardando credenciais do Supabase — nenhum dado fictício exibido"}</div>
      </section>
      <section className="numbers" aria-label="Resumo do acervo">
        {cards.map(([label, value]) => <article key={label}><strong>{value}</strong><span>{label}</span></article>)}
      </section>
      <section className="section" id="competicoes">
        <div><div className="eyebrow">Migração oficial</div><h2>Fontes cadastradas</h2></div>
        <p className="section-copy">O catálogo registra as fontes reais fornecidas. A extração é incremental e não promove dados ambíguos sem revisão.</p>
        <div className="competition-grid">
          {officialSources.filter((source) => source.kind !== "league").map((source) => (
            <a className="competition-card" href={source.url} key={source.key} target="_blank" rel="noreferrer">
              <span>{source.kind === "award" ? "Premiação" : "Internacional"}</span><h3>{source.name}</h3><small>Fonte oficial ↗</small>
            </a>
          ))}
        </div>
      </section>
      <section className="section muted" id="arquivo">
        <div><div className="eyebrow">26 federações</div><h2>Ligas nacionais</h2></div>
        <div className="league-list">
          {officialSources.filter((source) => source.kind === "league").map((source) => (
            <a href={source.url} key={source.key} target="_blank" rel="noreferrer"><b>{source.federationCode}</b><span>{source.name}</span></a>
          ))}
        </div>
      </section>
      <footer><span>Universo Estadores</span><span>Dados históricos preservados, auditáveis e independentes.</span></footer>
    </main>
  );
}

