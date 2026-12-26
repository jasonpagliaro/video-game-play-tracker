import { and, eq, inArray, sql } from "drizzle-orm";
import { games, steamAccounts, steamAchievements } from "@/db/schema";
import type { Game } from "@/lib/backlog/types";
import { getSteamApiKey, isDatabaseConfigured } from "@/lib/env";
import { coversImport, planAchievements } from "@/lib/steam/achievement-plan";
import { fetchAchievements } from "@/lib/steam/achievements";
import { type AppUser, withUserDb } from "./client";

type Tx = Parameters<Parameters<typeof withUserDb>[1]>[0];
type GameRow = Pick<typeof games.$inferSelect, "steamid64Owner" | "steamAppId" |
  "achievementsUnlocked" | "achievementsTotal" | "achievementPercent">;
type Evidence = Pick<Game, "achievementState" | "achievementSyncedAt" | "achievementAttemptedAt"> &
  Partial<Pick<Game, "achievementsUnlocked" | "achievementsTotal" | "achievementPercent">>;

export async function achievementLookup(tx: Tx, userId: string, game?: GameRow) {
  const rows = await tx.select({ owner: steamAccounts.steamid64, stats: steamAchievements })
    .from(steamAchievements)
    .innerJoin(steamAccounts, eq(steamAccounts.id, steamAchievements.steamAccountId))
    .where(and(eq(steamAccounts.userId, userId),
      game?.steamAppId ? eq(steamAchievements.steamAppId, game.steamAppId) : undefined));
  const lookup = new Map(rows.map(({ owner, stats }) => [owner + "/" + stats.steamAppId, stats]));
  return (row: GameRow): Evidence => {
    const stats = row.steamid64Owner && row.steamAppId ?
      lookup.get(row.steamid64Owner + "/" + row.steamAppId) : undefined;
    const dates = { achievementAttemptedAt: stats?.attemptedAt ?? null,
      achievementState: stats?.state ?? null, achievementSyncedAt: stats?.syncedAt ?? null };
    if (stats?.unlocked == null || !stats.total) return dates;
    if (!coversImport(row, stats.unlocked, stats.total)) {
      return { ...dates, achievementState: stats.state === "ok" ? "incomplete" : stats.state,
        achievementSyncedAt: null };
    }
    return { ...dates, achievementsUnlocked: stats.unlocked, achievementsTotal: stats.total,
      achievementPercent: Math.round(stats.unlocked * 100 / stats.total) };
  };
}

const imported = {
  achievementsUnlocked: games.achievementsUnlocked, achievementsTotal: games.achievementsTotal,
  achievementPercent: games.achievementPercent,
};

function currentLibrary(userId: string, steamid64: string, runId: string) {
  return and(eq(games.userId, userId), eq(games.steamid64Owner, steamid64),
    eq(games.syncState, "synced"), sql`${games.steamAppId} > 0`,
    sql`${games.lastSeenInSyncAt} = (select completed_at from public.sync_runs where id = ${runId})`);
}

async function claimBatch(user: AppUser, runId: string) {
  return withUserDb(user, async tx => {
    const [account] = await tx.execute<{ id: string; steamid64: string; claim: string }>(sql`
      update public.steam_accounts a set achievement_attempted_at = clock_timestamp()
      from public.sync_runs s
      where s.id = ${runId} and s.steam_account_id = a.id and s.user_id = ${user.id}
        and a.user_id = ${user.id} and s.sync_type = 'library' and s.status = 'success'
        and s.completed_at = a.last_library_sync_at and a.sync_enabled and a.steamid64 is not null
        and (a.achievement_attempted_at is null or a.achievement_attempted_at < now() - interval '5 minutes')
      returning a.id, a.steamid64, a.achievement_attempted_at::text as claim`);
    if (!account) return null;
    const rows = await tx.select({
      appId: sql<number>`${games.steamAppId}`,
      current: sql<boolean>`${games.currentRotation} or ${games.coopRotation}`,
      minutes: games.playtimeMinutes, lastPlayed: games.lastPlayed, rank: games.queueRank,
      attemptedAt: steamAchievements.attemptedAt, state: steamAchievements.state,
      previousMinutes: steamAchievements.playedMinutes, previousPlayed: steamAchievements.lastPlayed,
    }).from(games).leftJoin(steamAchievements, and(eq(steamAchievements.steamAccountId, account.id),
      eq(steamAchievements.steamAppId, games.steamAppId)))
      .where(currentLibrary(user.id, account.steamid64, runId));
    return { account, batch: planAchievements(rows, new Date()) };
  });
}

const empty = { checked: 0, synced: 0 };

export async function refreshLibraryAchievements(user: AppUser, runId: string | null) {
  if (!runId || !isDatabaseConfigured() || !getSteamApiKey()) return empty;
  try {
    const plan = await claimBatch(user, runId);
    if (!plan?.batch.length) return empty;
    const { account, batch } = plan;
    // No transaction or row locks while waiting for Steam.
    const results = await fetchAchievements(account.steamid64, batch.map(game => game.appId));
    if (!results.size) return empty;
    return await withUserDb(user, async tx => {
      const [valid] = await tx.execute(sql`
        select a.id from public.steam_accounts a join public.sync_runs s on s.steam_account_id = a.id
        where a.id = ${account.id} and a.steamid64 = ${account.steamid64} and a.user_id = ${user.id}
          and a.sync_enabled and a.achievement_attempted_at = ${account.claim}::timestamptz
          and s.id = ${runId} and s.completed_at = a.last_library_sync_at for update of a`);
      if (!valid) return empty;
      // A profile switch, CSV import or newer sync may have happened during the requests.
      const current = await tx.select({ ...imported, appId: games.steamAppId,
        unlocked: steamAchievements.unlocked, total: steamAchievements.total,
      }).from(games).leftJoin(steamAchievements, and(eq(steamAchievements.steamAccountId, account.id),
        eq(steamAchievements.steamAppId, games.steamAppId)))
        .where(and(currentLibrary(user.id, account.steamid64, runId), inArray(games.steamAppId, [...results.keys()])));
      const now = new Date();
      const updates: (typeof steamAchievements.$inferInsert)[] = [];
      for (const game of current) {
        const result = game.appId && results.get(game.appId);
        const source = batch.find(row => row.appId === game.appId);
        if (!source || !result) continue;
        const accepted = result.state === "ok" && result.total >= (game.total ?? 0) &&
          result.unlocked >= (game.unlocked ?? 0) && coversImport(game, result.unlocked, result.total);
        updates.push({
          steamAccountId: account.id, steamAppId: source.appId,
          attemptedAt: now, playedMinutes: source.minutes, lastPlayed: source.lastPlayed,
          state: accepted ? "ok" : result.state === "ok" ? "incomplete" : result.state,
          syncedAt: accepted ? now : null, unlocked: accepted ? result.unlocked : null,
          total: accepted ? result.total : null,
        });
      }
      if (!updates.length) return empty;
      await tx.insert(steamAchievements).values(updates).onConflictDoUpdate({
        target: [steamAchievements.steamAccountId, steamAchievements.steamAppId],
        set: {
          attemptedAt: now, state: sql`excluded.state`, playedMinutes: sql`excluded.played_minutes`,
          lastPlayed: sql`excluded.last_played`,
          syncedAt: sql`coalesce(excluded.synced_at, steam_achievements.synced_at)`,
          unlocked: sql`coalesce(excluded.unlocked, steam_achievements.unlocked)`,
          total: sql`coalesce(excluded.total, steam_achievements.total)`,
        },
      });
      const synced = updates.filter(row => row.state === "ok").length;
      if (synced) await tx.update(steamAccounts).set({ lastAchievementSyncAt: now })
        .where(and(eq(steamAccounts.id, account.id), eq(steamAccounts.userId, user.id)));
      return { checked: updates.length, synced };
    });
  } catch {
    // Do not log credentials or Steam responses, or mark a committed library import as failed.
    console.warn("Steam achievement refresh skipped. The next library refresh will retry.");
    return empty;
  }
}
