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
  ["repescagem", "Repescagem", "international", undefined, "https://copafacil.com/-jr44m"],
  ["brazil-cup", "Brazil Cup", "international", undefined, "https://copafacil.com/-dtdpa"],
  ["bola-de-ouro", "Bola de Ouro", "award", undefined, "https://canva.link/77dgczjdvcyv7o8"],
].map(([key, name, kind, federationCode, url]) => ({ key, name, kind, federationCode, url })) as OfficialSource[];

