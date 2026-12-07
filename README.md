# Universo Estadores

Plataforma para administrar e preservar o universo futebolístico em que cada estado brasileiro é uma nação independente.

## Estado atual

Esta primeira entrega estabelece uma base real, sem dados fictícios:

- catálogo das 30 fontes oficiais fornecidas;
- descoberta automatizada e armazenamento bruto com SHA-256;
- schema PostgreSQL/Supabase para federações, clubes, seleções, pessoas, competições, temporadas, fases, partidas, premiações, recordes e auditoria;
- cadastro canônico de clubes, nomes/escudos históricos e referências externas idempotentes;
- RLS com leitura pública e escrita exclusiva para administradores;
- motor puro de classificação com regulamento configurável e tratamento correto de BYEs;
- página inicial responsiva conectável ao Supabase.

O conteúdo detalhado do Copa Fácil é carregado por um aplicativo Flutter. O próximo adaptador deve capturar somente as respostas públicas/autorizadas observadas no navegador. O Canva respondeu HTTP 403 à automação; a premiação não foi inferida nem preenchida manualmente.

## Executar

Requisito: Node.js 22 ou superior. O fluxo padrão usa o projeto Supabase hospedado e não exige Docker, WSL2 ou alterações na BIOS.

```bash
npm install
copy .env.example .env.local
npm run dev
```

## Verificações

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm run import:discover
```

## Supabase hospedado

O ambiente principal está em `sa-east-1` (São Paulo), no projeto `unypnuwzcanovxyebuqs`. Copie `.env.example` para `.env.local` e configure a URL e a chave publicável obtidas no painel.

O ambiente local abaixo é opcional e não faz parte do caminho crítico:

```bash
npx supabase start
npx supabase db reset
```

As credenciais públicas usam `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Chaves secretas nunca devem receber prefixo `NEXT_PUBLIC_`.

## Estrutura

- `src/domain`: regras esportivas determinísticas.
- `src/data/sources.ts`: registro das fontes oficiais.
- `scripts`: coleta e migração auditável.
- `data/raw`: respostas originais e manifesto de captura.
- `data/normalized`: saída normalizada antes da promoção ao banco.
- `supabase/migrations`: schema, índices, RLS e Storage.
- `docs/ARCHITECTURE.md`: decisões e plano incremental.

## Bloqueios conhecidos

- Falta vincular um projeto Supabase hospedado e aplicar a migração.
- A validação local da migração é opcional e exige Docker/Podman; o banco hospedado já foi migrado e validado.
- A extração profunda do Copa Fácil requer mapear as chamadas públicas do aplicativo Flutter e validar os totais por temporada.

