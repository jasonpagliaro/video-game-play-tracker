import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";

import { getGames, setCurrentRotation, updateSettings } from "../../src/lib/db/repository";

// Run with tsx against a freshly migrated, disposable local Supabase-compatible database.
async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  try {
    await db`insert into auth.users(id) values (${user.id})`;
    await updateSettings(user, { maxActiveRotationCount: 5 });
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const [game] = await db`insert into games(user_id, title, normalized_title, current_rotation)
        values (${user.id}, ${"Test " + i}, ${"test " + i}, ${i < 4}) returning id`;
      ids.push(game.id);
    }

    // Hold both candidate rows so the two independent app requests overlap.
    let requests!: Promise<PromiseSettledResult<string | null>[]>;
    await db.begin(async (barrier) => {
      await barrier`select id from games where id in (${ids[4]}, ${ids[5]}) for update`;
      requests = Promise.allSettled(ids.slice(4).map(id => setCurrentRotation(user, id, true)));
      for (let attempt = 0; attempt < 200; attempt++) {
        const [row] = await barrier`select count(*) as waiting from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`;
        if (Number(row.waiting) >= 2) return;
        await barrier`select pg_stat_clear_snapshot()`;
        await delay(25);
      }
      throw new Error("The two requests did not overlap");
    });
    const results = await requests;
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    const rejected = results.find(result => result.status === "rejected");
    assert.match(String(rejected?.reason), /Rotation is full/);
    const active = (await getGames(user)).filter(game => game.currentRotation);
    assert.equal(active.length, 5);

    const next = ids.find(id => !active.some(game => game.id === id))!;
    await assert.rejects(setCurrentRotation(user, next, true, next), /no longer active/);
    await setCurrentRotation(user, next, true, ids[0]);
    const afterSwap = (await getGames(user)).filter(game => game.currentRotation);
    assert.equal(afterSwap.length, 5);
    assert(afterSwap.some(game => game.id === next));
    assert(!afterSwap.some(game => game.id === ids[0]));
    await assert.rejects(updateSettings(user, { maxActiveRotationCount: 4 }), /Cannot lower/);
    console.log("Concurrent last-slot additions, stale replacement, valid swap, and limit guard passed.");
  } finally {
    await db`delete from auth.users where id = ${user.id}`;
    await db.end();
  }
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
