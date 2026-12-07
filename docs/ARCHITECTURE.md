# Arquitetura técnica

## Camadas

1. **Coleta auditável** — adaptadores por fonte salvam o payload original, URL, horário, hash e versão do extrator. Checkpoints permitem retomar sem duplicar.
2. **Normalização** — converte dados externos em um contrato comum, faz correspondência conservadora e encaminha ambiguidades para revisão humana.
3. **Domínio esportivo** — calcula tabelas, confrontos e qualificação sem acessar rede ou banco. É determinístico e coberto por testes.
4. **Aplicação** — casos de uso transacionais: publicar resultado, recalcular fase, encerrar temporada e preparar a seguinte.
5. **Persistência** — PostgreSQL com chaves, restrições, JSON validado, RLS e histórico append-only de alterações.
6. **Interface** — Next.js App Router. Leitura pública e painel administrativo autenticado.

## Fluxo de migração

`Fonte autorizada -> raw_import_records -> normalização -> staging -> validação -> aprovação -> entidades canônicas`

Nenhum registro é promovido ao catálogo canônico quando a identidade é ambígua. O relatório do lote informa importados, ignorados, duplicados e pendentes.

## Modelo de competição

- `competitions` descreve a competição permanente.
- `seasons` representa a edição anual.
- `divisions`, `stages`, `groups` e `rounds` compõem a estrutura da edição.
- `regulation_versions` guarda regras versionadas: pontuação, desempates, turno, pernas, pênaltis, terceiro lugar, potes, restrições e conexões.
- `qualification_rules` produz vagas para outra divisão/competição/temporada.
- `season_entries` liga o participante canônico a uma edição, sem duplicar clubes.

## Identidade e história

O clube é canônico por UUID. `club_names` e `media_assets` preservam validade temporal. `external_references` impede duplicação em reimportações e permite que o mesmo clube tenha IDs diferentes em fontes distintas.

## Entrega incremental

- Fase 1: schema, catálogo central, fontes e auditoria.
- Fase 2: importadores Copa Fácil/CSV/JSON e relatórios de validação.
- Fase 3: motor completo de formatos e integrações entre temporadas.
- Fase 4: painel administrativo, autenticação e publicação.
- Fase 5: simulação, premiações e exportação visual.

