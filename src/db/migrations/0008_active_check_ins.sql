-- Unrated sessions stay unrated. Keep the existing 1..5 constraints.
alter table public.check_ins
  alter column fun_rating drop not null,
  alter column friction_rating drop not null,
  alter column desire_to_continue_rating drop not null,
  add column playtime_minutes integer check (playtime_minutes >= 0),
  add constraint check_ins_owner_game_id_uq unique (user_id, game_id, id);

create index check_ins_recent_idx on public.check_ins (user_id, game_id, checkin_date desc, id desc);

-- One optional manual milestone belongs to the same player and title.
-- Undo removes that milestone with its check-in, leaving standalone ones alone.
alter table public.milestones
  add column check_in_id uuid unique,
  add constraint milestones_check_in_fk foreign key (user_id, game_id, check_in_id)
    references public.check_ins (user_id, game_id, id) on delete cascade;

-- Short-lived ticket. No journal text or ratings in the undo payload.
alter table public.board_undo add column check_in_id uuid;
