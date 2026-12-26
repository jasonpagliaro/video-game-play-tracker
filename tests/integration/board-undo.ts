import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import { undoBoardChange } from "../../src/lib/db/board-undo";
import {
  applyQueueCommand,
  applyRotationCommand,
  getGame,
  getGameStatusHistory,
  updateSettings,
} from "../../src/lib/db/repository";

// Run with tsx against the same disposable, migrated DB as rotation-concurrency.ts.
async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const other = { id: randomUUID(), email: null };
  const [current, first, second, fresh] = Array.from({ length: 4 }, () => randomUUID());
  try {
    await db`insert into auth.users(id) values (${user.id}), (${other.id})`;
    await updateSettings(user, { maxActiveRotationCount: 1 });
    await db`insert into games(id,user_id,title,normalized_title,current_rotation,queue_rank,status,inbox_pending)
      values
        (${current}, ${user.id}, 'Active','active',true,null,'in_progress',false),
        (${first}, ${user.id}, 'First','first',false,1000,'not_started',false),
        (${second}, ${user.id}, 'Second','second',false,2000,'not_started',false),
        (${fresh}, ${user.id}, 'New','new',false,null,'not_started',true)`;
    const move = () => applyQueueCommand(user, { gameId: first, command: "demote" });
    const rank = async (id: string) => (await getGame(user, id))?.queueRank;
    const reorder = await move();
    assert(reorder);
    const [ticket] = await db`select changes, expires_at > clock_timestamp() as valid
      from board_undo where user_id = ${user.id}`;
    assert(ticket.valid);
    assert.equal(ticket.changes.length, 2);
    for (const row of ticket.changes) {
      assert.deepEqual(Object.keys(row.old_values), ["queue_rank"]);
      assert.deepEqual(Object.keys(row.new_values), ["queue_rank"]);
    }
    await assert.rejects(undoBoardChange(other, reorder), /expired/);
    await assert.rejects(undoBoardChange(user, "bad token"), /expired/);
    await db`update games set notes = 'New note', resume_note = 'Second floor', installed = true,
      playtime_minutes = 43 where id = ${first}`;
    const attempts = await Promise.allSettled([undoBoardChange(user, reorder), undoBoardChange(user, reorder)]);
    assert.equal(attempts.filter(result => result.status === "fulfilled").length, 1);
    await assert.rejects(undoBoardChange(user, reorder), /expired/);
    const restored = await getGame(user, first);
    assert.equal(restored?.queueRank, 1000);
    assert.equal(await rank(second), 2000);
    assert.equal(restored?.installed, true);
    assert.equal(restored?.notes, "New note");
    assert.equal(restored?.playtimeMinutes, 43);
    assert.equal((await db`select resume_note from games where id = ${first}`)[0].resume_note, "Second floor");

    const swap = await applyRotationCommand(user, { gameId: first, command: "play", replacementGameId: current });
    assert(swap);
    assert.equal(await rank(current), 1000);
    await undoBoardChange(user, swap);
    assert.equal((await getGame(user, current))?.currentRotation, true);
    assert.equal(await rank(first), 1000);
    assert.equal((await getGame(user, first))?.dateStarted, null);
    const [reversal] = await getGameStatusHistory(user, first);
    assert.equal(reversal.previousStatus, "in_progress");
    assert.equal(reversal.newStatus, "not_started");

    const snooze = await applyRotationCommand(user, { gameId: second, command: "snooze", days: 1 });
    assert(snooze);
    await undoBoardChange(user, snooze);
    assert.equal((await getGame(user, second))?.rotationSkipUntil, null);
    const coop = await applyRotationCommand(user, { gameId: second, command: "play_coop" });
    assert(coop);
    await undoBoardChange(user, coop);
    assert.equal(await rank(second), 2000);
    const review = await applyRotationCommand(user, { gameId: fresh, command: "reviewed" });
    assert(review);
    assert.equal(await applyRotationCommand(user, { gameId: fresh, command: "reviewed" }), null);
    await undoBoardChange(user, review);
    assert.equal((await db`select inbox_pending from games where id = ${fresh}`)[0].inbox_pending, true);

    const superseded = await move();
    const later = await applyQueueCommand(user, { gameId: first, command: "promote" });
    assert(superseded && later);
    await assert.rejects(undoBoardChange(user, superseded), /expired/);
    await db`update games set queue_locked = true where id = ${second}`;
    await assert.rejects(undoBoardChange(user, later), /changed/);
    await db`update games set queue_rank = 3000, queue_locked = false where id = ${second}`;
    await assert.rejects(undoBoardChange(user, later), /changed/);
    assert.equal(await rank(first), 1000);
    assert.equal(await rank(second), 3000);

    const remove = await applyQueueCommand(user, { gameId: second, command: "remove_from_queue" });
    assert(remove);
    await db`update games set queue_rank = 3000 where id = ${fresh}`;
    await assert.rejects(undoBoardChange(user, remove), /changed/);
    assert.equal(await rank(second), null);
    assert.equal(await rank(fresh), 3000);

    const finish = await applyRotationCommand(user, { gameId: current, command: "finish" });
    assert(finish);
    await db`update games set current_rotation = true where id = ${second}`;
    await assert.rejects(undoBoardChange(user, finish), /changed/);
    assert.equal((await getGame(user, current))?.status, "completed");
    await db`update board_undo set expires_at = clock_timestamp() - interval '1 second' where user_id = ${user.id}`;
    await assert.rejects(undoBoardChange(user, finish), /expired/);
    console.log("Undo preserved unrelated changes, reversed moves, swaps, co-op, reviews and snoozes and rejected conflicts.");
  } finally {
    await db`delete from auth.users where id in (${user.id}, ${other.id})`;
    await db.end();
  }
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
