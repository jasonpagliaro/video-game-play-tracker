import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import {
  applyCsvImport, applyRotationCommand, applySteamLibraryImport, getDueSteamAutoRefreshAccounts, getKnownSteamAppIds,
  getSettings, getSteamSyncStatus, SteamRefreshSuperseded, updateSettings,
} from "../../src/lib/db/repository";
import { buildSteamLibraryPreview } from "../../src/lib/steam/library";
import { runScheduledSteamRefresh } from "../../src/lib/steam/scheduler";

// Run with tsx against the same disposable, migrated DB as rotation-concurrency.ts.
async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const steamid64 = "76561197960287930";
  const library = (count: number) => buildSteamLibraryPreview({
    identifier: steamid64,
    account: { steamid64, displayName: "Test", customProfileId: null, profileUrl: null },
    games: Array.from({ length: count }, (_, i) => ({ appid: i + 1, name: "Test " + i, playtime_forever: count })),
  });
  try {
    await db`insert into auth.users(id) values (${user.id})`;
    await updateSettings(user, { autoQueueNewImports: true });
    const settings = await getSettings(user);
    const first = await applySteamLibraryImport({ user, library: library(677), decision: "review" });
    assert.equal(first.addedCount, 677);
    await db`update games set inbox_pending = false where user_id = ${user.id} and steam_app_id < 677`;
    await db`update games set tags = '["Puzzle"]'::jsonb, protondb_tier = 'gold', notes = 'next step',
      manual_backlog_slot = true, backlog_slot = 'strategy', queue_rank = 10, queue_locked = true
      where user_id = ${user.id} and steam_app_id = 1`;
    await db`update games set sync_state = 'ignored' where user_id = ${user.id} and steam_app_id = 2`;
    await db`update games set current_rotation = true, status = 'in_progress'
      where user_id = ${user.id} and steam_app_id = 3`;
    assert.equal((await getDueSteamAutoRefreshAccounts({ user })).dueAccounts.length, 0);
    const { dueAccounts: [account] } = await getDueSteamAutoRefreshAccounts({ user, manual: true });
    assert.ok(account);
    const refresh = { account, manual: true };
    const request = { user, library: library(678), decision: "queue" as const, refresh };
    const result = await applySteamLibraryImport(request);
    assert.equal(result.addedCount, 1);
    assert.equal(result.updatedCount, 677);
    assert.equal(result.queuedCount, 1);
    assert.equal((await getKnownSteamAppIds(user)).size, 678);
    await assert.rejects(applySteamLibraryImport(request), SteamRefreshSuperseded);
    await assert.rejects(applySteamLibraryImport({ ...request, library: library(0) }), /no usable games/);
    assert.equal((await getSteamSyncStatus(user, settings))?.addedCount, 1);
    const rows = await db`select * from games where user_id = ${user.id} order by steam_app_id`;
    assert.equal(rows.length, 678);
    assert.equal(rows.filter((row) => row.queue_rank != null).length, 2);
    assert.deepEqual(rows.filter((row) => row.inbox_pending).map((row) => row.steam_app_id), [677, 678]);
    assert.equal(rows.filter((row) => row.activity_pending).length, 0);
    assert.equal(rows[0].playtime_minutes, 678);
    assert.equal(rows[0].backlog_slot, "strategy");
    assert.equal(rows[0].queue_locked, true);
    assert.equal(rows[0].protondb_tier, "gold");
    assert.equal(rows[0].notes, "next step");
    assert.deepEqual(rows[0].tags, ["Puzzle"]);
    assert.equal(rows[1].sync_state, "ignored");
    assert.equal(rows[2].current_rotation, true);
    assert.equal(rows[2].status, "in_progress");
    const retry = await applySteamLibraryImport({ user, library: library(678), decision: "queue" });
    assert.equal(retry.addedCount, 0);
    assert.equal(retry.queuedCount, 0);
    const future = new Date(Date.now() + 48 * 3_600_000);
    const due = await getDueSteamAutoRefreshAccounts({ user, now: future });
    assert.equal(due.dueAccounts.length, 1);
    await updateSettings(user, { steamAutoSyncEnabled: false, autoQueueNewImports: false });
    assert.equal((await getDueSteamAutoRefreshAccounts({ user, now: future })).dueAccounts.length, 0);
    assert.equal((await getDueSteamAutoRefreshAccounts({ user, manual: true })).dueAccounts.length, 1);
    await assert.rejects(applySteamLibraryImport({
      ...request, refresh: { account: due.dueAccounts[0], manual: false },
    }), SteamRefreshSuperseded);
    // Sync now remains available with both automatic refresh and auto-queue off.
    // Exercise the scheduler against the local database without hitting Steam.
    const originalFetch = globalThis.fetch;
    const originalKey = process.env.STEAM_API_KEY;
    try {
      process.env.STEAM_API_KEY = "local-test-only";
      globalThis.fetch = async (input) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.pathname.includes("/GetOwnedGames/")) {
          const games = Array.from({ length: 679 }, (_, i) => ({
            appid: i + 1, name: "Test " + i, playtime_forever: 678,
          }));
          return Response.json({ response: { game_count: games.length, games } });
        }
        if (url.pathname.includes("/GetPlayerSummaries/")) {
          return Response.json({ response: { players: [{ steamid: steamid64, personaname: "Test" }] } });
        }
        return new Response(null, { status: 404 });
      };
      const manual = await runScheduledSteamRefresh({ user, manual: true });
      assert.equal(manual.refreshedCount, 1);
      assert.equal(manual.results[0].addedCount, 1);
      assert.equal(manual.results[0].queuedCount, 0);
      const [added] = await db`select inbox_pending, activity_pending, queue_rank from games
        where user_id = ${user.id} and steam_app_id = 679`;
      assert.equal(added.inbox_pending, true);
      assert.equal(added.activity_pending, false);
      assert.equal(added.queue_rank, null);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalKey === undefined) delete process.env.STEAM_API_KEY;
      else process.env.STEAM_API_KEY = originalKey;
    }
    const other = { id: randomUUID(), email: null };
    assert.equal((await getDueSteamAutoRefreshAccounts({ user: other, manual: true })).dueAccounts.length, 0);
    assert.equal((await getKnownSteamAppIds(other)).size, 0);
    await db`insert into auth.users(id) values (${other.id})`;
    try {
      const checks = (minutes: number) => {
        const snapshot = library(8);
        snapshot.games.forEach((game) => { game.playtimeMinutes = minutes; });
        return applySteamLibraryImport({ user: other, library: snapshot, decision: "review" });
      };
      const pendingIds = async () => (await db`select steam_app_id from games
        where user_id = ${other.id} and activity_pending order by steam_app_id`).map(row => row.steam_app_id);
      const dismiss = async (appId: number) => {
        const [game] = await db`select id from games where user_id = ${other.id} and steam_app_id = ${appId}`;
        await applyRotationCommand(other, { gameId: game.id, command: "reviewed" });
      };
      await checks(400);
      assert.deepEqual(await pendingIds(), []);
      await db`update games set inbox_pending = false, current_rotation = steam_app_id = 1,
        coop_rotation = steam_app_id = 2, parked_for_later = steam_app_id = 3,
        rotation_skip_until = case when steam_app_id = 4 then now() + interval '1 day' end,
        status = case when steam_app_id = 5 then 'completed'::game_status else status end,
        sync_state = case when steam_app_id = 6 then 'ignored'::sync_state else sync_state end
        where user_id = ${other.id}`;
      await checks(420);
      assert.deepEqual(await pendingIds(), [7, 8]);
      await dismiss(7);
      await checks(0);
      await checks(420);
      assert.deepEqual(await pendingIds(), [8]);
      await checks(435);
      assert.deepEqual(await pendingIds(), [7, 8]);
      await applySteamLibraryImport({ user: other, library: library(9), decision: "park" });
      const csv = { user: other, filename: "test.csv", csvText: "appid,title\n10,Fresh CSV\n11,Reviewed CSV" };
      await applyCsvImport({ ...csv, decision: "review" });
      await dismiss(11);
      await applyCsvImport({ ...csv, csvText: csv.csvText + "\n12,Queued CSV", decision: "queue" });
      const reviewed = await db`select steam_app_id, inbox_pending, queue_rank, status from games
        where user_id = ${other.id} order by steam_app_id`;
      assert.equal(reviewed[8].status, "parked");
      assert.deepEqual(reviewed.filter(row => row.inbox_pending).map(row => row.steam_app_id), [10]);
      assert.deepEqual(reviewed.filter(row => row.queue_rank != null).map(row => row.steam_app_id), [12]);
    } finally {
      await db`delete from auth.users where id = ${other.id}`;
    }
    console.log("Steam discovery, inbox, play detection, dismissal, stale sync and manual preferences passed.");
  } finally {
    await db`delete from auth.users where id = ${user.id}`;
    await db.end();
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
