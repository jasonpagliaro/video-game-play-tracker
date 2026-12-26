import { sql } from "drizzle-orm";

import { DEFAULT_ACTIVE_ROTATION_COUNT } from "@/lib/backlog/constants";
import { type AppUser, withUserDb } from "./client";

type Tx = Parameters<Parameters<ReturnType<typeof import("./client").getDb>["transaction"]>[0]>[0];

// Never take column names from the client or the stored JSON. In particular,
// notes, playtime, Steam metadata and updated_at are outside a board edit.
const fields = [
  "backlog_slot", "completion_type", "manual_backlog_slot", "manual_completion_type",
  "personal_interest", "priority_score", "sync_state", "install_override",
  "queue_rank", "queue_locked", "current_rotation", "coop_rotation",
  "bedtime_rank", "bedtime_tried", "defer_until_game_id",
  "rotation_skip_count", "rotation_skip_until", "rotation_last_skipped_at",
  "parked_for_later", "reassess_after", "status", "installed", "date_started",
  "date_completed", "date_dnf", "dnf_reason", "inbox_pending", "activity_pending",
];
const state = sql`jsonb_build_object(${sql.join(
  fields.map((field) => sql`${field}::text, g.${sql.identifier(field)}`), sql`, `,
)})`;

/** The caller holds the user's rotation lock for this entire transaction. */
export async function recordBoardChange(
  tx: Tx,
  userId: string,
  work: () => Promise<void>,
  checkInId?: string,
): Promise<string | null> {
  // Keep the before-image local to the transaction, including on pooled
  // connections. Only the changed keys persist or travel over the network.
  await tx.execute(sql`
    select octet_length(set_config('tracker.board_before',
      coalesce(jsonb_object_agg(g.id, ${state}), '{}'::jsonb)::text, true))
    from public.games g where g.user_id = ${userId}
  `);
  await work();
  const [saved] = await tx.execute<{ token: string }>(sql`
    with prior as (
      select key::uuid as id, value as previous
      from jsonb_each(current_setting('tracker.board_before')::jsonb)
    ), changed as materialized (
      select g.id, p.previous, ${state} as current_values
      from public.games g join prior p on p.id = g.id
      where g.user_id = ${userId} and p.previous <> ${state}
    ), diff as (
      select c.id,
        jsonb_object_agg(k, c.previous -> k) as old_values,
        jsonb_object_agg(k, v) as new_values
      from changed c cross join lateral jsonb_each(c.current_values) as entry(k, v)
      where c.previous -> k is distinct from v
      group by c.id
    )
    insert into public.board_undo (user_id, token, expires_at, changes, check_in_id)
    select ${userId}, gen_random_uuid(), clock_timestamp() + interval '30 seconds',
      coalesce(jsonb_agg(to_jsonb(diff)), '[]'::jsonb), ${checkInId ?? null}::uuid
    from diff having count(*) > 0 or ${!!checkInId}::boolean
    on conflict (user_id) do update set
      token = excluded.token, expires_at = excluded.expires_at, changes = excluded.changes,
      check_in_id = excluded.check_in_id
    returning token
  `);
  return saved?.token ?? null;
}

const expired = "Undo expired or a newer change replaced it.";
const stale = "The board changed since that action. Undo would overwrite a newer change.";

export async function undoBoardChange(user: AppUser, token: string): Promise<void> {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(token)) throw new Error(expired);
  await withUserDb(user, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"video_game_play_tracker_rotation_" + user.id})::bigint)`);
    const [ticket] = await tx.execute<{ check_in_id: string | null; journal_only: boolean }>(sql`
      select check_in_id, changes = '[]'::jsonb as journal_only from public.board_undo
      where user_id = ${user.id} and token = ${token} and expires_at > clock_timestamp()
      for update
    `);
    if (!ticket) throw new Error(expired);

    if (ticket.check_in_id) {
      // The linked milestone cascades with this entry. A failed board
      // conflict check below rolls the deletion back in the same transaction.
      const [removed] = await tx.execute(sql`
        delete from public.check_ins c
        where c.user_id = ${user.id} and c.id = ${ticket.check_in_id}
          and not exists (
            select 1 from public.check_ins newer
            where newer.user_id = c.user_id and newer.game_id = c.game_id
              and (newer.checkin_date, newer.id) > (c.checkin_date, c.id)
          )
          and not exists (
            select 1 from public.milestones m where m.check_in_id = c.id and m.updated_at <> m.created_at
          )
        returning c.id
      `);
      if (!removed) throw new Error(stale);
      if (ticket.journal_only) {
        await tx.execute(sql`delete from public.board_undo where user_id = ${user.id} and token = ${token}`);
        return;
      }
    }

    const delta = sql`(
      select d.* from public.board_undo u
      cross join lateral jsonb_to_recordset(u.changes) as d(id uuid, old_values jsonb, new_values jsonb)
      where u.user_id = ${user.id} and u.token = ${token}
    )`;
    // Recheck every touched game under row locks. Construct the final states
    // from today's rows and only the fields this operation actually changed.
    const [check] = await tx.execute<{ valid: boolean; columns: string[] }>(sql`
      with edits as materialized ${delta}, locked as materialized (
        select d.*, ${state} as live
        from edits d join public.games g on g.id = d.id and g.user_id = ${user.id}
        for update of g
      ), proposed as (
        select l.*, r.queue_rank, r.bedtime_rank, r.defer_until_game_id, r.current_rotation, r.coop_rotation, r.status, r.sync_state
        from locked l cross join lateral jsonb_populate_record(null::public.games, l.live || l.old_values) r
      )
      select (
        (select count(*) from proposed) = (select count(*) from edits)
        and not exists (
          select 1 from proposed p
          where not (p.live @> p.new_values)
            or (p.old_values ? 'queue_rank' and not (p.old_values ? 'queue_locked')
              and (p.live ->> 'queue_locked')::boolean)
            or (p.current_rotation::int + p.coop_rotation::int + (p.queue_rank is not null)::int) > 1
            or ((p.current_rotation or p.coop_rotation or p.queue_rank is not null)
              and (p.sync_state = 'ignored' or p.status in ('parked','completed','done_for_now','dnf','wont_complete')))
        )
        and not exists (
          select 1 from proposed p join public.games g on g.queue_rank = p.queue_rank
          where g.user_id = ${user.id} and g.id not in (select id from edits)
        )
        and not exists (
          select 1 from proposed p join public.games g on g.bedtime_rank = p.bedtime_rank
          where g.user_id = ${user.id} and g.id not in (select id from edits)
        )
        and not exists (
          select 1 from proposed p
          left join public.games g on g.id = p.defer_until_game_id and g.user_id = ${user.id}
          left join proposed other on other.id = g.id
          where p.old_values ? 'defer_until_game_id' and p.defer_until_game_id is not null
            and (g.id is null or coalesce(other.status, g.status) = 'completed')
        )
        and (select count(*) from public.games g where g.user_id = ${user.id}
               and g.current_rotation and g.id not in (select id from edits))
          + (select count(*) from proposed where current_rotation)
          <= coalesce((select max_active_rotation_count from public.app_settings where user_id = ${user.id}),
                      ${DEFAULT_ACTIVE_ROTATION_COUNT})
      ) as valid,
      (select jsonb_agg(distinct field) from edits, lateral jsonb_object_keys(old_values) as k(field)) as columns
    `);
    const changed = fields.filter((field) => check.columns?.includes(field));
    if (!check.valid || !changed.length) throw new Error(stale);

    if (changed.includes("bedtime_rank")) {
      await tx.execute(sql`
        update public.games g set bedtime_rank = null
        from ${delta} d where g.user_id = ${user.id} and g.id = d.id and d.old_values ? 'bedtime_rank'
      `);
    }

    // Immediate unique ranks and the rotation limit require freeing outgoing
    // positions before restoring incoming ones, even for a two-game swap.
    if (changed.includes("queue_rank") || changed.includes("current_rotation") || changed.includes("coop_rotation")) {
      await tx.execute(sql`
        update public.games g set
          queue_rank = case when d.old_values ? 'queue_rank' then null else g.queue_rank end,
          current_rotation = g.current_rotation and not (d.old_values ? 'current_rotation'),
          coop_rotation = g.coop_rotation and not (d.old_values ? 'coop_rotation')
        from ${delta} d where g.user_id = ${user.id} and g.id = d.id
          and d.old_values ?| array['queue_rank','current_rotation','coop_rotation']
      `);
    }
    const names = sql.join(changed.map((name) => sql.identifier(name)), sql`, `);
    const restored = sql.join(changed.map((name) => sql`r.${sql.identifier(name)}`), sql`, `);
    await tx.execute(sql`
      update public.games g set (${names}) = (
        select ${restored} from jsonb_populate_record(g, d.old_values) r
      )
      from ${delta} d where g.user_id = ${user.id} and g.id = d.id
    `);
    if (changed.includes("status")) {
      await tx.execute(sql`
        insert into public.status_history(user_id, game_id, previous_status, new_status, notes)
        select ${user.id}, d.id, (d.new_values ->> 'status')::public.game_status,
          (d.old_values ->> 'status')::public.game_status, 'Undid board change'
        from ${delta} d where d.old_values ? 'status'
      `);
    }
    await tx.execute(sql`delete from public.board_undo where user_id = ${user.id} and token = ${token}`);
  });
}
