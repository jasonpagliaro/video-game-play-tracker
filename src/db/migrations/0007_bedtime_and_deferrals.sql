-- Independent optional list. No edits to existing ranks or rotations.
alter table public.games
  add column bedtime_rank integer,
  add column bedtime_tried boolean not null default false,
  add column bedtime_impression text,
  add column mac_supported boolean,
  add column mac_checked_at timestamptz,
  add column defer_until_game_id uuid,
  add constraint games_bedtime_rank_positive check (bedtime_rank > 0),
  add constraint games_bedtime_note_length check (length(bedtime_impression) <= 280),
  add constraint games_one_deferral check (defer_until_game_id is null or
    (defer_until_game_id <> id and rotation_skip_until is null)),
  add constraint games_owner_id_uq unique (user_id, id),
  add constraint games_defer_owner_fk foreign key (user_id, defer_until_game_id)
    references public.games (user_id, id) on delete set null (defer_until_game_id);

create unique index games_user_bedtime_rank_uq on public.games(user_id, bedtime_rank)
  where bedtime_rank is not null;
create index games_user_dependency_idx on public.games(user_id, defer_until_game_id)
  where defer_until_game_id is not null;

-- A completion is an event. Catch status changes from every editor in the
-- same transaction, so board Undo can also restore released dependencies.
create function public.release_completed_deferrals() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.games set defer_until_game_id = null
    where user_id = new.user_id and defer_until_game_id = new.id;
  return new;
end;
$$;
revoke execute on function public.release_completed_deferrals() from public;
create trigger games_release_completed_deferrals after update of status on public.games
  for each row when (old.status is distinct from new.status and new.status = 'completed')
  execute function public.release_completed_deferrals();
