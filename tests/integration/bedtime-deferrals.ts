import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";

import { applyBedtimeEdit, fillMissingMacSupport } from "../../src/lib/db/bedtime";
import { undoBoardChange } from "../../src/lib/db/board-undo";
import {
  addQueuedGameToRotation, applyBoardBatch, applyQueueCommand, applyRotationCommand,
  getGames, updateGameStatus, updateSettings,
} from "../../src/lib/db/repository";

// Run with tsx against a disposable database with migrations through 0007.
async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const other = { id: randomUUID(), email: null };
  const [active, first, locked, pick, next, last, foreign] = Array.from({ length: 7 }, () => randomUUID());
  const get = async (id: string) => (await getGames(user)).find(game => game.id === id)!;
  const order = async (field: "queueRank" | "bedtimeRank") => (await getGames(user))
    .filter(game => game[field] != null).sort((a, b) => a[field]! - b[field]!).map(game => game.id);
  const mainState = async () => (await getGames(user)).map(game => [
    game.id, game.queueRank, game.queueLocked, game.currentRotation, game.coopRotation, game.status,
    game.rotationSkipUntil, game.rotationSkipCount, game.rotationLastSkippedAt, game.deferUntilGameId,
    game.notes, game.resumeNote, game.playtimeMinutes, game.installed, game.inboxPending,
  ]);
  const undo = async (token: string | null) => {
    assert(token);
    await undoBoardChange(user, token);
  };
  const after = (gameId: string, prerequisiteId: string) =>
    applyRotationCommand(user, { gameId, command: "after_game", prerequisiteId });
  try {
    await db`insert into auth.users(id) values (${user.id}), (${other.id})`;
    await updateSettings(user, { maxActiveRotationCount: 2 });
    await db`insert into games(id,user_id,title,normalized_title,queue_rank,queue_locked,current_rotation,status)
      values
        (${active}, ${user.id}, 'Playing','playing',null,false,true,'in_progress'),
        (${first}, ${user.id}, 'First','first',1000,false,false,'not_started'),
        (${locked}, ${user.id}, 'Locked','locked',2000,true,false,'not_started'),
        (${pick}, ${user.id}, 'Pick','pick',3000,false,false,'not_started'),
        (${next}, ${user.id}, 'Next','next',4000,false,false,'not_started'),
        (${last}, ${user.id}, 'Last','last',5000,false,false,'not_started'),
        (${foreign}, ${other.id}, 'Other','other',1000,false,false,'not_started')`;
    await db`update games set rotation_skip_count=2, rotation_last_skipped_at=now()-interval '1 year',
      notes='Long note', resume_note='Trailhead', playtime_minutes=105, installed=true,
      inbox_pending=true where id=${pick}`;
    const original = await mainState();
    await db`update games set steam_app_id=case when id=${first} then 413150 else 620 end
      where id in (${first}, ${pick}, ${foreign})`;
    const fetchBefore = globalThis.fetch;
    let lookups = 0;
    try {
      globalThis.fetch = async url => {
        lookups++;
        const query = new URL(String(url)).searchParams.get("input_json");
        // UPDATE RETURNING may return the claimed rows in either order.
        // Steam joins these by app ID. Keep the response order independent.
        const ids: { appid: number }[] = JSON.parse(query!).ids;
        assert.deepEqual(ids.sort((a, b) => a.appid - b.appid), [{ appid: 620 }, { appid: 413150 }]);
        return Response.json({ response: { store_items: [
          { success: 1, appid: 413150, platforms: { mac: true } },
          { success: 1, appid: 620, platforms: { windows: true } },
        ] } });
      };
      assert.equal((await fillMissingMacSupport(user)).listings.length, 2);
      assert.equal((await fillMissingMacSupport(user)).listings.length, 0);
      assert.equal(lookups, 1);
      assert.equal((await get(first)).macSupported, true);
      assert.equal((await get(pick)).macSupported, false);
      assert.equal((await getGames(other))[0].macSupported, null);
      assert.deepEqual(await mainState(), original);
    } finally {
      globalThis.fetch = fetchBefore;
    }
    const originalOrder = [first, locked, pick, next, last];
    const add = (gameId: string) => applyBedtimeEdit(user, { gameId, command: "add", expectedRank: null });
    await assert.rejects(add(foreign), /changed elsewhere/);
    await undo(await add(first));
    assert.deepEqual(await order("bedtimeRank"), []);
    await db`update games set mac_supported=true where id in (${locked},${next},${active})`;
    await add(pick);
    const batch = {
      command: "add" as const, gameId: next, alsoAdd: [first, locked], suggested: true, expectedRank: null,
    };
    for (const invalid of [pick, next, foreign]) {
      await assert.rejects(applyBedtimeEdit(user, { ...batch, alsoAdd: [first, invalid] }), /changed elsewhere/);
    }
    for (const invalid of [active, last]) {
      await assert.rejects(applyBedtimeEdit(user, { ...batch, alsoAdd: [first, invalid] }), /suggestion changed/);
    }
    await db`update games set rotation_skip_until=now()+interval '1 day' where id=${locked}`;
    await assert.rejects(applyBedtimeEdit(user, batch), /suggestion changed/);
    await db`update games set rotation_skip_until=null where id=${locked}`;
    assert.deepEqual(await order("bedtimeRank"), [pick]);
    const added = await applyBedtimeEdit(user, batch);
    assert.deepEqual(await order("bedtimeRank"), [pick, next, first, locked]);
    assert.deepEqual(await mainState(), original);
    await undo(added);
    assert.deepEqual(await order("bedtimeRank"), [pick]);
    assert.deepEqual(await mainState(), original);
    await applyBedtimeEdit(user, { command: "remove", gameId: pick, expectedRank: 1 });
    for (const id of [first, locked, pick]) await add(id);
    const bedtime = [first, locked, pick];
    await assert.rejects(add(pick), /changed elsewhere/);
    const move = { command: "move_before", gameId: pick, expectedRank: 3, targetGameId: first, expectedTargetRank: 1 } as const;
    await assert.rejects(applyBedtimeEdit(user, { ...move, expectedTargetRank: 2 }), /changed elsewhere/);
    const moved = await applyBedtimeEdit(user, move);
    assert.deepEqual(await order("bedtimeRank"), [pick, first, locked]);
    await assert.rejects(applyBedtimeEdit(user, move), /changed elsewhere/);
    await undo(moved);
    assert.deepEqual(await order("bedtimeRank"), bedtime);

    const tried = { gameId: pick, command: "tried", expectedRank: 3, previousTried: false, tried: true } as const;
    const trial = await applyBedtimeEdit(user, tried);
    assert.equal((await get(pick)).bedtimeTried, true);
    await assert.rejects(applyBedtimeEdit(user, tried), /changed elsewhere/);
    const note = { gameId: pick, command: "impression", expectedRank: 3, previousImpression: null, impression: "  Cozy  " } as const;
    await applyBedtimeEdit(user, note);
    await assert.rejects(applyBedtimeEdit(user, note), /changed elsewhere/);
    await undo(trial);
    assert.equal((await get(pick)).bedtimeTried, false);
    assert.equal((await get(pick)).bedtimeImpression, "Cozy");
    const removed = await applyBedtimeEdit(user, { gameId: pick, command: "remove", expectedRank: 3 });
    assert.deepEqual(await order("bedtimeRank"), [first, locked]);
    await assert.rejects(applyBedtimeEdit(user, tried), /changed elsewhere/);
    await undo(removed);
    assert.deepEqual(await mainState(), original);

    const cross = { gameId: pick, expectedBedtimeRank: 3, expectedRank: 3000, expectedDependency: null };
    const protectedRow = { gameId: locked, expectedBedtimeRank: 2 };
    await assert.rejects(applyQueueCommand(user, { ...protectedRow, command: "promote" }), /changed|locked/i);
    await assert.rejects(applyRotationCommand(user, { ...protectedRow, command: "play" }), /changed|locked/i);
    await assert.rejects(applyQueueCommand(user, { ...cross, expectedBedtimeRank: 2, command: "promote" }), /changed/);
    await assert.rejects(applyRotationCommand(user, { ...cross, expectedBedtimeRank: 1, command: "play" }), /changed/);
    const promoted = await applyQueueCommand(user, { ...cross, command: "promote", availableOnly: true });
    assert.deepEqual(await order("queueRank"), [pick, locked, first, next, last]);
    assert.equal((await get(locked)).queueRank, 2000);
    assert.deepEqual(await order("bedtimeRank"), bedtime);
    await undo(promoted);
    const played = await applyRotationCommand(user, { ...cross, command: "play" });
    assert.equal((await get(pick)).currentRotation, true);
    assert.equal((await get(pick)).queueRank, null);
    assert.deepEqual(await order("bedtimeRank"), bedtime);
    await undo(played);
    const zone = "America/Denver";
    const weekend = await applyRotationCommand(user, { ...cross, command: "weekend", timeZone: zone });
    const until = (await get(pick)).rotationSkipUntil;
    assert(until && until > new Date());
    assert.equal(new Intl.DateTimeFormat("en-US", {
      weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone,
    }).format(until), "Sat 00:00");
    assert.deepEqual(await order("bedtimeRank"), bedtime);
    await undo(weekend);
    const waitingOnActive = await applyRotationCommand(user, { ...cross, command: "after_game", prerequisiteId: active });
    assert.equal((await get(pick)).deferUntilGameId, active);
    assert.deepEqual(await order("queueRank"), originalOrder);
    await undo(waitingOnActive);
    const pauseUntilNext = await after(active, next);
    assert.equal((await get(active)).currentRotation, false);
    assert.equal((await get(active)).deferUntilGameId, next);
    assert((await get(active)).queueRank != null);
    await undo(pauseUntilNext);
    assert.deepEqual(await mainState(), original);

    // Failed dependency checks must roll back the pending Inbox review as well.
    await assert.rejects(after(pick, foreign), /unfinished/);
    await assert.rejects(after(pick, pick), /waiting/);
    await assert.rejects(db`update games set defer_until_game_id=${foreign} where id=${pick}`, { code: "23503" });
    assert.deepEqual(await mainState(), original);
    await after(first, pick);
    await after(pick, next);
    await assert.rejects(after(next, first), /waiting/);
    assert.equal((await get(next)).deferUntilGameId, null);
    await assert.rejects(addQueuedGameToRotation(user, first), /eligible/);
    await assert.rejects(applyRotationCommand(user, { ...cross, command: "play" }), /changed/);
    await assert.rejects(applyQueueCommand(user, { gameId: first, command: "demote", availableOnly: true }), /available/);
    const early = await applyRotationCommand(user, { gameId: first, command: "unskip", expectedDependency: pick });
    assert.equal((await get(first)).deferUntilGameId, null);
    await undo(early);
    assert.equal((await get(first)).deferUntilGameId, pick);
    const clear = await applyRotationCommand(user, { gameId: pick, command: "clear_skips", expectedSkipCount: 2 });
    assert.equal((await get(pick)).rotationSkipCount, 0);
    assert.equal((await get(pick)).deferUntilGameId, next);
    await assert.rejects(applyRotationCommand(user, { gameId: pick, command: "clear_skips", expectedSkipCount: 2 }), /changed/);
    await undo(clear);
    assert.equal((await get(pick)).rotationSkipCount, 2);

    await applyRotationCommand(user, { gameId: last, command: "snooze", days: 7 });
    const returning = new Set<string>([first, pick, last]);
    const selected = (await getGames(user)).filter(g => returning.has(g.id)).map(g => ({
      id: g.id, rank: g.queueRank, status: g.status, locked: g.queueLocked,
      skipUntil: g.rotationSkipUntil?.getTime() ?? null, deferUntilGameId: g.deferUntilGameId,
    }));
    const waiting = await mainState();
    await assert.rejects(applyBoardBatch(user, {
      command: "return", selected: selected.map(g => g.id === first ? { ...g, deferUntilGameId: active } : g),
    }), /changed/);
    assert.deepEqual(await mainState(), waiting);
    const returned = await applyBoardBatch(user, { command: "return", selected });
    assert.equal((await get(first)).deferUntilGameId, null);
    assert.equal((await get(pick)).deferUntilGameId, null);
    assert.equal((await get(last)).rotationSkipUntil, null);
    await undo(returned);
    assert.deepEqual(await mainState(), waiting);

    await after(pick, active);
    await after(next, active);
    const beforeFinish = await mainState();
    const paused = await applyRotationCommand(user, { gameId: active, command: "done_for_now" });
    assert.equal((await get(pick)).deferUntilGameId, active);
    await undo(paused);
    const finish = await applyRotationCommand(user, { gameId: active, command: "finish" });
    assert.equal((await get(pick)).deferUntilGameId, null);
    assert.equal((await get(next)).deferUntilGameId, null);
    assert.equal((await get(first)).deferUntilGameId, pick);
    assert.deepEqual(await order("queueRank"), originalOrder);
    await assert.rejects(after(next, active), /unfinished/);
    await undo(finish);
    assert.deepEqual(await mainState(), beforeFinish);
    await updateGameStatus({ user, gameId: active, newStatus: "completed" });
    assert.equal((await get(pick)).deferUntilGameId, null);
    assert.equal((await get(next)).deferUntilGameId, null);
    assert.equal((await get(first)).deferUntilGameId, pick);
    assert.deepEqual(await order("queueRank"), originalOrder);
    assert.deepEqual(await order("bedtimeRank"), bedtime);
    assert.equal((await get(pick)).bedtimeImpression, "Cozy");
    console.log("Bedtime isolation, guarded main actions, dependency releases, weekend, review, bulk return and Undo passed.");
  } finally {
    await db`delete from auth.users where id in (${user.id}, ${other.id})`;
    await db.end();
  }
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
