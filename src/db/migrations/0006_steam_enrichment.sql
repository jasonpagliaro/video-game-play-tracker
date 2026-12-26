-- Store evidence, retry state and explicit install choices independently.
alter table public.games
  add column store_attempted_at timestamptz,
  add column store_enriched_at timestamptz,
  add column install_override boolean;

-- Preserve pre-detection positive flags. False was also the default on import.
update public.games set install_override = true where installed;

-- Each paired PC reports the last complete snapshot for one Steam account.
-- The server alone may write it. No bearer key or local path is stored.
create table public.steam_installations (
  steam_account_id uuid primary key references public.steam_accounts(id) on delete cascade,
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  app_ids integer[] not null default '{}' check (cardinality(app_ids) <= 5000),
  scanned_at timestamptz,
  paired boolean generated always as (token_hash is not null) stored
);
alter table public.steam_installations enable row level security;
revoke all on public.steam_installations from public, authenticated;
do $$
begin
  if exists (select from pg_roles where rolname = 'anon') then
    revoke all on public.steam_installations from anon;
  end if;
end $$;
grant select (steam_account_id, app_ids, scanned_at, paired) on public.steam_installations to authenticated;
create policy installation_owner on public.steam_installations for select to authenticated
  using (exists (select 1 from public.steam_accounts a
    where a.id = steam_account_id and a.user_id = (select auth.uid())));

-- Never mix community main-story estimates with the player's saved hours.
alter table public.games
  add column main_story_hours double precision check (main_story_hours > 0 and main_story_hours <= 2000),
  add column main_story_source_id integer check (main_story_source_id > 0);
alter table public.steam_accounts
  add column duration_checked_at timestamptz,
  add column duration_attempted_at timestamptz;
