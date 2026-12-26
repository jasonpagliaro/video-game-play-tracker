import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import { refreshLibraryAchievements } from "../../src/lib/db/achievements";
import { getSteamCoverage } from "../../src/lib/db/installations";
import {
  applyCsvImport, applySteamLibraryImport, getFullGames, getGame, getGames, updateSettings,
} from "../../src/lib/db/repository";
import { buildSteamLibraryPreview } from "../../src/lib/steam/library";
import { runScheduledSteamRefresh } from "../../src/lib/steam/scheduler";

// Run with tsx against the same disposable, migrated DB as rotation-concurrency.ts.
async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  assert.equal(url.search, "");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const other = { id: randomUUID(), email: null };
  const steamid64 = "76561197960287930";
  const secondProfile = "76561197960287931";
  const games = (ids: number[]) => ids.map(appid => ({ appid, name: "Game " + appid, playtime_forever: 90 }));
  const sync = (ids: number[], profile = steamid64) => applySteamLibraryImport({
    user, decision: "review",
    library: buildSteamLibraryPreview({
      identifier: profile,
      account: { steamid64: profile, displayName: "Test", customProfileId: null, profileUrl: null },
      games: games(ids),
    }),
  });
  const board = () => db`select id, steam_app_id, status, current_rotation, coop_rotation, queue_rank, queue_locked,
      bedtime_rank, bedtime_impression, notes, priority_score, manual_backlog_slot, backlog_slot, inbox_pending,
      achievements_unlocked, achievements_total, achievement_percent
    from games where user_id = ${user.id} order by steam_app_id`;
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.STEAM_API_KEY;
  const calls: string[] = [];
  const progress = (profile: string, unlocked: number, total: number) => Response.json({
    playerstats: { steamID: profile, success: true, achievements: Array.from({ length: total }, (_, index) => ({
      apiname: "id" + index, achieved: index < unlocked ? 1 : 0,
    })) },
  });
  let reply: () => Response | Promise<Response> = () => progress(steamid64, 3, 4);
  const owned = [101, 102, 103];
  try {
    process.env.STEAM_API_KEY = "local-test-only";
    globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.pathname.includes("/GetOwnedGames/")) {
        return Response.json({ response: { game_count: owned.length, games: games(owned) } });
      }
      if (url.pathname.includes("/GetPlayerSummaries/")) {
        return Response.json({ response: { players: [{ steamid: steamid64, personaname: "Test" }] } });
      }
      if (!url.pathname.includes("/GetPlayerAchievements/")) return new Response(null, { status: 404 });
      const profile = url.searchParams.get("steamid");
      const appId = url.searchParams.get("appid");
      calls.push(profile + "/" + appId);
      if (profile === secondProfile) return progress(profile, 1, 4);
      return appId === "101" ? reply() : progress(steamid64, 0, 4);
    };

    await db`insert into auth.users(id) values (${user.id}), (${other.id})`;
    await updateSettings(user, { steamAutoSyncEnabled: false, autoQueueNewImports: false });
    await applyCsvImport({
      user, filename: "test.csv", decision: "review",
      csvText: "appid,title,achievements\n101,Game 101,1/4\n105,CSV only,2/4",
    });
    await sync([...owned, 104]);
    const [active] = await db`update games set current_rotation = true, status = 'in_progress',
      inbox_pending = false, notes = 'next step' where user_id = ${user.id} and steam_app_id = 101 returning id`;
    await db`update games set queue_rank = 7, queue_locked = true, bedtime_rank = 1, bedtime_impression = 'try again',
      manual_backlog_slot = true, backlog_slot = 'strategy', inbox_pending = false
      where user_id = ${user.id} and steam_app_id = 102`;
    await db`update games set sync_state = 'ignored' where user_id = ${user.id} and steam_app_id = 103`;
    const { syncRunId } = await sync(owned);
    assert.ok(syncRunId);
    const before = await board();
    const detail = () => getGame(user, active.id);
    const summary = async () => (await getGames(user)).find(game => game.id === active.id);
    assert.equal((await detail())?.achievementState, null);
    assert.equal((await summary())?.achievementPercent, 25);
    await refreshLibraryAchievements(other, syncRunId);
    assert.deepEqual(calls, []);
    const runs = await Promise.all([
      refreshLibraryAchievements(user, syncRunId), refreshLibraryAchievements(user, syncRunId),
    ]);
    assert.deepEqual(runs.map(run => run.checked).sort(), [0, 2]);
    assert.deepEqual(runs.map(run => run.synced).sort(), [0, 2]);
    // No calls for ignored (103), missing (104) or CSV-only (105) titles.
    assert.deepEqual(calls.sort(), [steamid64 + "/101", steamid64 + "/102"]);
    const success = await detail();
    assert.ok(success?.achievementSyncedAt && success.achievementAttemptedAt);
    assert.equal(success.achievementState, "ok");
    assert.equal(success.achievementsUnlocked, 3);
    assert.equal(success.achievementsTotal, 4);
    assert.equal(success.achievementPercent, 75);
    assert.equal((await summary())?.achievementPercent, 75);
    assert.equal((await getFullGames(user)).find(game => game.id === active.id)?.achievementsUnlocked, 3);
    const coverage = (await getSteamCoverage(user))?.stats;
    assert.equal(coverage?.achievementChecked, 2);
    assert.equal(coverage?.achievementSynced, 2);
    assert.ok(coverage.achievementLastSuccess);
    assert.equal((await getSteamCoverage(other))?.stats.achievementChecked, 0);
    await db.begin(async tx => {
      await tx`select set_config('request.jwt.claim.sub', ${other.id}, true)`;
      await tx`set local role authenticated`;
      assert.equal((await tx`select * from steam_achievements`).length, 0);
    });
    assert.equal((await getGames(user)).find(game => game.steamAppId === 102)?.achievementPercent, 0);
    assert.deepEqual(await board(), before);
    const [account] = await db`select id, last_achievement_sync_at from steam_accounts where user_id = ${user.id}`;
    assert.ok(account.last_achievement_sync_at);

    const age = async () => {
      await db`update steam_accounts set achievement_attempted_at = null where id = ${account.id}`;
      await db`update steam_achievements set attempted_at = clock_timestamp() - interval '100 days'
        where steam_account_id = ${account.id} and steam_app_id = 101`;
      calls.length = 0;
    };
    const preserve = async (state: "incomplete" | "private" | "retry" | "unavailable") => {
      assert.deepEqual(calls, [steamid64 + "/101"]);
      const game = await detail();
      assert.ok(game?.achievementAttemptedAt);
      assert.equal(game.achievementState, state);
      assert.deepEqual(game.achievementSyncedAt, success.achievementSyncedAt);
      assert.equal(game.achievementsUnlocked, 3);
      assert.equal(game.achievementsTotal, 4);
      assert.equal((await summary())?.achievementPercent, 75);
      assert.deepEqual(await board(), before);
    };
    for (const [state, response] of [
      ["incomplete", () => progress(steamid64, 3, 3)],
      ["incomplete", () => progress(steamid64, 2, 4)],
      ["unavailable", () => progress(steamid64, 0, 0)],
      ["private", () => Response.json({ playerstats: { success: false, error: "Profile is not public" } })],
    ] as const) {
      await age();
      reply = response;
      const run = await sync(owned);
      const result = await refreshLibraryAchievements(user, run.syncRunId);
      assert.equal(result.synced, 0);
      await preserve(state);
    }

    // A failed achievement request must not turn a manual ownership check into a failure.
    await age();
    reply = () => new Response(null, { status: 429 });
    const manual = await runScheduledSteamRefresh({ user, manual: true });
    assert.equal(manual.refreshedCount, 1);
    await preserve("retry");

    // A newer successful library write supersedes in-flight results.
    await age();
    reply = async () => {
      await sync(owned);
      return progress(steamid64, 4, 4);
    };
    const slow = await sync(owned);
    assert.equal((await refreshLibraryAchievements(user, slow.syncRunId)).synced, 0);
    await preserve("retry");

    // The same app can be owned by two Steam profiles linked to one user.
    calls.length = 0;
    const switched = await sync([101], secondProfile);
    assert.equal((await detail())?.achievementState, null);
    assert.equal((await summary())?.achievementPercent, 25);
    await refreshLibraryAchievements(user, switched.syncRunId);
    assert.deepEqual(calls, [secondProfile + "/101"]);
    assert.equal((await detail())?.achievementsUnlocked, 1);
    await sync(owned);
    assert.equal((await summary())?.achievementPercent, 75);
    assert.deepEqual(await board(), before);

    // A stronger CSV import remains visible even when Steam has a previous reading.
    await db`update games set achievements_unlocked=4, achievement_percent=100 where id=${active.id}`;
    await age();
    reply = () => progress(steamid64, 3, 4);
    const fresh = await sync(owned);
    assert.equal((await refreshLibraryAchievements(user, fresh.syncRunId)).synced, 0);
    assert.equal((await detail())?.achievementState, "incomplete");
    assert.equal((await detail())?.achievementSyncedAt, null);
    assert.equal((await summary())?.achievementPercent, 100);
    console.log("Steam achievement freshness, profile isolation, manual sync and progress preservation passed.");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.STEAM_API_KEY;
    else process.env.STEAM_API_KEY = originalKey;
    await db`delete from auth.users where id in (${user.id}, ${other.id})`;
    await db.end();
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
