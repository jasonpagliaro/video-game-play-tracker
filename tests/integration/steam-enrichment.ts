import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import postgres from "postgres";

import { POST } from "../../src/app/api/steam/installations/route";
import { getSteamCoverage, pairInstallationDevice } from "../../src/lib/db/installations";
import { withUserDb } from "../../src/lib/db/client";
import { sql } from "drizzle-orm";
import { applyCsvImport, applySteamLibraryImport, getGames, getGame, getSettings, getSteamEnrichmentPlan, setInstalled } from "../../src/lib/db/repository";
import type { DeckPlayabilityData } from "../../src/lib/steam/deck-playability";
import { buildSteamLibraryPreview } from "../../src/lib/steam/library";
import { refreshMainStoryTimes } from "../../src/lib/steam/durations";

async function main() {
  const url = new URL(process.env.ROTATION_TEST_DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/backlog_rotation_test");
  process.env.DATABASE_URL = url.href;
  const db = postgres(url.href);
  const user = { id: randomUUID(), email: null };
  const other = { id: randomUUID(), email: null };
  const steamid64 = "76561197960287930";
  const library = () => buildSteamLibraryPreview({
    identifier: steamid64, account: { steamid64, displayName: "Steam", customProfileId: null, profileUrl: null },
    games: [10, 20].map(appid => ({ appid, name: "Game " + appid })),
  });
  const send = async (token: string, appIds: number[]) => {
    const body = JSON.stringify({ appIds });
    return (await POST(new Request("https://example.org/api/steam/installations", {
      method: "POST", body, headers: { "content-type": "application/json", "content-length": String(body.length), authorization: "Bearer " + token },
    }))).status;
  };
  const original = globalThis.fetch;
  try {
    await db`insert into auth.users(id) values (${user.id}), (${other.id})`;
    await getSettings(user);
    await applySteamLibraryImport({ user, library: library(), decision: "queue" });
    const [a, b] = await getGames(user);
    const device = (await getSteamCoverage(user))!.devices[0];
    const token = (await pairInstallationDevice(user, device.id, true))!;
    await assert.rejects(pairInstallationDevice(other, device.id, true));
    assert.equal(await send("f".repeat(64), [10]), 401);
    assert.equal(await send(token, [-1]), 400);
    assert.equal(await send(token, [a.steamAppId!, 999999, a.steamAppId!]), 204);
    assert.equal((await getSteamCoverage(user))!.devices[0].count, 1);
    assert.equal((await getGame(user, a.id))!.installed, true);
    assert.equal((await getGame(user, b.id))!.installed, false);
    assert.equal((await withUserDb(other, tx => tx.execute(sql`select app_ids from steam_installations`))).length, 0);
    await assert.rejects(withUserDb(user, tx => tx.execute(sql`select token_hash from steam_installations`)));
    await assert.rejects(withUserDb(user, tx => tx.execute(sql`update steam_installations set app_ids = '{}'`)));
    await setInstalled(user, a.id, false);
    await setInstalled(user, b.id, true);
    await send(token, [a.steamAppId!]);
    assert.equal((await getGame(user, a.id))!.installed, false);
    assert.equal((await getGame(user, b.id))!.installed, true);
    await setInstalled(user, a.id, null);
    assert.equal((await getGame(user, a.id))!.installed, true);
    const second = (await pairInstallationDevice(user, device.id, true))!;
    assert.equal(await send(token, []), 401);
    assert.equal(await send(second, []), 204);
    assert.equal((await getGame(user, a.id))!.installed, false);
    await pairInstallationDevice(user, device.id, false);
    assert.equal(await send(second, [10]), 401);
    await db`update games set priority_score=77, personal_interest='high', manual_completion_type=true,
      completion_type='sandbox', manual_backlog_slot=true, backlog_slot='strategy', steam_review_score=91,
      steam_deck_compatibility_category='verified', tags='["Puzzle"]', genres='["Adventure"]',
      estimated_hours=9, resume_note='keep me' where id=${a.id}`;
    const preview = library();
    const entry = preview.games.find(g => g.steamAppId === a.steamAppId)!;
    entry.steamDeckCompatibilityCategory = "unknown";
    const otherEntry = preview.games.find(g => g.steamAppId === b.steamAppId)!;
    otherEntry.rawImportMetadata.store = { genreSource: "steam_tags" };
    otherEntry.tags = ["Puzzle", "Single-player"];
    otherEntry.steamReviewScore = 94;
    otherEntry.releaseYear = 2020;
    await applySteamLibraryImport({ user, library: {
      ...preview, metadataAttemptedAppIds: [10, 20], protondbAttemptedAppIds: [10],
    }, decision: "review" });
    const attempts = (await getSteamEnrichmentPlan(user)).protondbAttempts;
    assert.ok(attempts.has(10));
    assert.ok(!attempts.has(20));
    const saved = (await getGame(user, a.id))!;
    assert.deepEqual([saved.completionType, saved.backlogSlot, saved.steamReviewScore, saved.steamDeckCompatibilityCategory,
      saved.priorityScore, saved.personalInterest, saved.estimatedHours, saved.resumeNote, saved.queueRank],
      ["sandbox", "strategy", 91, "verified", 77, "high", 9, "keep me", a.queueRank]);
    assert.deepEqual(saved.tags, ["Puzzle"]);
    assert.equal((await getGame(user, b.id))!.backlogSlot, "puzzle");
    assert.deepEqual((await getSteamEnrichmentPlan(user)).enrichmentOrder, []);
    const rows = [10, 20].map(id => ({
      id, kind: "steam", steam_appid: id, steam_url: "https://store.steampowered.com/app/" + id,
      categories: ["Single-player"], hltb_url: "https://howlongtobeat.com/game/" + id, hltb_main_hours: 7,
    }));
    globalThis.fetch = async () => new Response(gzipSync(JSON.stringify(rows)));
    assert.equal(await refreshMainStoryTimes(), "updated");
    assert.equal(await refreshMainStoryTimes(), "current");
    assert.equal((await getGame(user, a.id))!.mainStoryHours, null);
    const enriched = (await getGame(user, b.id))!;
    assert.equal(enriched.mainStoryHours, 7);
    assert.equal(enriched.queueRank, b.queueRank);

    const syncDeck = async (change: Partial<DeckPlayabilityData>) => {
      const next = library();
      Object.assign(next.games.find(game => game.steamAppId === b.steamAppId)!, change);
      await applySteamLibraryImport({ user, library: next, decision: "review" });
      const summary = (await getGames(user)).find(game => game.id === b.id)!;
      const detail = (await getGame(user, b.id))!;
      assert.equal(summary.deckPlayabilityRaw, null);
      assert.equal(summary.steamDeckCheckedAt, detail.steamDeckCheckedAt);
      assert.equal(summary.protondbCheckedAt, detail.protondbCheckedAt);
      assert.equal(summary.queueRank, b.queueRank);
      return detail;
    };
    const early = "2026-01-01T00:00:00.000Z";
    const later = "2026-12-01T00:00:00.000Z";
    await syncDeck({
      steamDeckCompatibilityCategory: "playable",
      protondbTier: "gold", protondbConfidence: "strong", protondbReportCount: 72, protondbScore: 0.9,
      deckPlayabilityUpdatedAt: new Date(early),
      deckPlayabilityRaw: { steamDeckCheckedAt: early, protondbCheckedAt: early, protondb: { tier: "gold" } },
    });
    const steamOnly = await syncDeck({
      steamDeckCompatibilityCategory: "verified", deckPlayabilityUpdatedAt: new Date(later),
      deckPlayabilityRaw: { steamDeckCheckedAt: later, steam: { category: "verified" } },
    });
    assert.deepEqual([steamOnly.steamDeckCheckedAt, steamOnly.protondbCheckedAt], [later, early]);
    assert.deepEqual([steamOnly.protondbTier, steamOnly.protondbConfidence, steamOnly.protondbScore,
      steamOnly.protondbReportCount], ["gold", "strong", 0.9, 72]);

    const latest = "2026-12-02T00:00:00.000Z";
    const communityOnly = await syncDeck({
      protondbTier: "silver", deckPlayabilityUpdatedAt: new Date(latest),
      deckPlayabilityRaw: { protondbCheckedAt: latest, protondb: { tier: "silver" } },
    });
    assert.deepEqual([communityOnly.steamDeckCheckedAt, communityOnly.protondbCheckedAt], [later, latest]);
    assert.deepEqual([communityOnly.protondbTier, communityOnly.protondbConfidence, communityOnly.protondbScore,
      communityOnly.protondbReportCount], ["silver", null, null, null]);
    assert.equal(communityOnly.steamDeckCompatibilityCategory, "verified");
    await applyCsvImport({ user, filename: "no-deck.csv", decision: "review",
      csvText: `appid,title\n${b.steamAppId},${b.title}` });
    const afterCsv = (await getGame(user, b.id))!;
    assert.deepEqual(afterCsv.deckPlayabilityRaw, communityOnly.deckPlayabilityRaw);
    assert.equal(afterCsv.steamDeckCompatibilityCategory, "verified");
    assert.equal(afterCsv.protondbTier, "silver");
    assert.equal(afterCsv.queueRank, b.queueRank);
    await applyCsvImport({ user, filename: "with-deck.csv", decision: "review",
      csvText: `appid,title,steam deck\n${b.steamAppId},${b.title},playable` });
    const changedCsv = (await getGame(user, b.id))!;
    assert.equal(changedCsv.steamDeckCompatibilityCategory, "playable");
    assert.equal(changedCsv.steamDeckCheckedAt, null);
    assert.equal(changedCsv.protondbCheckedAt, latest);
    assert.equal(changedCsv.protondbTier, "silver");
    assert.equal(changedCsv.queueRank, b.queueRank);
    console.log("Steam enrichment, retry, install pairing, permissions and preservation passed.");
  } finally {
    globalThis.fetch = original;
    await db`delete from auth.users where id in (${user.id}, ${other.id})`;
    await db.end();
  }
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
