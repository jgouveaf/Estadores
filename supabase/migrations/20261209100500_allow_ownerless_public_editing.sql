-- This project is intentionally operated without application accounts.
-- The owner accepted that anyone who discovers the public URL can write.

drop policy if exists "public result override write" on public.match_result_overrides;
create policy "public result override write" on public.match_result_overrides
for all to anon, authenticated using (true) with check (true);

drop policy if exists "public managed phase write" on public.managed_phases;
create policy "public managed phase write" on public.managed_phases
for all to anon, authenticated using (true) with check (true);

drop policy if exists "public result log insert" on public.match_result_override_log;
create policy "public result log insert" on public.match_result_override_log
for insert to anon, authenticated with check (true);

grant insert, update, delete on public.match_result_overrides, public.managed_phases
to anon, authenticated;
grant insert on public.match_result_override_log to anon, authenticated;
grant usage, select on sequence public.match_result_override_log_id_seq to anon, authenticated;
grant execute on function public.audit_match_result_override() to anon, authenticated;
