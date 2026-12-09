# Pesquisa histórica complementar

## Fontes coletadas

- **Adaoduque Brasileirão Dataset**: partidas do Campeonato Brasileiro de 2003 a 2024.
  - Repositório: https://github.com/adaoduque/Brasileirao_Dataset
  - Licença não declarada no repositório consultado.
  - Arquivos brutos em `data/raw/brasileirao-dataset/`.
- **RSSSF Brasil**: histórico nacional e estadual.
  - Índice: https://www.rsssfbrasil.com/historical.htm
  - Cobertura por clube ainda precisa de normalização individual.
- **Ranking de Clubes**: 2000–2025, com ranking anual e pesos públicos por competição.
  - https://www.rankingclubes.com.br/
- **ClubElo**: rating Elo histórico internacional.
  - https://clubelo.com/
- **Copa Fácil**: base atual do Universo Estadores, preservada em `data/normalized/universe.json`.

## Cobertura atual

- 482 clubes cadastrados.
- 13.014 registros clube-ano cobrindo 2000–2026.
- 1.251 registros possuem alguma evidência observada.
- 11.763 registros não possuem evidência suficiente.

## Método

O primeiro lote combina partidas nacionais do dataset 2003–2024 com temporadas migradas já existentes no Universo Estadores.

Os registros sem dados mantêm `historicalStrength`, `attackStrength` e `defenseStrength` nulos. O campo não é preenchido com zero. Lacunas são registradas em `missingData`.

## Limitações

- O dataset nacional não declara licença.
- ClubElo não cobre de forma identificada todos os clubes estaduais brasileiros.
- O Ranking de Clubes usa metodologia própria e não substitui dados de partida.
- Rankings históricos podem ser complementares, mas não constituem evidência completa de temporada.
- O universo exige revisão individual de homônimos e nomes de clubes.
- Cobertura estadual 2000–2026 continua incompleta.

## Próxima coleta incremental

Os próximos lotes devem ser separados por clube, ano e fonte:

1. RSSSF nacional Série A–D por ano.
2. RSSSF estadual por federação e temporada.
3. CBF para resultados oficiais recentes.
4. Federações estaduais para campeonatos locais.
5. Ranking de Clubes como ranking complementar.
6. ClubElo como referência limitada para clubes reconhecidos.
