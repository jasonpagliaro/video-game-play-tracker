-- Existing libraries start reviewed. Only new import rows opt into the inbox.
alter table public.games
  add column coop_rotation boolean not null default false,
  add column resume_note text,
  add column inbox_pending boolean not null default false,
  add column activity_pending boolean not null default false,
  add constraint games_one_rotation check (
    not coop_rotation or (not current_rotation and queue_rank is null)
  );

-- Keep at most one reversal per owner. No playtime or free text is required.
create table public.board_undo (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token uuid not null,
  expires_at timestamptz not null,
  changes jsonb not null
);
alter table public.board_undo enable row level security;
create policy board_undo_owner on public.board_undo for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.board_undo from public;
grant select, insert, update, delete on public.board_undo to authenticated;
