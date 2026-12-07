create extension if not exists pgcrypto;

create type public.participant_kind as enum ('club', 'state_team');
create type public.season_status as enum ('draft', 'review', 'active', 'completed', 'archived');
create type public.match_status as enum ('scheduled', 'played', 'awarded', 'cancelled', 'bye');
create type public.import_status as enum ('pending', 'running', 'review', 'completed', 'failed', 'cancelled');
create type public.issue_severity as enum ('info', 'warning', 'error', 'blocking');

create table public.federations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2,8}$'),
  name text not null unique,
  short_name text,
  flag_asset_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  bucket text not null default 'public-media',
  object_path text not null,
  original_url text,
  sha256 text check (sha256 is null or sha256 ~ '^[a-f0-9]{64}$'),
  mime_type text,
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  attribution text,
  captured_at timestamptz,
  created_at timestamptz not null default now(),
  unique (bucket, object_path)
);

alter table public.federations add constraint federations_flag_asset_fk
  foreign key (flag_asset_id) references public.media_assets(id) on delete set null;

create table public.stadiums (
  id uuid primary key default gen_random_uuid(),
  federation_id uuid references public.federations(id) on delete set null,
  name text not null,
  city text,
  capacity integer check (capacity is null or capacity >= 0),
  created_at timestamptz not null default now(),
  unique nulls not distinct (federation_id, name, city)
);

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  federation_id uuid not null references public.federations(id) on delete restrict,
  canonical_name text not null,
  slug text not null unique,
  founded_year smallint check (founded_year is null or founded_year between 1800 and 2200),
  stadium_id uuid references public.stadiums(id) on delete set null,
  current_badge_asset_id uuid references public.media_assets(id) on delete set null,
  attack_strength numeric(5,2) not null default 50 check (attack_strength between 0 and 100),
  defense_strength numeric(5,2) not null default 50 check (defense_strength between 0 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (federation_id, canonical_name)
);

create table public.club_names (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  name text not null,
  valid_from date,
  valid_to date,
  is_primary boolean not null default false,
  check (valid_to is null or valid_from is null or valid_to >= valid_from),
  unique nulls not distinct (club_id, name, valid_from)
);

create table public.club_badges (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  asset_id uuid not null references public.media_assets(id) on delete restrict,
  valid_from date,
  valid_to date,
  check (valid_to is null or valid_from is null or valid_to >= valid_from),
  unique nulls not distinct (club_id, asset_id, valid_from)
);

create table public.state_teams (
  id uuid primary key default gen_random_uuid(),
  federation_id uuid not null unique references public.federations(id) on delete restrict,
  name text not null unique,
  badge_asset_id uuid references public.media_assets(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  birth_date date,
  federation_id uuid references public.federations(id) on delete set null,
  portrait_asset_id uuid references public.media_assets(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.players (
  person_id uuid primary key references public.people(id) on delete cascade,
  preferred_position text
);

create table public.coaches (
  person_id uuid primary key references public.people(id) on delete cascade
);

create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  federation_id uuid references public.federations(id) on delete restrict,
  name text not null,
  slug text not null unique,
  participant_kind public.participant_kind not null,
  scope text not null check (scope in ('domestic', 'international', 'award')),
  logo_asset_id uuid references public.media_assets(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete restrict,
  label text not null,
  start_date date,
  end_date date,
  status public.season_status not null default 'draft',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, label),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.divisions (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  name text not null,
  level smallint not null default 1 check (level > 0),
  sort_order smallint not null default 0,
  unique (season_id, level)
);

create table public.regulation_versions (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  version integer not null check (version > 0),
  rules jsonb not null,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (season_id, version),
  check (jsonb_typeof(rules) = 'object')
);

create table public.stages (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  division_id uuid references public.divisions(id) on delete cascade,
  name text not null,
  stage_type text not null check (stage_type in ('league', 'groups', 'knockout', 'final')),
  sort_order smallint not null,
  regulation_version_id uuid references public.regulation_versions(id) on delete restrict,
  unique (season_id, sort_order)
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.stages(id) on delete cascade,
  name text not null,
  sort_order smallint not null default 0,
  unique (stage_id, name)
);

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.stages(id) on delete cascade,
  name text not null,
  number smallint,
  starts_at timestamptz,
  ends_at timestamptz,
  unique nulls not distinct (stage_id, number, name)
);

create table public.season_entries (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  division_id uuid references public.divisions(id) on delete set null,
  club_id uuid references public.clubs(id) on delete restrict,
  state_team_id uuid references public.state_teams(id) on delete restrict,
  seed integer,
  pot smallint,
  status text not null default 'confirmed' check (status in ('provisional', 'confirmed', 'withdrawn', 'disqualified')),
  check (num_nonnulls(club_id, state_team_id) = 1),
  unique nulls not distinct (season_id, club_id, state_team_id)
);

create table public.group_entries (
  group_id uuid not null references public.groups(id) on delete cascade,
  season_entry_id uuid not null references public.season_entries(id) on delete cascade,
  primary key (group_id, season_entry_id)
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  stage_id uuid not null references public.stages(id) on delete cascade,
  group_id uuid references public.groups(id) on delete set null,
  round_id uuid references public.rounds(id) on delete set null,
  home_entry_id uuid references public.season_entries(id) on delete restrict,
  away_entry_id uuid references public.season_entries(id) on delete restrict,
  leg smallint check (leg is null or leg in (1, 2)),
  kickoff_at timestamptz,
  stadium_id uuid references public.stadiums(id) on delete set null,
  status public.match_status not null default 'scheduled',
  home_score smallint check (home_score is null or home_score >= 0),
  away_score smallint check (away_score is null or away_score >= 0),
  home_extra_time_score smallint check (home_extra_time_score is null or home_extra_time_score >= 0),
  away_extra_time_score smallint check (away_extra_time_score is null or away_extra_time_score >= 0),
  home_penalties smallint check (home_penalties is null or home_penalties >= 0),
  away_penalties smallint check (away_penalties is null or away_penalties >= 0),
  winner_entry_id uuid references public.season_entries(id) on delete restrict,
  is_third_place boolean not null default false,
  source_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'bye' and num_nonnulls(home_entry_id, away_entry_id) = 1) or status <> 'bye'),
  check (home_entry_id is null or away_entry_id is null or home_entry_id <> away_entry_id)
);

create table public.match_change_log (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.matches(id) on delete cascade,
  changed_by uuid references auth.users(id) on delete set null,
  previous_data jsonb,
  new_data jsonb not null,
  reason text,
  changed_at timestamptz not null default now()
);

create table public.qualification_rules (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete cascade,
  source_stage_id uuid references public.stages(id) on delete cascade,
  name text not null,
  rule jsonb not null check (jsonb_typeof(rule) = 'object'),
  target_competition_id uuid references public.competitions(id) on delete restrict,
  target_division_level smallint,
  target_season_offset smallint not null default 1,
  review_required boolean not null default true
);

create table public.award_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  ranking_enabled boolean not null default true
);

create table public.award_editions (
  id uuid primary key default gen_random_uuid(),
  award_type_id uuid not null references public.award_types(id) on delete restrict,
  year smallint not null check (year between 1800 and 2200),
  notes text,
  unique (award_type_id, year)
);

create table public.award_results (
  id uuid primary key default gen_random_uuid(),
  award_edition_id uuid not null references public.award_editions(id) on delete cascade,
  player_id uuid not null references public.players(person_id) on delete restrict,
  club_id uuid references public.clubs(id) on delete set null,
  rank smallint not null check (rank > 0),
  points numeric,
  source_payload jsonb,
  unique (award_edition_id, player_id),
  unique (award_edition_id, rank)
);

create table public.records (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null,
  scope_id uuid,
  record_type text not null,
  holder_type text not null,
  holder_id uuid,
  value numeric,
  details jsonb not null default '{}'::jsonb,
  achieved_on date,
  verified_at timestamptz,
  unique nulls not distinct (scope_type, scope_id, record_type, holder_type, holder_id, achieved_on)
);

create table public.external_references (
  id uuid primary key default gen_random_uuid(),
  source_key text not null,
  entity_type text not null,
  external_id text not null,
  entity_id uuid not null,
  source_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (source_key, entity_type, external_id)
);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  source_key text not null,
  status public.import_status not null default 'pending',
  extractor_version text not null,
  checkpoint jsonb not null default '{}'::jsonb,
  counters jsonb not null default '{}'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.raw_import_records (
  id bigint generated always as identity primary key,
  batch_id uuid not null references public.import_batches(id) on delete cascade,
  record_type text not null,
  external_id text not null,
  source_url text,
  payload jsonb not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[a-f0-9]{64}$'),
  captured_at timestamptz not null default now(),
  normalized_at timestamptz,
  unique (batch_id, record_type, external_id, payload_sha256)
);

create table public.validation_issues (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.import_batches(id) on delete cascade,
  season_id uuid references public.seasons(id) on delete cascade,
  entity_type text,
  entity_external_id text,
  severity public.issue_severity not null,
  code text not null,
  message text not null,
  expected jsonb,
  actual jsonb,
  resolution text,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index clubs_federation_idx on public.clubs (federation_id);
create index seasons_competition_status_idx on public.seasons (competition_id, status);
create index matches_stage_status_idx on public.matches (stage_id, status);
create index matches_entries_idx on public.matches (home_entry_id, away_entry_id);
create index raw_import_pending_idx on public.raw_import_records (batch_id, normalized_at) where normalized_at is null;
create index validation_open_idx on public.validation_issues (batch_id, severity) where resolved_at is null;
create index external_refs_entity_idx on public.external_references (entity_type, entity_id);

create or replace function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

alter table public.federations enable row level security;
alter table public.media_assets enable row level security;
alter table public.stadiums enable row level security;
alter table public.clubs enable row level security;
alter table public.club_names enable row level security;
alter table public.club_badges enable row level security;
alter table public.state_teams enable row level security;
alter table public.people enable row level security;
alter table public.players enable row level security;
alter table public.coaches enable row level security;
alter table public.competitions enable row level security;
alter table public.seasons enable row level security;
alter table public.divisions enable row level security;
alter table public.regulation_versions enable row level security;
alter table public.stages enable row level security;
alter table public.groups enable row level security;
alter table public.rounds enable row level security;
alter table public.season_entries enable row level security;
alter table public.group_entries enable row level security;
alter table public.matches enable row level security;
alter table public.match_change_log enable row level security;
alter table public.qualification_rules enable row level security;
alter table public.award_types enable row level security;
alter table public.award_editions enable row level security;
alter table public.award_results enable row level security;
alter table public.records enable row level security;
alter table public.external_references enable row level security;
alter table public.import_batches enable row level security;
alter table public.raw_import_records enable row level security;
alter table public.validation_issues enable row level security;

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'federations','media_assets','stadiums','clubs','club_names','club_badges','state_teams',
    'people','players','coaches','competitions','seasons','divisions','regulation_versions','stages',
    'groups','rounds','season_entries','group_entries','matches','qualification_rules','award_types',
    'award_editions','award_results','records'
  ] loop
    execute format('create policy "published read" on public.%I for select to anon, authenticated using (true)', table_name);
    execute format('create policy "admin write" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', table_name);
  end loop;

  foreach table_name in array array[
    'match_change_log','external_references','import_batches','raw_import_records','validation_issues'
  ] loop
    execute format('create policy "admin access" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', table_name);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select on public.federations, public.media_assets, public.stadiums, public.clubs,
  public.club_names, public.club_badges, public.state_teams, public.people, public.players,
  public.coaches, public.competitions, public.seasons, public.divisions,
  public.regulation_versions, public.stages, public.groups, public.rounds,
  public.season_entries, public.group_entries, public.matches, public.qualification_rules,
  public.award_types, public.award_editions, public.award_results, public.records
to anon, authenticated;
grant insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-media', 'public-media', true, 5242880, array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict (id) do nothing;

create policy "public media admin upload"
on storage.objects for insert to authenticated
with check (bucket_id = 'public-media' and (select public.is_admin()));

create policy "public media admin update"
on storage.objects for update to authenticated
using (bucket_id = 'public-media' and (select public.is_admin()))
with check (bucket_id = 'public-media' and (select public.is_admin()));

create policy "public media admin delete"
on storage.objects for delete to authenticated
using (bucket_id = 'public-media' and (select public.is_admin()));
