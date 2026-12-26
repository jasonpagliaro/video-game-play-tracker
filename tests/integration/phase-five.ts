import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { undoBoardChange } from "../../src/lib/db/board-undo";
import {
  addQueuedGameToRotation, applyQueueCommand, bulkUpdateGames, fillRotationFromQueue, previewQueueSort,
  setCurrentRotation, sortUserQueue, updateSettings,
} from "../../src/lib/db/repository";

async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const snapshot = async () => (await db`
    select to_jsonb(g) - 'updated_at' as data from games g where user_id = ${user.id} order by queue_rank, id
  `).map(row => row.data);
  try {
    await db`insert into auth.users(id) values (${user.id})`;
    await updateSettings(user, { maxActiveRotationCount: 2 });
    await db`insert into games(user_id, title, normalized_title, queue_rank, queue_locked, priority_score,
        manual_backlog_slot, manual_completion_type, notes, rotation_skip_until, playtime_minutes)
      select ${user.id}, 'Game ' || n, 'game ' || n, case when n=1 then 1 else n*2000 end, n=3,
        case when n=2 then 0 else 100 end, n%2=0, n%3=0, 'Keep ' || n,
        case when n=4 then now()+interval '1 week' end, n*100 from generate_series(1,611) n`;
    await db`update games set sync_state='missing_from_latest_sync' where user_id=${user.id} and queue_rank=10000`;
    const baseline = await snapshot();
    const ids = baseline.map(row => row.id as string);
    const selected = [ids[1], ids[608]];
    const restore = async (token: string | null | undefined) => {
      assert.ok(token);
      await undoBoardChange(user, token);
      assert.deepEqual(await snapshot(), baseline);
    };
    for (const invalid of [[ids[1]], [ids[0], ids[1]], [ids[2], ids[1]], [ids[3], ids[1]], [ids[4], ids[1]]]) {
      await assert.rejects(previewQueueSort(user, "app_recommendation", invalid), /Select at least two/);
    }
    const preview = await previewQueueSort(user, "app_recommendation", selected);
    assert.equal(preview.total, 611);
    assert.deepEqual(preview.moves.map(move => move.from), [609, 2]);
    assert.deepEqual(await snapshot(), baseline);
    await assert.rejects(sortUserQueue(user, "app_recommendation", preview.fingerprint), /queue changed/);
    await assert.rejects(bulkUpdateGames({ user, gameIds: selected, action: "rebalance_selected" }), /supported/);
    const token = await sortUserQueue(user, "app_recommendation", preview.fingerprint, selected);
    const after = await snapshot();
    assert.deepEqual(after.map(g => g.queue_rank), baseline.map(g => g.queue_rank));
    assert.deepEqual(after.filter(g => !selected.includes(g.id)), baseline.filter(g => !selected.includes(g.id)));
    assert.equal(after[1].id, selected[1]);
    await restore(token);

    const whole = await previewQueueSort(user, "title");
    assert.ok(whole.moves.length > 500);
    await db`update games set queue_locked=true where id=${ids[20]}`;
    await assert.rejects(sortUserQueue(user, "title", whole.fingerprint), /queue changed/);
    await db`update games set queue_locked=false where id=${ids[20]}`;
    const sorted = await sortUserQueue(user, "title", whole.fingerprint);
    const order = await snapshot();
    for (const index of [0, 2, 3, 4]) assert.deepEqual(order[index], baseline[index]);
    for (const move of whole.moves) assert.equal(order[move.to - 1].id, move.id);
    await restore(sorted);

    await restore(await bulkUpdateGames({ user, gameIds: selected, action: "set_slot", backlogSlot: "puzzle" }));
    await restore(await bulkUpdateGames({ user, gameIds: selected, action: "set_interest", personalInterest: "high" }));
    await restore(await bulkUpdateGames({ user, gameIds: selected, action: "set_completion_type", completionType: "sandbox" }));
    await assert.rejects(bulkUpdateGames({
      user, gameIds: [...selected, ids[6]], action: "set_status", status: "in_progress",
    }), /Not enough solo slots/);
    assert.deepEqual(await snapshot(), baseline);
    await restore(await bulkUpdateGames({ user, gameIds: selected, action: "mark_ignored" }));
    await restore(await bulkUpdateGames({ user, gameIds: selected, action: "park" }));
    await assert.rejects(bulkUpdateGames({ user, gameIds: [ids[2]], action: "park" }), /locked/);
    await assert.rejects(addQueuedGameToRotation(user, ids[4]), /not eligible/);
    await assert.rejects(setCurrentRotation(user, ids[4], true), /Missing/);
    await restore(await setCurrentRotation(user, ids[1], true));
    await restore(await fillRotationFromQueue(user));
    const pin = await applyQueueCommand(user, { gameId: ids[9], command: "force_next_in_queue" });
    const pinned = await snapshot();
    assert.equal(pinned[0].id, ids[9]);
    assert.deepEqual(pinned.find(g => g.id === ids[2]), baseline[2]);
    await restore(pin);
    console.log("611 synthetic ranks, preview scope, stale guards, protected slots, bulk, rotation and exact Undo passed.");
  } finally {
    await db`delete from auth.users where id = ${user.id}`;
    await db.end();
  }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
