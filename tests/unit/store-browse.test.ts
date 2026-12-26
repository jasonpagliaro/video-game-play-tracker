import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchSteamLibraryPreview, fetchSteamStoreMetadataForAppIds, selectEnrichmentIds } from "@/lib/steam/client";
import { normalizeSteamStoreAppMetadata } from "@/lib/steam/metadata";

const steamid64 = "76561197960287930";
const ids = Array.from({ length: 40 }, (_, index) => index + 1);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function item(appid: number) {
  return {
    item_type: 0, appid, id: appid, success: 1, visible: true,
    tagids: [122, 9999],
    categories: { supported_player_categoryids: [2, 38], controller_categoryids: [28] },
    reviews: {
      summary_filtered: { review_count: 1200, percent_positive: 92, review_score_label: "Very Positive" },
      summary_language_specific: { review_count: 80, percent_positive: 73 },
    },
    metacritic: { score: 66 },
    release: { steam_release_date: 1456509578 },
    platforms: { steam_deck_compat_category: 3 },
    best_purchase_option: { packageid: 100 },
  };
}

function stubSteam(responseFor: (ids: number[]) => unknown[]) {
  const urls: URL[] = [];
  vi.stubEnv("STEAM_API_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
    urls.push(url);
    const json = (response: unknown) => Response.json({ response });
    if (url.pathname.includes("/GetOwnedGames/")) {
      return json({ game_count: ids.length, games: ids.map((appid) => ({ appid, name: "Test " + appid })) });
    }
    if (url.pathname.includes("/GetPlayerSummaries/")) return json({ players: [{ steamid: steamid64 }] });
    if (url.pathname.includes("/GetTagList/")) return json({ tags: [{ tagid: 122, name: "RPG" }] });
    if (url.pathname.includes("/GetStoreCategories/")) return json({ categories: [
      { categoryid: 2, display_name: "Single-player" },
      { categoryid: 38, display_name: "Online Co-op" },
      { categoryid: 28, display_name: "Full controller support" },
    ] });
    if (url.pathname.includes("/GetItems/")) {
      const input = JSON.parse(url.searchParams.get("input_json")!);
      return json({ store_items: responseFor(input.ids.map((row: { appid: number }) => row.appid)) });
    }
    return new Response(null, { status: 404 });
  }));
  return urls;
}

describe("Steam Store Browse", () => {
  it("keeps a failed dictionary lookup from replacing tags with just features", () => {
    const labels = { tags: new Map<number, string>(), categories: new Map([[2, "Single-player"]]) };
    expect(normalizeSteamStoreAppMetadata(item(1), labels)).toMatchObject({ tags: null, steamReviewScore: 92 });
    expect(normalizeSteamStoreAppMetadata({ platforms: { steam_deck_compat_category: 0 } }, labels)).toBeNull();
  });

  it("maps by returned app ID, keeps only requested successful apps and records the source", async () => {
    const urls = stubSteam(() => [
      item(4), { ...item(2), success: 15 }, { ...item(3), id: 1 }, item(99), item(1),
    ]);
    const result = await fetchSteamStoreMetadataForAppIds([1, 2, 3, 4, 4, -1]);
    expect(urls.every((url) => !url.searchParams.has("key"))).toBe(true);
    expect([...result.failedAppIds]).toEqual([2, 3]);
    expect([...result.metadataByAppId.keys()].sort()).toEqual([1, 4]);
    const metadata = result.metadataByAppId.get(4);
    expect(metadata).toMatchObject({
      genres: ["RPG"],
      categories: ["Single-player", "Online Co-op", "Full controller support"],
      tags: ["RPG", "Single-player", "Online Co-op", "Full controller support"],
      steamDeckCompatibilityCategory: "verified", releaseYear: 2016,
      steamReviewScore: 92, steamReviewCount: 1200, steamReviewSummary: "Very Positive",
      raw: { appid: 4, genreSource: "steam_tags", source: "steam_store_browse" },
    });
    expect(metadata?.raw).not.toHaveProperty("best_purchase_option");
  });

  it("uses explicit genres when present and distinguishes zero percent from no reviews", () => {
    const labels = { tags: new Map([[122, "RPG"]]), categories: new Map<number, string>() };
    const input = { ...item(1), genres: [{ description: "Strategy" }] };
    expect(normalizeSteamStoreAppMetadata({
      ...input, reviews: { summary_filtered: { review_count: 20, percent_positive: 0 } },
    }, labels)).toMatchObject({ genres: ["Strategy"], raw: { genreSource: "steam_store" }, steamReviewScore: 0 });
    expect(normalizeSteamStoreAppMetadata({
      ...input, reviews: { summary_filtered: { review_count: 0, percent_positive: 0 } },
    }, labels)?.steamReviewScore).toBeNull();
  });

  it("prioritizes new titles over only the existing titles due for a check", () => {
    const known = new Set([1, 2, 3, 4]);
    expect(selectEnrichmentIds([1, 2, 3, 5], known, 0, [3, 4, 3, 1])).toEqual([5, 3, 1]);
    expect(selectEnrichmentIds([1, 2, 3, 5], known, 0, [])).toEqual([5]);
  });

  it("checks all ownership rows and 32 prioritized titles with at most eight ProtonDB calls and no HTML", async () => {
    const urls = stubSteam((chunk) => chunk.map(item));
    const preview = await fetchSteamLibraryPreview(steamid64, {
      knownAppIds: new Set(ids.slice(0, -1)), enrichmentOrder: ids,
    });
    expect(preview.validCount).toBe(40);
    expect(preview.metadataAttemptedAppIds).toEqual([40, ...ids.slice(0, 31)]);
    expect(preview.metadataEnrichedCount).toBe(32);
    expect(preview.deckPlayabilityEnrichedCount).toBe(32);
    expect(preview.games[30].steamDeckCompatibilityCategory).toBe("verified");
    expect(preview.games[31].steamDeckCompatibilityCategory).toBeNull();
    expect(urls.filter((url) => url.pathname.includes("/GetItems/"))).toHaveLength(1);
    expect(urls.filter((url) => url.hostname === "www.protondb.com")).toHaveLength(8);
    expect(urls.filter((url) => url.hostname === "store.steampowered.com")).toHaveLength(0);
    expect(urls.filter((url) => url.searchParams.has("key"))).toHaveLength(2);
  });

  it("chunks bulk jobs and does no per-title enrichment during a backfill", async () => {
    const urls = stubSteam((chunk) => chunk.map(item));
    const results = await fetchSteamStoreMetadataForAppIds(ids);
    expect(results.metadataByAppId.size).toBe(40);
    expect(urls.filter((url) => url.pathname.includes("/GetItems/"))).toHaveLength(2);
    expect(urls.every((url) => url.hostname === "api.steampowered.com")).toBe(true);
  });
});
