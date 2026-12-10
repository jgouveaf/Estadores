# Universo Estadores — diretrizes de engenharia

## Objetivo

Construir uma plataforma persistente para migrar e administrar o Universo Estadores sem inventar, corrigir silenciosamente ou duplicar dados históricos.

## Decisões obrigatórias

- Next.js/TypeScript na interface, PostgreSQL/Supabase na persistência e regras esportivas em módulos TypeScript puros.
- Separar extração (`data/raw`), normalização (`data/normalized`) e importação. Todo lote deve ser reexecutável e idempotente.
- Entidades canônicas usam UUID. Identificadores externos ficam em `external_references` com unicidade por fonte, tipo e ID.
- Clubes homônimos são diferenciados por federação. Nomes e escudos históricos ficam em tabelas temporais, sem sobrescrever o passado.
- Registros Time A × Time A vindos do Copa Fácil são BYEs. Não contam como partidas nem estatísticas.
- Resultados históricos nunca são alterados automaticamente. Divergências geram `validation_issues` para revisão.
- A inconsistência original da Bola de Ouro (1977 para Zico e Ademir da Guia, 1973 ausente) deve permanecer até decisão do administrador.
- Regulamentos são dados versionados em JSON validado, nunca condicionais fixos na interface.
- Toda escrita exige administrador. Conteúdo publicado pode ser lido anonimamente. Nunca expor chave secreta/service role ao navegador.
- Migrações devem ativar RLS e declarar `GRANT` explicitamente, pois tabelas novas não são automaticamente expostas pela Data API.

## Processo de mudança

1. Entender o fluxo existente e localizar a causa raiz.
2. Fazer a menor mudança reversível.
3. Adicionar ou atualizar teste de domínio/importação.
4. Executar `npm test`, `npm run lint` e `npm run build`.
5. Registrar limitações reais; nunca afirmar validação não executada.

## Segurança e robustez

- Controle de administrador por `app_metadata.role = 'admin'`; nunca por `user_metadata`.
- Funções privilegiadas ficam em schema privado, com `search_path` vazio e execução revogada de `PUBLIC`.
- Importadores usam checkpoint, hash do payload bruto, tentativas limitadas e log por item.
- Operações de fechamento de temporada e geração da próxima temporada são transacionais e requerem prévia de confirmação.
- Simulação usa seed opcional para reprodutibilidade e jamais substitui placares oficiais sem confirmação explícita.

## Dados e fontes

As fontes autorizadas estão em `src/data/sources.ts`. O coletor só lê páginas públicas ou exportações fornecidas pelo administrador. Não contorna autenticação, CAPTCHA ou controles de acesso.

## Hierarquia internacional

- A hierarquia oficial é Estadores, Pré-Estadores, Copa de Prata, Copa de Bronze e Recopa.
- A antiga Copa da Federação conserva os registros históricos, mas é publicada como Copa de Prata. Nunca criar uma competição paralela com o nome antigo.
- A distribuição inicial é 37 diretos para Estadores, 32 para Pré-Estadores, 35 diretos para Prata e 32 para Bronze.
- A Pré-Estadores envia 19 clubes à Estadores e 13 à Prata.
- Estadores deve terminar com 56 clubes, Prata com 48 e Bronze com 32. Não permitir participantes duplicados entre elas.
- Ratings históricos precisam de fonte, incerteza, versão de metodologia e indicação clara de estimativa. Não inventar dados ausentes.


<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
