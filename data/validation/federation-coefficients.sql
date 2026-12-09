begin;
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,3.1111,9,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='AC'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,2.8889,9,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='AC'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,5.0769,13,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='AL'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,4.7308,13,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='AL'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,6.2,10,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='AM'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,6,10,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='AM'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,3,8,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='AP'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,3.1111,9,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='AP'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,8.2727,22,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='BA'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,8.2955,22,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='BA'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,6.05,20,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='CE'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,6.35,20,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='CE'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,9.1818,11,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='DF'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,9.1818,11,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='DF'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,4.3077,13,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='ES'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,4.0769,13,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='ES'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,11.5769,26,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='GO'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,10.2733,33,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='GO'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,2,11,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='MA'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,2.0909,11,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='MA'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,15.5484,31,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='MG'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,17.2742,18,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='MG'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,7.5909,22,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='MT'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,7.6215,23,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='MT'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2027,7.6073,19,3,
              'federation-coefficient-v1','2027'
       from public.federations f
       where f.code='MT'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,6.35,20,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='PA'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,6.5,20,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='PA'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,2.4,10,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='PB'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,2.5,10,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='PB'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,8.5,26,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='PE'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,8.75,25,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='PE'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,4,13,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='PI'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,3.7143,14,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='PI'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,14.1538,26,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='PR'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,14.2569,25,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='PR'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,26.4737,38,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='RJ'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,29.583,26,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='RJ'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,8.25,12,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='RN'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,8.5,12,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='RN'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,6.4444,9,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='RO'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,6.2222,8,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='RO'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,5.5556,9,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='RR'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,5.9444,9,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='RR'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,8.3226,31,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='RS'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,8.4194,31,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='RS'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,8.5769,26,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='SC'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,8.3846,26,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='SC'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,4.2143,14,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='SE'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,4.3929,14,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='SE'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,30.2615,65,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='SP'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,30.1158,67,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='SP'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2027,32.7439,40,3,
              'federation-coefficient-v1','2027'
       from public.federations f
       where f.code='SP'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2025,6,9,1,
              'federation-coefficient-v1','2025'
       from public.federations f
       where f.code='TO'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
insert into public.federation_coefficient_history
       (federation_id,through_season_year,coefficient,representative_count,window_seasons,methodology_version,calculated_through_season)
       select f.id,2026,5.8889,9,2,
              'federation-coefficient-v1','2026'
       from public.federations f
       where f.code='TO'
       on conflict (federation_id,through_season_year,methodology_version) do update
       set coefficient=excluded.coefficient,
           representative_count=excluded.representative_count,
           window_seasons=excluded.window_seasons,
           calculated_through_season=excluded.calculated_through_season,
           created_at=now();
commit;