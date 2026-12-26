import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import {
  applyQueueCommand,
  applyRotationCommand,
  getGame,
  setCurrentRotation,
  setInstalled,
  updateGameFields,
  updateSettings,
} from "../../src/lib/db/repository";

// Run with tsx and ROTATION_TEST_DATABASE_URL on the same disposable database
// as rotation-concurrency.ts. Never run against an actual player's database.
async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const owner = user.id;
  const queue = async () => (await db`
    select title from games where user_id = ${owner} and queue_rank is not null order by queue_rank
  `).map(row => row.title);
  try {
    await db`insert into auth.users(id) values (${owner})`;
    await updateSettings(user, { maxActiveRotationCount: 2, parkedSetsInstalledFalse: false });
    const [active] = await db`insert into games
      (user_id, title, normalized_title, status, current_rotation, installed, playtime_minutes, notes, date_started)
      values (${owner}, 'Active', 'active', 'in_progress', true, true, 150, 'Save slot 2', '2025-12-01')
      returning id, date_started`;
    const seeds = await db`insert into games(user_id, title, normalized_title, queue_rank, queue_locked)
      select ${owner}, n::text, n::text, 1000 * n, n = 3 from generate_series(1, 614) n returning id, title`;
    const id = (n: number) => seeds.find(row => row.title === String(n))!.id as string;

    await applyRotationCommand(user, { gameId: id(2), command: "snooze", days: 7 });
    const up = () => applyQueueCommand(user, {
      gameId: id(4), command: "promote", availableOnly: true, expectedRank: 4000,
    });
    const requests = await Promise.allSettled([up(), up()]);
    assert.equal(requests.filter(result => result.status === "fulfilled").length, 1);
    assert.match(String(requests.find(result => result.status === "rejected")?.reason), /changed elsewhere/);
    assert.deepEqual((await queue()).slice(0, 5), ["4", "2", "3", "1", "5"]);
    await applyQueueCommand(user, { gameId: id(4), command: "move_to_bottom", availableOnly: true });
    assert.deepEqual((await queue()).slice(0, 5), ["1", "2", "3", "5", "6"]);
    assert.equal((await queue()).at(-1), "4");
    await applyQueueCommand(user, {
      gameId: id(4), command: "move_before", targetGameId: id(5), availableOnly: true,
    });
    assert.deepEqual((await queue()).slice(0, 5), ["1", "2", "3", "4", "5"]);
    // A second tab moves the destination while the source stays put.
    const drop = () => applyQueueCommand(user, {
      gameId: id(1), command: "move_after", targetGameId: id(5), availableOnly: true,
      expectedRank: 1000, expectedTargetRank: 5000,
    });
    await applyQueueCommand(user, { gameId: id(5), command: "demote", availableOnly: true });
    await assert.rejects(drop(), /destination changed elsewhere/);
    assert.deepEqual((await queue()).slice(0, 6), ["1", "2", "3", "4", "6", "5"]);
    await applyQueueCommand(user, { gameId: id(5), command: "promote", availableOnly: true });
    await drop();
    assert.deepEqual((await queue()).slice(0, 6), ["4", "2", "3", "5", "1", "6"]);
    await applyQueueCommand(user, {
      gameId: id(1), command: "move_before", targetGameId: id(4), availableOnly: true,
      expectedRank: 5000, expectedTargetRank: 1000,
    });
    assert.deepEqual((await queue()).slice(0, 6), ["1", "2", "3", "4", "5", "6"]);
    assert.equal((await getGame(user, id(2)))?.rotationSkipCount, 0);
    await applyRotationCommand(user, { gameId: id(2), command: "unskip" });
    await applyRotationCommand(user, { gameId: id(2), command: "skip" });
    assert.equal((await getGame(user, id(2)))?.rotationSkipCount, 1);

    // An explicit swap must work even with room. A stale repeat must not
    // accidentally take the spare slot or move another title.
    await applyRotationCommand(user, { gameId: id(5), command: "play", replacementGameId: active.id });
    await assert.rejects(applyRotationCommand(user, {
      gameId: id(6), command: "play", replacementGameId: active.id,
    }), /no longer active/);
    const paused = await getGame(user, active.id);
    assert.equal(paused?.queueRank, 5000);
    assert.equal(paused?.status, "in_progress");
    assert.equal(paused?.installed, true);
    assert.equal(paused?.notes, "Save slot 2");
    assert.equal(paused?.playtimeMinutes, 150);
    assert.deepEqual(paused?.dateStarted, active.date_started);
    assert.equal((await getGame(user, id(5)))?.installed, false);
    assert.equal((await getGame(user, id(5)))?.status, "in_progress");

    await applyRotationCommand(user, { gameId: active.id, command: "play" });
    await assert.rejects(applyRotationCommand(user, { gameId: id(7), command: "play" }), /Rotation is full/);
    await setCurrentRotation(user, id(8), true, id(5));
    assert.equal((await getGame(user, id(5)))?.queueRank, 8000);
    await applyRotationCommand(user, { gameId: active.id, command: "pause" });
    assert.equal((await queue())[0], "Active");
    assert.equal((await getGame(user, id(3)))?.queueRank, 3000);
    const beforePark = (await queue()).slice(1);
    await applyRotationCommand(user, { gameId: active.id, command: "park" });
    assert.deepEqual(await queue(), beforePark);
    await applyRotationCommand(user, { gameId: active.id, command: "return" });
    assert.deepEqual(await queue(), [...beforePark, "Active"]);
    assert.equal((await getGame(user, active.id))?.status, "in_progress");
    await updateGameFields(user, active.id, { personalInterest: "high" });
    assert.deepEqual(await queue(), [...beforePark, "Active"]);
    await applyRotationCommand(user, { gameId: active.id, command: "play" });
    assert.deepEqual((await getGame(user, active.id))?.dateStarted, active.date_started);
    await applyRotationCommand(user, { gameId: active.id, command: "finish" });
    assert.equal((await getGame(user, active.id))?.status, "completed");
    assert.deepEqual(await queue(), beforePark);
    await assert.rejects(applyRotationCommand(user, { gameId: active.id, command: "play" }), /status/);
    await applyRotationCommand(user, { gameId: id(2), command: "play", replacementGameId: id(8) });
    assert.equal((await queue())[0], "8");
    assert.equal((await getGame(user, id(2)))?.rotationSkipUntil, null);
    await applyRotationCommand(user, { gameId: id(2), command: "snooze", days: 1 });
    const snoozed = await getGame(user, id(2));
    assert(snoozed?.rotationSkipUntil && snoozed.queueRank != null && !snoozed.currentRotation);
    assert.equal(snoozed.status, "in_progress");
    await db`update games set status = 'installed', installed = true, playtime_minutes = 35
      where user_id = ${owner} and id = ${id(10)}`;
    const initialRank = (await getGame(user, id(10)))?.queueRank;
    await assert.rejects(setInstalled(user, id(10), false), /Choose a status/);
    assert.equal((await getGame(user, id(10)))?.status, "installed");
    await setInstalled(user, id(10), false, "in_progress");
    const uninstalled = await getGame(user, id(10));
    assert.equal(uninstalled?.status, "in_progress");
    assert.equal(uninstalled?.installed, false);
    assert.equal(uninstalled?.queueRank, initialRank);
    console.log("Large queue, stale move, locks, skips, swaps, capacity, pause, park, return and finish passed.");
  } finally {
    await db`delete from auth.users where id = ${owner}`;
    await db.end();
  }
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
