insert into public.federation_qualification_quotas (
  edition_year,
  federation_id,
  direct_slots,
  playoff_slots,
  source_note
)
select
  edition_year,
  federation.id,
  0,
  0,
  'Sem participante estadual observado nesta edição'
from (values (2025::smallint), (2026::smallint)) as editions(edition_year)
cross join public.federations federation
where federation.code <> 'INTL'
on conflict (edition_year, federation_id) do nothing;
