export type SourceKind = "league" | "international" | "award";

export interface OfficialSource {
  key: string;
  name: string;
  kind: SourceKind;
  federationCode?: string;
  url: string;
}

export const officialSources: readonly OfficialSource[] = [
  ["paulisteirao", "Paulisteirão", "league", "SP", "https://copafacil.com/-edfpx"],
  ["cariocazao", "Cariocazão", "league", "RJ", "https://copafacil.com/-s815c"],
  ["mineirao", "Mineirão", "league", "MG", "https://copafacil.com/-3u833"],
  ["gauchao", "Gauchão", "league", "RS", "https://copafacil.com/-qh0cr"],
  ["paranensao", "Paranensão", "league", "PR", "https://copafacil.com/-2qqk6"],
  ["baianao", "Baianão", "league", "BA", "https://copafacil.com/-dy64l"],
  ["pernambucao", "Pernambucão", "league", "PE", "https://copafacil.com/-zzvlr"],
  ["cearensezao", "Cearensezão", "league", "CE", "https://copafacil.com/-pwlui"],
  ["goianeirao", "Goianeirão", "league", "GO", "https://copafacil.com/-3q79b"],
  ["catarineirao", "Catarineirão", "league", "SC", "https://copafacil.com/-7xn4g"],
  ["paraenseirao", "Paraenseirão", "league", "PA", "https://copafacil.com/-ummr3"],
  ["alagoao", "Alagoão", "league", "AL", "https://copafacil.com/-2m2df"],
  ["potiguarao", "Potiguarão", "league", "RN", "https://copafacil.com/-txao1"],
  ["maranhenseirao", "Maranhenseirão", "league", "MA", "https://copafacil.com/-qlshu"],
  ["paraibao", "Paraíbão", "league", "PB", "https://copafacil.com/-2f37o"],
  ["brasilensao", "Brasiliensão", "league", "DF", "https://copafacil.com/-srbiw"],
  ["amazonensecao", "Amazonenseção", "league", "AM", "https://copafacil.com/-ba122"],
  ["sergiao", "Sergião", "league", "SE", "https://copafacil.com/-db5l7"],
  ["piauiseirao", "Piauiseirão", "league", "PI", "https://copafacil.com/-nefpq"],
  ["capixabeirao", "Capixabeirão", "league", "ES", "https://copafacil.com/-5s2nn"],
  ["acreneirao", "Acreneirão", "league", "AC", "https://copafacil.com/-0jbwp"],
  ["amapaensao", "Amapaensão", "league", "AP", "https://copafacil.com/-5ipzs"],
  ["rondoniense", "Rondoniensão", "league", "RO", "https://copafacil.com/-iavrh"],
  ["roraimenseiro", "Roraimenseiro", "league", "RR", "https://copafacil.com/-t0qp4"],
  ["tocantineirao", "Tocantinenseirão", "league", "TO", "https://copafacil.com/-f0w9p"],
  ["mato-grosso", "Mato Grosso", "league", "MT", "https://copafacil.com/-wyp54"],
  ["estadores", "Estadores", "international", undefined, "https://copafacil.com/-0255g"],
  ["repescagem", "Pré-Estadores", "international", undefined, "https://copafacil.com/-jr44m"],
  ["copa-da-federacao", "Copa de Prata", "international", undefined, "internal://copa-de-prata"],
  ["copa-de-bronze", "Copa de Bronze", "international", undefined, "internal://copa-de-bronze"],
  ["recopa", "Recopa", "international", undefined, "internal://recopa"],
  ["brazil-cup", "Brazil Cup", "international", undefined, "https://copafacil.com/-dtdpa"],
  ["bola-de-ouro", "Bola de Ouro", "award", undefined, "https://canva.link/77dgczjdvcyv7o8"],
].map(([key, name, kind, federationCode, url]) => ({ key, name, kind, federationCode, url })) as OfficialSource[];

/**
 * State championships are the `league` sources. They run as a single table and
 * do not have a knockout stage in this universe, even when the imported data
 * from Copa Fácil contains groups or a final phase.
 */
export function isStateChampionship(key: string): boolean {
  return officialSources.some((source) => source.key === key && source.kind === "league");
}

export interface CompetitionRoadmapItem {
  priority: number;
  key: string;
  name: string;
  scope: "domestic" | "international_clubs" | "international_teams";
  equivalent: string;
  status: "existing" | "proposed";
  notes?: string;
}

export const competitionRoadmap: readonly CompetitionRoadmapItem[] = [
  { priority: 1, key: "ligas-nacionais", name: "Ligas Nacionais (26 federações)", scope: "domestic", equivalent: "Série A / B / C / D", status: "existing", notes: "Mato Grosso e Mato Grosso do Sul pertencem à mesma federação neste universo." },
  { priority: 2, key: "estadores", name: "Estadores", scope: "international_clubs", equivalent: "Champions League / Libertadores", status: "existing" },
  { priority: 3, key: "repescagem", name: "Pré-Estadores", scope: "international_clubs", equivalent: "Fase preliminar dos Estadores", status: "existing" },
  { priority: 4, key: "brazil-cup", name: "Brazil Cup", scope: "international_teams", equivalent: "Copa do Mundo", status: "existing" },
  { priority: 5, key: "copa-da-federacao", name: "Copa de Prata", scope: "international_clubs", equivalent: "Sul-Americana / Europa League", status: "existing" },
  { priority: 6, key: "copa-de-bronze", name: "Copa de Bronze", scope: "international_clubs", equivalent: "Terceira competição internacional", status: "existing" },
  { priority: 7, key: "recopa", name: "Recopa", scope: "international_clubs", equivalent: "Campeões da Estadores, Prata e Bronze", status: "existing" },
  { priority: 7, key: "copas-nacionais", name: "Copas Nacionais", scope: "domestic", equivalent: "Mata-mata entre clubes de diferentes divisões", status: "proposed" },
  { priority: 8, key: "supercopas-nacionais", name: "Supercopas Nacionais", scope: "domestic", equivalent: "Campeão da Série A vs Campeão da Copa Nacional", status: "proposed" },
  { priority: 9, key: "copa-dos-campeoes", name: "Copa dos Campeões", scope: "international_clubs", equivalent: "Mundial de Clubes (27 campeões nacionais)", status: "proposed" },
  { priority: 10, key: "liga-das-nacoes", name: "Liga das Nações", scope: "international_teams", equivalent: "Nations League", status: "proposed" },
  { priority: 11, key: "copa-das-regioes", name: "Copas das Regiões", scope: "international_teams", equivalent: "Sudeste, Sul, Nordeste, Norte e Centro-Oeste", status: "proposed" },
];


