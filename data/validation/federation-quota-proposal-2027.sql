begin;
do $$ begin
  if (select count(*) from public.federations where code in ('AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO')) <> 26 then
    raise exception 'Federações incompletas para a distribuição 2027.';
  end if;
end $$;
with proposed (federation_code, direct_slots, pre_estadores_slots, federation_cup_slots, copa_bronze_slots) as (values
  ('AC', 1, 1, 1, 1),
  ('AL', 1, 1, 1, 1),
  ('AM', 1, 1, 1, 1),
  ('AP', 1, 1, 1, 1),
  ('BA', 1, 1, 1, 1),
  ('CE', 1, 1, 1, 1),
  ('DF', 2, 2, 2, 2),
  ('ES', 1, 1, 1, 1),
  ('GO', 2, 2, 2, 2),
  ('MA', 1, 1, 1, 1),
  ('MG', 2, 2, 2, 2),
  ('MT', 1, 1, 1, 1),
  ('PA', 1, 1, 1, 1),
  ('PB', 1, 1, 1, 1),
  ('PE', 2, 1, 2, 1),
  ('PI', 1, 1, 1, 1),
  ('PR', 2, 2, 2, 2),
  ('RJ', 3, 2, 2, 2),
  ('RN', 2, 1, 2, 1),
  ('RO', 1, 1, 1, 1),
  ('RR', 1, 1, 1, 1),
  ('RS', 2, 1, 2, 1),
  ('SC', 1, 1, 1, 1),
  ('SE', 1, 1, 1, 1),
  ('SP', 3, 2, 2, 2),
  ('TO', 1, 1, 1, 1)
)
insert into public.federation_qualification_quotas
      (edition_year, federation_id, direct_slots, pre_estadores_slots, federation_cup_slots, copa_bronze_slots, source_note)
     select 2027, federation.id, proposed.direct_slots, proposed.pre_estadores_slots,
       proposed.federation_cup_slots, proposed.copa_bronze_slots, 'Distribuição 2027 por coeficiente federativo v1 até 2026; mínimo de 1 vaga por competição e federação.'
     from proposed
     join public.federations federation on federation.code = proposed.federation_code
     on conflict (edition_year, federation_id) do update
     set direct_slots = excluded.direct_slots,
         pre_estadores_slots = excluded.pre_estadores_slots,
         federation_cup_slots = excluded.federation_cup_slots,
         copa_bronze_slots = excluded.copa_bronze_slots,
         source_note = excluded.source_note,
         updated_at = now();
commit;