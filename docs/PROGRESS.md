# Registro de Progresso — Universo Estadores

## Concluído nesta etapa

1. **Auditoria & Isolamento**
   - Projeto movido para diretório independente: `D:\João Gouvea\Documents\ChatGPT\universo-estadores`.
   - Deploy inicial publicado na Vercel (`https://universo-estadores.vercel.app`).

2. **Extração & Validação Completa do Copa Fácil**
   - `scripts/extract-copafacil.ts`: extrai todas as 29 fontes públicas do Copa Fácil (26 ligas estaduais + Estadores + Repescagem + Brazil Cup), incluindo subeventos (`m_evt`), fases (`fs`), rodadas (`m_set`), partidas (`matchs`), equipes (`teams`) e escudos, salvando em `data/raw/copafacil/`.
   - `scripts/normalize-copafacil.ts`: normaliza `data/normalized/universe.json` (**482 clubes**, **121 fases/edições**, **8.448 partidas**) e gera `data/normalized/migration-report.json`.
   - **Validação matemática**: **33/33 fases de liga validadas com 0 divergências** contra as tabelas pré-computadas do Copa Fácil (`mismatchedLeaguePhases: 0`), incluindo tratamento de empates 0×0 omitidos pelo Firebase RTDB e BYEs (`team1 === team2`).
   - 35 alertas de homônimos em competições internacionais preservados em `issues` para revisão administrativa sem sobrescrever dados.

3. **Motor Esportivo & Simulador**
   - `src/domain/competition/standings.ts`: classificação configurável com `points`, `wins`, `goal_difference`, `goals_for`, `goals_against`, `head_to_head` (confronto direto), aproveitamento (`%`), últimos 5 jogos (`form`) e BYEs.
   - `src/domain/competition/scheduler.ts`: geração de pontos corridos (turno único e turno/returno com método circular e BYE automático para número ímpar), sorteio de grupos com potes e restrição de mesma federação, chaveamento eliminatório com BYEs e resolução de confrontos (ida/volta, gols fora, pênaltis).
   - `src/domain/simulation/engine.ts`: simulador Elo + Poisson com força ofensiva/defensiva, mando de campo, forma recente, aleatoriedade, fator zebra, seed reproduzível e disputa de pênaltis.
   - `src/domain/competition/interlink.ts`: resolução de campeão, vice, promoções, rebaixamentos e redistribuição de vagas internacionais.

4. **Interface Esportiva (GE + Copa Fácil) & Administração**
   - `src/components/SiteShell.tsx`: navegação completa (`Início`, `Federações`, `Nacionais`, `Internacionais`, `Clubes`, `Seleções`, `Histórico`, `Administração`) com alternância Claro/Escuro e responsividade mobile.
   - `src/app/competicoes/[key]/page.tsx` + `src/components/CompetitionClient.tsx`: tabela estilo GE (zonas coloridas, escudo, `%`, últimos 5 jogos), seletor de temporada/divisão e rodadas estilo Copa Fácil, chaveamento mata-mata, simulador integrado com prévia/confirmação/desfazer, edição manual de placar, histórico de alterações, exportação CSV e prévia de encerramento.
   - `src/app/clubes/page.tsx` e `src/app/clubes/[id]/page.tsx`: cadastro universal com busca, filtro por federação, escudos centralizados e histórico de participações.
   - `src/app/admin/page.tsx` + `src/components/AdminClient.tsx`: login admin Supabase e criador de novas temporadas com seleção múltipla de clubes, geração de rodadas e exportação JSON.

5. **Importador Supabase**
   - `scripts/import-to-supabase.ts`: script idempotente pronto para popular `federations`, `competitions`, `clubs`, `import_batches` e `validation_issues` assim que `SUPABASE_SERVICE_ROLE_KEY` estiver configurada no `.env.local`.
