import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { games } from "@/db/schema";
import { bedtimeMoves, type BedtimeRequest } from "@/lib/backlog/bedtime";
import { isPlayableStatus } from "@/lib/backlog/queue";
import { isRotationSkipActive } from "@/lib/backlog/rotation-fill";
import { fetchMacPlatforms, MAC_LOOKUP_LIMIT } from "@/lib/steam/store-browse";
import { type AppUser, withUserDb } from "./client";
import { withBoardChange } from "./repository";

const stale = "Bedtime changed elsewhere. Refresh and try again.";

export async function applyBedtimeEdit(user: AppUser, edit: BedtimeRequest) {
  const where = and(eq(games.userId, user.id), eq(games.id, edit.gameId));
  if (edit.command === "impression") {
    // Keep private notes out of undo history, as with resume notes.
    return withUserDb(user, async tx => {
      const [saved] = await tx.update(games).set({ bedtimeImpression: edit.impression?.trim() || null })
        .where(and(where, eq(games.bedtimeRank, edit.expectedRank!),
          sql`${games.bedtimeImpression} is not distinct from ${edit.previousImpression}`))
        .returning({ id: games.id });
      if (!saved) throw new Error(stale);
      return null;
    });
  }
  return withBoardChange(user, async tx => {
    if (edit.command === "add") {
      // Every pick must still be available. A stale pick cancels the whole
      // selection so the player can review it and Undo stays a single step.
      const ids = [edit.gameId, ...(edit.alsoAdd ?? [])];
      const selected = await tx.select({
        rank: games.bedtimeRank, macSupported: games.macSupported, status: games.status,
        parkedForLater: games.parkedForLater, syncState: games.syncState,
        currentRotation: games.currentRotation, coopRotation: games.coopRotation,
        rotationSkipUntil: games.rotationSkipUntil, deferUntilGameId: games.deferUntilGameId,
      }).from(games).where(and(eq(games.userId, user.id), inArray(games.id, ids))).for("update");
      if (edit.expectedRank !== null || selected.length !== ids.length || selected.some(game => game.rank != null)) {
        throw new Error(stale);
      }
      if (edit.suggested && selected.some(game => !game.macSupported || game.currentRotation || game.coopRotation ||
          game.syncState === "missing_from_latest_sync" || !isPlayableStatus(game) || isRotationSkipActive(game))) {
        throw new Error("A suggestion changed. Refresh to get new picks.");
      }
      const added = await tx.execute(sql`
        update public.games g set bedtime_rank =
          coalesce((select max(bedtime_rank) from public.games where user_id = ${user.id}), 0) + pick.ord::integer
        from jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb) with ordinality as pick(id, ord)
        where g.user_id = ${user.id} and g.id = pick.id::uuid and g.bedtime_rank is null
        returning g.id
      `);
      if (added.length !== ids.length) throw new Error(stale);
      return;
    }
    const [game] = await tx.select({ rank: games.bedtimeRank, tried: games.bedtimeTried })
      .from(games).where(where).for("update");
    if (!game || game.rank !== edit.expectedRank) throw new Error(stale);
    if (edit.command === "tried") {
      if (game.tried !== edit.previousTried) throw new Error(stale);
      await tx.update(games).set({ bedtimeTried: edit.tried }).where(where);
      return;
    }
    if (edit.command === "remove") {
      await tx.update(games).set({ bedtimeRank: null }).where(where);
      return;
    }
    const rows = await tx.select({ id: games.id, bedtimeRank: games.bedtimeRank })
      .from(games).where(and(eq(games.userId, user.id), sql`${games.bedtimeRank} is not null`))
      .orderBy(asc(games.bedtimeRank));

    const changed = bedtimeMoves(rows.map(row => ({ ...row, bedtimeRank: row.bedtimeRank! })), edit);
    if (!changed.length) return;
    const changes = sql`jsonb_to_recordset(${JSON.stringify(changed)}::jsonb) as c(id uuid, rank integer)`;
    await tx.execute(sql`update public.games g set bedtime_rank = null from ${changes}
      where g.user_id = ${user.id} and g.id = c.id`);
    await tx.execute(sql`update public.games g set bedtime_rank = c.rank from ${changes}
      where g.user_id = ${user.id} and g.id = c.id`);
  });
}

// First Bedtime visit can prefill the platform filter without waiting for
// the daily enrichment cycle. Claim a bounded batch before contacting Steam.
export async function fillMissingMacSupport(user: AppUser) {
  const candidates = await withUserDb(user, async tx => tx.execute<{ appid: number }>(sql`
    with batch as (
      select id from public.games where user_id = ${user.id} and steam_app_id > 0
        and mac_supported is null and (mac_checked_at is null or mac_checked_at < now() - interval '1 day')
      order by bedtime_rank nulls last, queue_rank nulls last, id limit ${MAC_LOOKUP_LIMIT}
      for update skip locked
    )
    update public.games g set mac_checked_at = now() from batch
      where g.user_id = ${user.id} and g.id = batch.id returning g.steam_app_id as appid
  `));
  if (!candidates.length) return { listings: [], more: false };
  const found = await fetchMacPlatforms(candidates.map(row => row.appid));
  if (!found.size) return { listings: [], more: false };
  const evidence = Array.from(found, ([appid, listed]) => ({ appid, listed }));
  await withUserDb(user, async tx => {
    await tx.execute(sql`update public.games g set mac_supported = m.listed
      from jsonb_to_recordset(${JSON.stringify(evidence)}::jsonb) as m(appid integer, listed boolean)
      where g.user_id = ${user.id} and g.steam_app_id = m.appid and g.mac_supported is null`);
  });
  return { listings: evidence, more: candidates.length === MAC_LOOKUP_LIMIT };
}
