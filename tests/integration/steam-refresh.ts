import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import {
  applySteamLibraryImport, getDueSteamAutoRefreshAccounts, getKnownSteamAppIds,
  getSettings, getSteamSyncStatus, SteamRefreshSuperseded, updateSettings,
} from "../../src/lib/db/repository";
import { buildSteamLibraryPreview } from "../../src/lib/steam/library";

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
    await updateSettings(user, { steamAutoSyncEnabled: false });
    assert.equal((await getDueSteamAutoRefreshAccounts({ user, now: future })).dueAccounts.length, 0);
    assert.equal((await getDueSteamAutoRefreshAccounts({ user, manual: true })).dueAccounts.length, 1);
    await assert.rejects(applySteamLibraryImport({
      ...request, refresh: { account: due.dueAccounts[0], manual: false },
    }), SteamRefreshSuperseded);
    const other = { id: randomUUID(), email: null };
    assert.equal((await getDueSteamAutoRefreshAccounts({ user: other, manual: true })).dueAccounts.length, 0);
    assert.equal((await getKnownSteamAppIds(other)).size, 0);
    console.log("Steam discovery, replay, empty response, stale sync and manual preferences passed.");
  } finally {
    await db`delete from auth.users where id = ${user.id}`;
    await db.end();
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
