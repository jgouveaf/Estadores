create table public.federation_qualification_quotas (
  id uuid primary key default gen_random_uuid(),
  edition_year smallint not null check (edition_year between 1900 and 2200),
  federation_id uuid not null references public.federations(id) on delete restrict,
  direct_slots smallint not null default 0 check (direct_slots >= 0),
  playoff_slots smallint not null default 0 check (playoff_slots >= 0),
  source_note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (edition_year, federation_id)
);

create table public.match_result_overrides (
  external_match_id text primary key,
  competition_key text not null,
  season_external_id text not null,
  status text not null check (status in ('scheduled', 'played', 'bye')),
  home_score smallint check (home_score is null or home_score >= 0),
  away_score smallint check (away_score is null or away_score >= 0),
  home_penalties smallint check (home_penalties is null or home_penalties >= 0),
  away_penalties smallint check (away_penalties is null or away_penalties >= 0),
  reason text,
  changed_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (
    status <> 'played'
    or (home_score is not null and away_score is not null)
  )
);

create table public.match_result_override_log (
  id bigint generated always as identity primary key,
  external_match_id text not null,
  previous_data jsonb,
  new_data jsonb not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);

create table public.managed_phases (
  external_phase_id text primary key,
  competition_key text not null,
  edition_year smallint not null check (edition_year between 1900 and 2200),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.qualification_batches (
  id uuid primary key default gen_random_uuid(),
  source_season_external_id text not null,
  target_year smallint not null check (target_year between 1900 and 2200),
  federation_id uuid not null references public.federations(id) on delete restrict,
  direct_club_slugs text[] not null default '{}',
  playoff_club_slugs text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'confirmed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_season_external_id, target_year, federation_id)
);

create function public.audit_match_result_override()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.match_result_override_log (
    external_match_id,
    previous_data,
    new_data,
    changed_by
  ) values (
    new.external_match_id,
    case when tg_op = 'UPDATE' then to_jsonb(old) else null end,
    to_jsonb(new),
    (select auth.uid())
  );
  return new;
end;
$$;

create trigger audit_match_result_override_after_write
after insert or update on public.match_result_overrides
for each row execute function public.audit_match_result_override();

alter table public.federation_qualification_quotas enable row level security;
alter table public.match_result_overrides enable row level security;
alter table public.match_result_override_log enable row level security;
alter table public.managed_phases enable row level security;
alter table public.qualification_batches enable row level security;

create policy "public quota read" on public.federation_qualification_quotas
for select to anon, authenticated using (true);
create policy "admin quota write" on public.federation_qualification_quotas
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "public result override read" on public.match_result_overrides
for select to anon, authenticated using (true);
create policy "admin result override write" on public.match_result_overrides
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "admin result log read" on public.match_result_override_log
for select to authenticated using ((select public.is_admin()));
create policy "admin result log insert" on public.match_result_override_log
for insert to authenticated with check ((select public.is_admin()));

create policy "public managed phase read" on public.managed_phases
for select to anon, authenticated using (true);
create policy "admin managed phase write" on public.managed_phases
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "public confirmed qualification read" on public.qualification_batches
for select to anon, authenticated using (status = 'confirmed');
create policy "admin draft qualification read" on public.qualification_batches
for select to authenticated using ((select public.is_admin()));
create policy "admin qualification write" on public.qualification_batches
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

grant select on public.federation_qualification_quotas, public.match_result_overrides,
  public.managed_phases, public.qualification_batches to anon, authenticated;
grant select on public.match_result_override_log to authenticated;
grant insert, update, delete on public.federation_qualification_quotas,
  public.match_result_overrides, public.managed_phases, public.qualification_batches to authenticated;
grant insert on public.match_result_override_log to authenticated;
grant usage, select on sequence public.match_result_override_log_id_seq to authenticated;

revoke all on function public.audit_match_result_override() from public;
grant execute on function public.audit_match_result_override() to authenticated;

insert into public.federation_qualification_quotas (
  edition_year,
  federation_id,
  direct_slots,
  playoff_slots,
  source_note
)
with observed as (
  select
    substring(s.label from '(20[0-9]{2})')::smallint as edition_year,
    cl.federation_id,
    count(distinct se.club_id) filter (where c.name = 'Estadores')::smallint as direct_slots,
    count(distinct se.club_id) filter (where c.name = 'Repescagem')::smallint as playoff_slots
  from public.seasons s
  join public.competitions c on c.id = s.competition_id
  join public.season_entries se on se.season_id = s.id
  join public.clubs cl on cl.id = se.club_id
  join public.federations f on f.id = cl.federation_id
  where s.label in (
    'Estadores 2025 — GRUPOS',
    'Estadores 2026 — GRUPOS',
    'Repescagem 2025',
    'Repescagem 2026'
  )
    and f.code <> 'INTL'
  group by 1, cl.federation_id
)
select
  edition_year,
  federation_id,
  coalesce(direct_slots, 0),
  coalesce(playoff_slots, 0),
  'Inferido das listas reais de participantes dos Estadores e da Repescagem de 2025/2026'
from observed
on conflict (edition_year, federation_id) do update
set direct_slots = excluded.direct_slots,
    playoff_slots = excluded.playoff_slots,
    source_note = excluded.source_note,
    updated_at = now();
