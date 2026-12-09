-- Preserve records by changing the permanent competition name and label;
-- no duplicate competition is created for the old "Copa da Federação".
update public.competitions
set name = 'Copa de Prata'
where slug = 'copa-da-federacao';

update public.seasons
set label = regexp_replace(label, '^Copa da Federação', 'Copa de Prata')
where competition_id = (
  select id from public.competitions where slug = 'copa-da-federacao'
);

insert into public.competitions (name, slug, participant_kind, scope, active)
values
  ('Copa de Bronze', 'copa-de-bronze', 'club', 'international', true),
  ('Recopa', 'recopa', 'club', 'international', true)
on conflict (slug) do update
set name = excluded.name,
    scope = excluded.scope,
    active = true;

alter table public.federation_qualification_quotas
  add column if not exists copa_bronze_slots smallint not null default 0
  check (copa_bronze_slots >= 0),
  add column if not exists pre_advance_slots smallint not null default 0
  check (pre_advance_slots >= 0);

create table if not exists public.historical_club_ratings (
  club_id uuid not null references public.clubs(id) on delete cascade,
  year smallint not null check (year between 2000 and 2200),
  historical_strength numeric(5,2) not null check (historical_strength between 0 and 100),
  dynamic_strength numeric(5,2) not null check (dynamic_strength between 0 and 100),
  attack_strength numeric(5,2) not null check (attack_strength between 0 and 100),
  defense_strength numeric(5,2) not null check (defense_strength between 0 and 100),
  competitive_level smallint not null check (competitive_level > 0),
  uncertainty numeric(5,2) not null check (uncertainty between 0 and 100),
  confidence text not null check (confidence in ('unknown','estimated','moderate','high')),
  is_estimate boolean not null default true,
  sources jsonb not null default '[]'::jsonb,
  missing_data jsonb not null default '[]'::jsonb,
  methodology_version text not null,
  updated_at timestamptz not null default now(),
  primary key (club_id, year, methodology_version)
);

create table if not exists public.federation_coefficient_history (
  federation_id uuid not null references public.federations(id) on delete cascade,
  through_season_year smallint not null check (through_season_year between 2000 and 2200),
  coefficient numeric(8,4) not null default 0 check (coefficient >= 0),
  representative_count integer not null default 0 check (representative_count >= 0),
  window_seasons integer not null default 5 check (window_seasons > 0),
  methodology_version text not null,
  calculated_through_season text,
  created_at timestamptz not null default now(),
  primary key (federation_id, through_season_year, methodology_version)
);

create table if not exists public.international_slot_proposals (
  id uuid primary key default gen_random_uuid(),
  edition_year smallint not null check (edition_year between 1900 and 2200),
  status text not null default 'draft'
    check (status in ('draft','pending_approval','approved','rejected')),
  methodology_version text not null,
  distribution jsonb not null,
  validation_errors jsonb not null default '[]'::jsonb,
  proposed_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (edition_year, methodology_version)
);

create table if not exists public.international_slot_assignments (
  proposal_id uuid not null references public.international_slot_proposals(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete restrict,
  competition_slug text not null
    check (competition_slug in ('estadores','pre-estadores','copa-de-prata','copa-de-bronze','recopa')),
  origin text not null,
  domestic_division_level smallint,
  domestic_position smallint,
  reason text not null,
  primary key (proposal_id, club_id)
);

alter table public.historical_club_ratings enable row level security;
alter table public.federation_coefficient_history enable row level security;
alter table public.international_slot_proposals enable row level security;
alter table public.international_slot_assignments enable row level security;

create policy "public historical ratings read"
on public.historical_club_ratings for select to anon, authenticated using (true);
create policy "admin historical ratings write"
on public.historical_club_ratings for all to authenticated
using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "public federation coefficients read"
on public.federation_coefficient_history for select to anon, authenticated using (true);
create policy "admin federation coefficients write"
on public.federation_coefficient_history for all to authenticated
using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "public approved slot proposal read"
on public.international_slot_proposals for select to anon, authenticated
using (status = 'approved');
create policy "admin slot proposal write"
on public.international_slot_proposals for all to authenticated
using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "public approved slot assignment read"
on public.international_slot_assignments for select to anon, authenticated
using (exists (
  select 1
  from public.international_slot_proposals proposal
  where proposal.id = proposal_id
    and proposal.status = 'approved'
));
create policy "admin slot assignment write"
on public.international_slot_assignments for all to authenticated
using ((select public.is_admin())) with check ((select public.is_admin()));

grant select on public.historical_club_ratings,
  public.federation_coefficient_history,
  public.international_slot_proposals,
  public.international_slot_assignments
to anon, authenticated;

grant insert, update, delete on public.historical_club_ratings,
  public.federation_coefficient_history,
  public.international_slot_proposals,
  public.international_slot_assignments
to authenticated;

-- Initial bronze distribution reserves a real proposal only; it never invents clubs
-- or approves a slot allocation automatically.
