import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { undoBoardChange } from "../../src/lib/db/board-undo";
import {
  applyBoardBatch, applyRotationCommand, getGames, saveResumeNote, updateSettings,
} from "../../src/lib/db/repository";

async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  try {
    await db`insert into auth.users(id) values (${user.id})`;
    await updateSettings(user, { maxActiveRotationCount: 1, parkedSetsInstalledFalse: false });
    const seeds = await db`insert into games(user_id,title,normalized_title,queue_rank,queue_locked,installed,notes,inbox_pending)
      select ${user.id}, n::text, n::text, n * 1000, n = 3, true, 'original', n = 7 from generate_series(1,8) n
      returning id, title`;
    const id = (n: number): string => seeds.find((game) => game.title === String(n))!.id;
    const get = async (n: number) => (await getGames(user)).find((game) => game.id === id(n))!;
    const order = async () => (await getGames(user)).filter((game) => game.queueRank != null).map((game) => Number(game.title));
    const select = async (...numbers: number[]) => (await getGames(user)).filter((g) => numbers.includes(Number(g.title)))
      .map((g) => ({ id: g.id, rank: g.queueRank, status: g.status, locked: g.queueLocked, skipUntil: g.rotationSkipUntil?.getTime() ?? null }));
    await applyRotationCommand(user, { gameId: id(8), command: "play" });
    await applyRotationCommand(user, { gameId: id(2), command: "snooze", days: 7 });
    await applyRotationCommand(user, { gameId: id(7), command: "play_coop" });
    assert.equal((await get(7)).inboxPending, false);
    assert.equal((await get(7)).coopRotation, true);
    assert.equal((await get(8)).currentRotation, true);
    const fromPicker = { command: "play", fromPicker: true } as const;
    await assert.rejects(applyRotationCommand(user, { ...fromPicker, gameId: id(1) }), /full/);
    for (const n of [2, 3, 7, 8]) {
      await assert.rejects(applyRotationCommand(user, { ...fromPicker, gameId: id(n), replacementGameId: id(8) }), /no longer available/);
    }
    const beforePick = await select(1, 2, 3, 4, 5, 6, 7, 8);
    const swapped = await applyRotationCommand(user, {
      ...fromPicker, gameId: id(4), expectedRank: 4000, replacementGameId: id(8),
    });
    assert(swapped);
    assert.equal((await get(4)).currentRotation, true);
    assert.equal((await get(8)).queueRank, 4000);
    assert.equal((await get(3)).queueLocked, true);
    await undoBoardChange(user, swapped);
    assert.deepEqual(await select(1, 2, 3, 4, 5, 6, 7, 8), beforePick);
    assert.equal((await get(8)).currentRotation, true);
    await saveResumeNote(user, id(7), "Get the keys", null);
    await assert.rejects(saveResumeNote(user, id(7), "Old tab", null), /changed elsewhere/);
    await assert.rejects(applyRotationCommand(user, { gameId: id(7), command: "play" }), /full/);
    const complete = await applyRotationCommand(user, { gameId: id(7), command: "finish" });
    assert(complete);
    assert.equal((await get(7)).coopRotation, false);
    await undoBoardChange(user, complete);
    assert.equal((await get(7)).coopRotation, true);
    assert.equal((await get(7)).resumeNote, "Get the keys");
    assert.equal((await get(7)).notes, "original");

    const pick = await select(4, 6);
    const moved = await applyBoardBatch(user, { command: "move_to_top", selected: pick });
    assert(moved);
    assert.deepEqual(await order(), [4, 2, 3, 6, 1, 5]);
    await assert.rejects(applyBoardBatch(user, { command: "park", selected: pick }), /changed elsewhere/);
    await assert.rejects(applyBoardBatch(user, { command: "move_to_bottom", selected: await select(1, 3) }));
    await undoBoardChange(user, moved);
    assert.deepEqual(await order(), [1, 2, 3, 4, 5, 6]);
    await assert.rejects(applyRotationCommand(user, {
      command: "pause", gameId: id(8), targetGameId: id(4), expectedTargetRank: 5000,
    }), /destination/);
    assert.equal((await get(8)).currentRotation, true);
    const paused = await applyRotationCommand(user, {
      command: "pause", gameId: id(8), targetGameId: id(4), expectedTargetRank: 4000,
    });
    assert(paused);
    assert.deepEqual(await order(), [1, 2, 3, 8, 4, 5, 6]);
    await undoBoardChange(user, paused);
    assert.equal((await get(8)).currentRotation, true);
    const parked = await applyBoardBatch(user, { command: "park", selected: pick });
    assert(parked);
    assert.deepEqual(await order(), [1, 2, 3, 5]);
    assert.equal((await get(4)).installed, true);
    await applyBoardBatch(user, { command: "snooze", days: 1, selected: await select(1, 5) });
    const returned = await applyBoardBatch(user, { command: "return", selected: await select(1, 4, 5, 6) });
    assert(returned);
    assert.equal((await get(1)).rotationSkipUntil, null);
    assert.equal((await get(4)).status, "not_started");
    assert.equal((await get(3)).queueRank, 3000);
    assert.equal((await get(2)).queueRank, 2000);
    await undoBoardChange(user, returned);
    assert.equal((await get(4)).status, "parked");
    assert((await get(1)).rotationSkipUntil);
    assert.deepEqual(await order(), [1, 2, 3, 5]);
    await applyRotationCommand(user, { gameId: id(7), command: "play", replacementGameId: id(8) });
    assert.equal((await get(7)).coopRotation, false);
    assert.equal((await get(7)).currentRotation, true);
    assert.equal((await get(7)).resumeNote, "Get the keys");
    console.log("Batch order, mixed Later returns, precise pause, co-op isolation, completion, notes and reversals passed.");
  } finally {
    await db`delete from auth.users where id = ${user.id}`;
    await db.end();
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
