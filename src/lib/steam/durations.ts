import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { sql } from "drizzle-orm";
import { withSystemDb } from "@/lib/db/client";

const CATALOG = "https://github.com/leinstay/steamdb/releases/latest/download/steamdb.min.json.gz";
type Estimate = { appid: number; hours: number; source_id: number };

// Stream the public Game Gauntlets export. No profile or library IDs leave
// the application. Reject format changes, truncated exports and ambiguous links.
export async function readMainStoryTimes(stream: AsyncIterable<string>, wanted: ReadonlySet<number>) {
  const seenApps = new Set<number>();
  const duplicates = new Set<number>();
  const seenSources = new Map<number, number>();
  const candidates: Estimate[] = [];
  let buffer = "";
  let bytes = 0;
  let started = false;
  function consume(text: string) {
    const row = JSON.parse(text);
    const id = row.steam_appid;
    if (row.kind !== "steam" || !Number.isSafeInteger(id) || id <= 0) return;
    if (seenApps.has(id)) duplicates.add(id);
    seenApps.add(id);
    const hours = row.hltb_main_hours;
    const sourceId = Number(/^https:\/\/howlongtobeat\.com\/game\/(\d+)$/.exec(row.hltb_url)?.[1]);
    if (!Number.isSafeInteger(sourceId) || sourceId <= 0 || sourceId > 2147483647 ||
        !Number.isFinite(hours) || hours <= 0 || hours > 2000) return;
    seenSources.set(sourceId, (seenSources.get(sourceId) ?? 0) + 1);
    if (!wanted.has(id) || row.steam_url !== `https://store.steampowered.com/app/${id}` ||
        !Array.isArray(row.categories) || !row.categories.includes("Single-player")) return;
    candidates.push({ appid: id, hours, source_id: sourceId });
  }
  for await (const part of stream) {
    bytes += Buffer.byteLength(part);
    if (bytes > 650_000_000) throw new Error("Unexpected duration catalog size.");
    buffer += part;
    if (!started && buffer.length) {
      if (!buffer.startsWith("[")) throw new Error("Unexpected duration catalog.");
      started = true;
      buffer = buffer.slice(1);
    }
    // This provider's compact format has a flat array of records starting with id.
    const pieces = buffer.split(/(?<=\}),(?=\{"id":)/);
    buffer = pieces.pop()!;
    if (buffer.length > 1_000_000) throw new Error("Unexpected duration record.");
    for (const piece of pieces) consume(piece);
  }
  buffer = buffer.trimEnd();
  if (!buffer.endsWith("]")) throw new Error("Incomplete duration catalog.");
  consume(buffer.slice(0, -1));
  return candidates.filter(row => !duplicates.has(row.appid) && seenSources.get(row.source_id) === 1);
}

// Called by the existing protected cron only. One download for all due users,
// outside the library transaction. A failed refresh leaves estimates intact.
export async function refreshMainStoryTimes() {
  const due = await withSystemDb(async tx => tx.execute<{ id: string }>(sql`
    update steam_accounts a set duration_attempted_at = now()
    from app_settings s where s.user_id = a.user_id and s.steam_auto_sync_enabled
      and a.sync_enabled and a.steamid64 is not null
      and (a.duration_checked_at is null or a.duration_checked_at < now() - interval '30 days')
      and (a.duration_attempted_at is null or a.duration_attempted_at < now() - interval '20 hours')
      and exists (select 1 from games g where g.user_id = a.user_id and g.steamid64_owner = a.steamid64)
    returning a.id
  `));
  if (!due.length) return "current";
  const accounts = sql.join(due.map(row => sql`${row.id}::uuid`), sql`, `);
  const ids = await withSystemDb(tx => tx.execute<{ appid: number }>(sql`
    select distinct g.steam_app_id appid from games g join steam_accounts a
      on a.user_id = g.user_id and a.steamid64 = g.steamid64_owner
    where a.id in (${accounts}) and g.steam_app_id is not null
  `));
  const response = await fetch(CATALOG, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.body) throw new Error("Duration catalog unavailable.");
  const source = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
  const decoder = createGunzip().setEncoding("utf8");
  source.on("error", error => decoder.destroy(error));
  try {
    const matches = await readMainStoryTimes(source.pipe(decoder), new Set(ids.map(row => row.appid)));
    if (!matches.length) throw new Error("No verified duration matches.");
    await withSystemDb(async tx => {
      await tx.execute(sql`
        update games g set main_story_hours = d.hours, main_story_source_id = d.source_id
        from steam_accounts a, jsonb_to_recordset(${JSON.stringify(matches)}::jsonb)
          as d(appid int, hours double precision, source_id int)
        where a.id in (${accounts}) and g.user_id = a.user_id and g.steamid64_owner = a.steamid64
          and g.steam_app_id = d.appid and g.estimated_hours is null
          and (g.main_story_hours, g.main_story_source_id) is distinct from (d.hours, d.source_id)
      `);
      await tx.execute(sql`update steam_accounts set duration_checked_at = now() where id in (${accounts})`);
    });
    return "updated";
  } finally {
    source.destroy();
  }
}
