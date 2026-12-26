import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import { undoBoardChange } from "../../src/lib/db/board-undo";
import { getCheckInHistory, saveCheckIn } from "../../src/lib/db/check-ins";
import { getGame, getGames } from "../../src/lib/db/repository";

// Use only a disposable PostgreSQL database with all migrations applied.
async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const other = { id: randomUUID(), email: null };
  const [solo, coop, locked, waiting] = Array.from({ length: 4 }, () => randomUUID());
  const original = {
    gameId: solo, expectedStatus: "in_progress", expectedCoop: false, expectedLastId: null,
    decision: "continue", notes: "Private reflection", milestone: "Reached the docks",
    fun: 5, friction: 1, desire: 4,
  } as const;
  const board = async () => (await getGames(user)).map(g => [
    g.id, g.status, g.currentRotation, g.coopRotation, g.queueRank, g.queueLocked, g.deferUntilGameId,
    g.bedtimeRank, g.bedtimeTried, g.bedtimeImpression, g.personalInterest, g.playtimeMinutes,
    g.installed, g.installOverride, g.notes, g.resumeNote, g.dnfReason, g.parkedForLater, g.reassessAfter,
  ]);
  const milestones = async () => (await db`select milestone_name from public.milestones
    where user_id=${user.id} order by milestone_name`).map(row => row.milestone_name);
  const undo = async (token: string | null) => {
    assert(token);
    await undoBoardChange(user, token);
  };
  try {
    await db`insert into auth.users(id) values (${user.id}), (${other.id})`;
    await db`insert into games(id,user_id,title,normalized_title,current_rotation,coop_rotation,status,queue_rank,queue_locked)
      values
        (${solo}, ${user.id}, 'Main','main',true,false,'in_progress',null,false),
        (${coop}, ${user.id}, 'Group','group',false,true,'in_progress',null,false),
        (${locked}, ${user.id}, 'Locked','locked',false,false,'not_started',1000,true),
        (${waiting}, ${user.id}, 'Waiting','waiting',false,false,'not_started',3000,false)`;
    await db`update games set playtime_minutes=120, notes='Keep', resume_note='At the bridge',
      install_override=true, personal_interest='high', bedtime_rank=1, bedtime_tried=true,
      bedtime_impression='Evening pick' where id=${solo}`;
    await db`update games set defer_until_game_id=${solo} where id=${waiting}`;
    const before = await board();
    await assert.rejects(saveCheckIn(other, original));
    await assert.rejects(saveCheckIn(user, { ...original, gameId: locked, expectedStatus: "not_started" }));
    await assert.rejects(saveCheckIn(user, { ...original, expectedCoop: true }));
    await assert.rejects(saveCheckIn(user, { ...original, expectedStatus: "installed" }));
    assert.deepEqual(await milestones(), []);

    // Two tabs saw the same empty history. Only one may create a check-in.
    const attempts = await Promise.allSettled([saveCheckIn(user, original), saveCheckIn(user, original)]);
    const saved = attempts.filter(result => result.status === "fulfilled");
    assert.equal(saved.length, 1);
    const token = saved[0].value;
    assert(token);
    await assert.rejects(undoBoardChange(other, token));
    assert.deepEqual(await getCheckInHistory(other, solo), []);
    assert.deepEqual(await board(), before);
    assert.deepEqual(await milestones(), [original.milestone]);
    const history = await getCheckInHistory(user, solo);
    assert.equal(history.length, 1);
    const first = history[0];
    assert(first.id && first.date > 0);
    assert.equal(first.decision, "continue");
    assert.equal(first.minutes, 120);
    assert.equal(first.notes, original.notes);
    assert.equal(first.milestone, original.milestone);
    assert.deepEqual([first.fun, first.friction, first.desire], [5, 1, 4]);
    assert.equal((await getGame(user, solo))?.checkIn?.id, first.id);
    assert.equal((await getGames(user)).find(g => g.id === solo)?.checkIn?.id, first.id);
    const [ticket] = await db`select * from board_undo where user_id=${user.id} and token=${token}`;
    assert(ticket);
    assert.doesNotMatch(JSON.stringify(ticket), /Private reflection|Reached the docks|At the bridge/);

    const next = { gameId: solo, expectedCoop: false, expectedStatus: "in_progress", expectedLastId: first.id } as const;
    const second = await saveCheckIn(user, { ...next, decision: "continue" });
    await assert.rejects(undoBoardChange(user, token));
    const entries = await getCheckInHistory(user, solo);
    assert.equal(entries.length, 2);
    assert.equal(entries[1].id, first.id);
    assert.deepEqual([entries[0].fun, entries[0].friction, entries[0].desire], [null, null, null]);
    await undo(second);
    assert.deepEqual(await getCheckInHistory(user, solo), history);

    const pause = await saveCheckIn(user, { ...next, gameId: coop, expectedCoop: true, expectedLastId: null, decision: "pause" });
    const paused = await getGame(user, coop);
    assert(paused && !paused.coopRotation && !paused.currentRotation && (paused.queueRank ?? 0) > 3000);
    assert.deepEqual((await board()).filter(row => row[0] !== coop), before.filter(row => row[0] !== coop));
    await undo(pause);
    assert.deepEqual(await getCheckInHistory(user, coop), []);
    assert.deepEqual(await board(), before);

    await assert.rejects(saveCheckIn(user, { ...next, decision: "dnf", milestone: "Uncommitted" }));
    assert.deepEqual(await milestones(), [original.milestone]);
    for (const decision of ["park", "dnf", "complete"] as const) {
      const change = await saveCheckIn(user, {
        ...next, decision, milestone: "Final stop", ...(decision === "dnf" && { reason: "Too repetitive" }),
      });
      const game = await getGame(user, solo);
      assert(game && !game.currentRotation && !game.coopRotation);
      assert.equal(game.status, { park: "parked", dnf: "dnf", complete: "completed" }[decision]);
      if (decision === "dnf") assert.equal(game.dnfReason, "Too repetitive");
      assert.equal((await getGame(user, waiting))?.deferUntilGameId, decision === "complete" ? null : solo);
      assert.equal((await getCheckInHistory(user, solo))[0].decision, decision);
      assert.deepEqual(await milestones(), ["Final stop", original.milestone]);
      await undo(change);
      assert.deepEqual(await board(), before);
      assert.deepEqual(await getCheckInHistory(user, solo), history);
      assert.deepEqual(await milestones(), [original.milestone]);
    }
    // If a subsequent edit invalidates Undo, the journal must survive the rollback too.
    const guarded = await saveCheckIn(user, { ...next, decision: "pause", milestone: "Paused here" });
    assert(guarded);
    await db`update games set queue_rank=9000 where id=${solo}`;
    await assert.rejects(undoBoardChange(user, guarded));
    assert.equal((await getGame(user, solo))?.queueRank, 9000);
    assert.equal((await getCheckInHistory(user, solo))[0].milestone, "Paused here");
    assert.deepEqual(await milestones(), ["Paused here", original.milestone]);
    console.log("Check-in history, ownership, duplicate submissions, decisions, queue preservation and Undo passed.");
  } finally {
    await db`delete from auth.users where id in (${user.id}, ${other.id})`;
    await db.end();
  }
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
