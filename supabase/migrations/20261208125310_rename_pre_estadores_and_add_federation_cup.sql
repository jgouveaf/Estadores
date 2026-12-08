alter table public.federation_qualification_quotas
rename column playoff_slots to pre_estadores_slots;

alter table public.federation_qualification_quotas
add column federation_cup_slots smallint not null default 0
check (federation_cup_slots >= 0);

alter table public.qualification_batches
rename column playoff_club_slugs to pre_estadores_club_slugs;

alter table public.qualification_batches
add column federation_cup_club_slugs text[] not null default '{}';

update public.competitions
set name = 'Pré-Estadores'
where slug = 'repescagem';

update public.seasons
set label = regexp_replace(label, '^Repescagem', 'Pré-Estadores')
where competition_id = (select id from public.competitions where slug = 'repescagem');

insert into public.competitions (federation_id, name, slug, participant_kind, scope, active)
values (null, 'Copa da Federação', 'copa-da-federacao', 'club', 'international', true)
on conflict (slug) do update
set name = excluded.name,
    scope = excluded.scope,
    active = true;

-- A próxima edição herda as cotas estaduais mais recentes. A Copa da
-- Federação recebe a mesma quantidade estadual dos Estadores, mas usa as
-- posições seguintes, sem duplicar classificados de níveis superiores.
insert into public.federation_qualification_quotas (
  edition_year,
  federation_id,
  direct_slots,
  pre_estadores_slots,
  federation_cup_slots,
  source_note
)
select
  2027,
  federation_id,
  direct_slots,
  pre_estadores_slots,
  direct_slots,
  'Configuração 2027: cotas 2026 mantidas; Copa da Federação usa as posições seguintes'
from public.federation_qualification_quotas
where edition_year = 2026
on conflict (edition_year, federation_id) do update
set direct_slots = excluded.direct_slots,
    pre_estadores_slots = excluded.pre_estadores_slots,
    federation_cup_slots = excluded.federation_cup_slots,
    source_note = excluded.source_note,
    updated_at = now();

do $$
declare
  v_competition_id uuid;
  groups_season_id uuid;
  knockout_season_id uuid;
  groups_regulation_id uuid;
  knockout_regulation_id uuid;
begin
  select id into v_competition_id
  from public.competitions
  where slug = 'copa-da-federacao';

  insert into public.seasons (competition_id, label, status)
  values (v_competition_id, 'Copa da Federação 2027 — GRUPOS', 'draft')
  on conflict (competition_id, label) do update set status = 'draft'
  returning id into groups_season_id;

  insert into public.regulation_versions (season_id, version, rules, notes)
  values (
    groups_season_id,
    1,
    '{"format":"groups","legs":"single","points":{"win":3,"draw":1,"loss":0},"tieBreakers":["points","wins","goal_difference","goals_for"],"zones":{"first":4,"first2":0,"last":0,"last2":3}}'::jsonb,
    'Mesmo formato-base da fase de grupos dos Estadores; participantes aguardam classificação nacional.'
  )
  on conflict (season_id, version) do update set rules = excluded.rules, notes = excluded.notes
  returning id into groups_regulation_id;

  insert into public.stages (season_id, name, stage_type, sort_order, regulation_version_id)
  values (groups_season_id, 'Fase de Grupos', 'groups', 1, groups_regulation_id)
  on conflict (season_id, sort_order) do update
  set name = excluded.name,
      stage_type = excluded.stage_type,
      regulation_version_id = excluded.regulation_version_id;

  insert into public.seasons (competition_id, label, status)
  values (v_competition_id, 'Copa da Federação 2027 — Mata-Mata', 'draft')
  on conflict (competition_id, label) do update set status = 'draft'
  returning id into knockout_season_id;

  insert into public.regulation_versions (season_id, version, rules, notes)
  values (
    knockout_season_id,
    1,
    '{"format":"knockout","legs":"double","points":{"win":3,"draw":1,"loss":0},"tieBreakers":["points","wins","goal_difference","goals_for"],"zones":{"first":0,"first2":0,"last":0,"last2":0}}'::jsonb,
    'Mata-mata em ida e volta, seguindo o formato-base dos Estadores.'
  )
  on conflict (season_id, version) do update set rules = excluded.rules, notes = excluded.notes
  returning id into knockout_regulation_id;

  insert into public.stages (season_id, name, stage_type, sort_order, regulation_version_id)
  values (knockout_season_id, 'Mata-Mata', 'knockout', 1, knockout_regulation_id)
  on conflict (season_id, sort_order) do update
  set name = excluded.name,
      stage_type = excluded.stage_type,
      regulation_version_id = excluded.regulation_version_id;
end;
$$;
