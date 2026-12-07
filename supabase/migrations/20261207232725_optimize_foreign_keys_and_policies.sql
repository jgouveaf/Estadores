-- Add a covering index for every public foreign key that does not already
-- have one. This keeps deletes/updates of parent rows and importer joins from
-- degrading as historical data grows.
do $$
declare
  fk record;
  column_list text;
  index_name text;
begin
  for fk in
    select c.oid, c.conname, c.conrelid, c.conkey, n.nspname, t.relname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where c.contype = 'f'
      and n.nspname = 'public'
      and not exists (
        select 1
        from pg_index i
        where i.indrelid = c.conrelid
          and i.indisvalid
          and (i.indkey::smallint[])[0:cardinality(c.conkey) - 1] = c.conkey
      )
  loop
    select string_agg(quote_ident(a.attname), ', ' order by key_position)
      into column_list
    from unnest(fk.conkey) with ordinality as keys(attnum, key_position)
    join pg_attribute a on a.attrelid = fk.conrelid and a.attnum = keys.attnum;

    index_name := left('idx_' || fk.relname || '_' || md5(fk.conname), 63);
    execute format(
      'create index if not exists %I on %I.%I (%s)',
      index_name, fk.nspname, fk.relname, column_list
    );
  end loop;
end $$;

-- The initial FOR ALL policy also participated in SELECT, duplicating the
-- public read policy for authenticated administrators. Split writes by action.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'federations','media_assets','stadiums','clubs','club_names','club_badges','state_teams',
    'people','players','coaches','competitions','seasons','divisions','regulation_versions','stages',
    'groups','rounds','season_entries','group_entries','matches','qualification_rules','award_types',
    'award_editions','award_results','records'
  ] loop
    execute format('drop policy if exists "admin write" on public.%I', table_name);
    execute format(
      'create policy "admin insert" on public.%I for insert to authenticated with check ((select public.is_admin()))',
      table_name
    );
    execute format(
      'create policy "admin update" on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))',
      table_name
    );
    execute format(
      'create policy "admin delete" on public.%I for delete to authenticated using ((select public.is_admin()))',
      table_name
    );
  end loop;
end $$;
