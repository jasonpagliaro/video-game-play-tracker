-- Independent refresh claims keep optional Steam stats outside the library transaction.
alter table public.steam_accounts add column achievement_attempted_at timestamptz;

create table public.steam_achievements (
  steam_account_id uuid not null references public.steam_accounts(id) on delete cascade,
  steam_app_id integer not null check (steam_app_id > 0),
  attempted_at timestamptz not null,
  synced_at timestamptz,
  state text not null check (state in ('ok', 'retry', 'private', 'unavailable', 'incomplete')),
  unlocked integer,
  total integer,
  played_minutes integer not null check (played_minutes >= 0),
  last_played timestamptz,
  primary key (steam_account_id, steam_app_id),
  check ((synced_at is null and unlocked is null and total is null and state <> 'ok')
      or (synced_at is not null and unlocked is not null and total is not null
          and total > 0 and unlocked between 0 and total))
);

alter table public.steam_achievements enable row level security;
revoke all on public.steam_achievements from public, authenticated;
do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on public.steam_achievements from anon;
  end if;
end $$;
grant select, insert, update on public.steam_achievements to authenticated;
create policy achievement_owner on public.steam_achievements for all to authenticated
  using (exists (select 1 from public.steam_accounts a
    where a.id = steam_account_id and a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.steam_accounts a
    where a.id = steam_account_id and a.user_id = (select auth.uid())));
