alter table public.federation_qualification_quotas
add column pre_advance_slots smallint not null default 0
check (pre_advance_slots >= 0);

with estadores as (
  select cl.id as club_id, cl.federation_id
  from public.seasons s
  join public.competitions c on c.id = s.competition_id
  join public.season_entries se on se.season_id = s.id
  join public.clubs cl on cl.id = se.club_id
  where s.label = 'Estadores 2026 — GRUPOS'
), pre_estadores as (
  select cl.id as club_id, cl.federation_id
  from public.seasons s
  join public.competitions c on c.id = s.competition_id
  join public.season_entries se on se.season_id = s.id
  join public.clubs cl on cl.id = se.club_id
  where s.label = 'Pré-Estadores 2026'
), reconciled as (
  select
    coalesce(estadores.federation_id, pre_estadores.federation_id) as federation_id,
    count(distinct pre_estadores.club_id)::smallint as pre_entries,
    count(distinct estadores.club_id) filter (
      where pre_estadores.club_id is not null
    )::smallint as advanced_from_pre,
    count(distinct estadores.club_id) filter (
      where pre_estadores.club_id is null
    )::smallint as direct_entries
  from estadores
  full join pre_estadores using (club_id)
  group by 1
)
update public.federation_qualification_quotas quota
set direct_slots = reconciled.direct_entries,
    pre_estadores_slots = reconciled.pre_entries,
    pre_advance_slots = reconciled.advanced_from_pre,
    source_note = '2026 reconciliado: Pré-Estadores separado de classificados diretos',
    updated_at = now()
from reconciled
where quota.edition_year = 2026
  and quota.federation_id = reconciled.federation_id;

update public.federation_qualification_quotas target
set direct_slots = source.direct_slots,
    pre_estadores_slots = source.pre_estadores_slots,
    pre_advance_slots = source.pre_advance_slots,
    updated_at = now()
from public.federation_qualification_quotas source
where target.edition_year = 2027
  and source.edition_year = 2026
  and target.federation_id = source.federation_id;
