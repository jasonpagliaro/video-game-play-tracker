import { afterEach, describe, expect, it, vi } from "vitest";

import { parseSteamIdentifier } from "@/lib/steam/identifier";
import { buildSteamLibraryPreview, normalizeSteamOwnedGame } from "@/lib/steam/library";
import { fetchSteamLibraryPreview, fetchSteamStoreMetadataForAppIds, selectEnrichmentIds } from "@/lib/steam/client";
import { normalizeSteamStoreAppMetadata, readSteamMacSupport } from "@/lib/steam/metadata";
import { fetchMacPlatforms, MAC_LOOKUP_LIMIT } from "@/lib/steam/store-browse";

const steamid64 = "76561197960287930";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Steam identifier parsing", () => {
  it("accepts a SteamID64", () => {
    expect(parseSteamIdentifier(steamid64)).toEqual({
      kind: "steamid64",
      steamid64,
      original: steamid64,
    });
  });

  it("accepts profile URLs", () => {
    expect(parseSteamIdentifier(`https://steamcommunity.com/profiles/${steamid64}/`)).toMatchObject({
      kind: "steamid64",
      steamid64,
    });
  });

  it("accepts vanity URLs and raw vanity names", () => {
    expect(parseSteamIdentifier("https://steamcommunity.com/id/example_user/")).toMatchObject({
      kind: "vanity",
      vanity: "example_user",
    });
    expect(parseSteamIdentifier("example-user")).toMatchObject({
      kind: "vanity",
      vanity: "example-user",
    });
  });

  it("converts SteamID2 and SteamID3 to SteamID64", () => {
    expect(parseSteamIdentifier("STEAM_1:0:11101")).toMatchObject({
      kind: "steamid64",
      steamid64,
    });
    expect(parseSteamIdentifier("[U:1:22202]")).toMatchObject({
      kind: "steamid64",
      steamid64,
    });
  });

  it("rejects non-profile Steam URLs", () => {
    expect(() => parseSteamIdentifier("https://store.steampowered.com/app/220/HalfLife_2/")).toThrow(
      "Only steamcommunity.com profile URLs are supported.",
    );
    expect(() => parseSteamIdentifier("https://steamcommunity.com/groups/example")).toThrow(
      "Only individual Steam profile URLs are supported.",
    );
  });
});

describe("Steam library normalization", () => {
  it("normalizes owned-game payloads", () => {
    const result = normalizeSteamOwnedGame(
      {
        appid: 220,
        name: "Half-Life 2",
        playtime_forever: 123,
        playtime_windows_forever: 120,
        playtime_mac_forever: 2,
        playtime_linux_forever: 1,
        rtime_last_played: 1_700_000_000,
      },
      steamid64,
    );

    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.normalized.steamAppId).toBe(220);
    expect(result.normalized.title).toBe("Half-Life 2");
    expect(result.normalized.playtimeMinutes).toBe(123);
    expect(result.normalized.playtimeWindowsMinutes).toBe(120);
    expect(result.normalized.playtimeMacMinutes).toBe(2);
    expect(result.normalized.macSupported).toBeNull();
    expect(result.normalized.lastPlayed?.toISOString()).toBe("2023-11-14T22:13:20.000Z");
    expect(result.normalized.rawImportMetadata.source).toBe("steam_library");
  });

  it("auto-sorts known open-ended Steam library titles", () => {
    const result = normalizeSteamOwnedGame(
      {
        appid: 553850,
        name: "Helldivers 2",
        playtime_forever: 360,
      },
      steamid64,
    );

    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.normalized.completionType).toBe("live_service");
    expect(result.normalized.backlogSlot).toBe("parking_lot");
  });

  it("builds previews without treating empty libraries as missing-safe updates", () => {
    const preview = buildSteamLibraryPreview({
      identifier: steamid64,
      account: {
        steamid64,
        displayName: "Test User",
        customProfileId: null,
        profileUrl: `https://steamcommunity.com/profiles/${steamid64}/`,
      },
      games: [],
    });

    expect(preview.privateOrEmpty).toBe(true);
    expect(preview.validCount).toBe(0);
    expect(preview.skippedCount).toBe(0);
    expect(preview.metadataEnrichedCount).toBe(0);
    expect(preview.metadataFailedCount).toBe(0);
    expect(preview.deckPlayabilityEnrichedCount).toBe(0);
    expect(preview.deckPlayabilityFailedCount).toBe(0);
    expect(preview.rows).toEqual([]);
  });

  it("skips malformed owned-game rows without crashing", () => {
    const preview = buildSteamLibraryPreview({
      identifier: steamid64,
      account: {
        steamid64,
        displayName: "Test User",
        customProfileId: null,
        profileUrl: null,
      },
      games: [{ appid: 10, name: "Valid Game" }, { appid: 20 }],
    });

    expect(preview.rowCount).toBe(2);
    expect(preview.validCount).toBe(1);
    expect(preview.skippedCount).toBe(1);
    expect(preview.rows[1]?.valid).toBe(false);
  });

  it("enriches owned games with Steam Store metadata", () => {
    const metadata = normalizeSteamStoreAppMetadata({
      genres: [{ description: "Action" }],
      categories: [{ description: "Single-player" }],
      release_date: { coming_soon: false, date: "Nov 16, 2004" },
      reviews: { summary_filtered: { review_count: 230, percent_positive: 96 } },
    });
    expect(metadata).not.toBeNull();

    const preview = buildSteamLibraryPreview({
      identifier: steamid64,
      account: {
        steamid64,
        displayName: "Test User",
        customProfileId: null,
        profileUrl: null,
      },
      games: [{ appid: 220, name: "Half-Life 2", playtime_forever: 123 }],
      storeMetadataByAppId: new Map([[220, metadata!]]),
    });

    expect(preview.metadataEnrichedCount).toBe(1);
    expect(preview.metadataFailedCount).toBe(0);
    expect(preview.rows[0]?.normalized?.genres).toEqual(["Action"]);
    expect(preview.rows[0]?.normalized?.tags).toEqual(["Single-player"]);
    expect(preview.rows[0]?.normalized?.releaseYear).toBe(2004);
    expect(preview.rows[0]?.normalized?.steamReviewScore).toBe(96);
    expect(preview.rows[0]?.normalized?.backlogSlot).toBe("action");
    expect(preview.rows[0]?.normalized?.rawImportMetadata.store).toMatchObject({
      release_date: { date: "Nov 16, 2004" },
    });
  });

  it("keeps owned-game normalization valid when Store metadata fails", () => {
    const preview = buildSteamLibraryPreview({
      identifier: steamid64,
      account: {
        steamid64,
        displayName: "Test User",
        customProfileId: null,
        profileUrl: null,
      },
      games: [{ appid: 10, name: "Valid Game", playtime_forever: 0 }],
      metadataFailedAppIds: new Set([10]),
    });

    expect(preview.validCount).toBe(1);
    expect(preview.metadataEnrichedCount).toBe(0);
    expect(preview.metadataFailedCount).toBe(1);
    expect(preview.rows[0]?.normalized?.title).toBe("Valid Game");
  });

  it("enriches owned games with Steam Deck playability metadata", () => {
    const updatedAt = new Date("2026-06-27T00:00:00Z");
    const preview = buildSteamLibraryPreview({
      identifier: steamid64,
      account: {
        steamid64,
        displayName: "Test User",
        customProfileId: null,
        profileUrl: null,
      },
      games: [{ appid: 227580, name: "10,000,000", playtime_forever: 10 }],
      deckPlayabilityByAppId: new Map([
        [
          227580,
          {
            steamDeckCompatibilityCategory: "playable",
            steamDeckCompatibilityItems: [
              {
                status: "warning",
                label: "Native resolution is not the default",
                locToken: "#SteamDeckVerified_TestResult_NativeResolutionNotDefault",
                rawDisplayType: 3,
              },
            ],
            protondbTier: "platinum",
            protondbConfidence: "low",
            protondbScore: 0.51,
            protondbReportCount: 6,
            deckPlayabilityUpdatedAt: updatedAt,
            deckPlayabilityRaw: { steam: { resolved_category: 2 }, protondb: { tier: "platinum" } },
          },
        ],
      ]),
    });

    expect(preview.deckPlayabilityEnrichedCount).toBe(1);
    expect(preview.deckPlayabilityFailedCount).toBe(0);
    expect(preview.rows[0]?.normalized?.steamDeckCompatibilityCategory).toBe("playable");
    expect(preview.rows[0]?.normalized?.steamDeckCompatibilityItems?.[0]?.status).toBe("warning");
    expect(preview.rows[0]?.normalized?.protondbTier).toBe("platinum");
    expect(preview.rows[0]?.normalized?.deckPlayabilityUpdatedAt).toBe(updatedAt);
    expect(preview.rows[0]?.normalized?.rawImportMetadata.deck_playability).toEqual({
      steam: { resolved_category: 2 },
      protondb: { tier: "platinum" },
    });
  });
});

describe("Steam Store metadata", () => {
  it.each([true, false])("carries explicit Mac support (%s) through Store Browse, compact evidence and ownership", (mac) => {
    const store = { appid: 1, platforms: { mac } };
    const metadata = normalizeSteamStoreAppMetadata(store, { categories: new Map(), tags: new Map() });
    expect(metadata?.macSupported).toBe(mac);
    expect(readSteamMacSupport(metadata?.raw)).toBe(mac);
    expect(readSteamMacSupport(store)).toBe(mac);
    const owned = normalizeSteamOwnedGame({ appid: 1, name: "Test" }, steamid64, metadata!);
    expect(owned).toMatchObject({ valid: true, normalized: { macSupported: mac } });
  });

  it("preserves unknown Mac status on missing or malformed evidence, even with a Deck rating", () => {
    for (const platforms of [null, {}, { mac: "false", windows: true }, { mac: 1 }, { steam_deck_compat_category: 3 }]) {
      const metadata = normalizeSteamStoreAppMetadata({ genres: [{ description: "RPG" }], platforms });
      expect(metadata?.macSupported).toBeNull();
    }
  });

  it("uses explicit platform listings from requested, visible, successful apps only", async () => {
    const item = (appid: number) => ({ appid, id: appid, item_type: 0, success: 1, platforms: { windows: true } });
    const request = vi.fn(async (url: URL) => {
      expect(url.hostname).toBe("api.steampowered.com");
      expect([...url.searchParams.keys()]).toEqual(["input_json"]);
      const input = JSON.parse(url.searchParams.get("input_json")!);
      expect(input.ids).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map(appid => ({ appid })));
      expect(input.data_request).toEqual({ include_platforms: true });
      return Response.json({ response: { store_items: [
        { ...item(1), platforms: { windows: true, mac: true } }, item(2),
        { ...item(3), platforms: { steamos_linux: true } }, { ...item(4), success: 15 },
        { ...item(5), visible: false }, { ...item(6), id: 9 }, { ...item(7), item_type: 1 },
        { ...item(8), platforms: {} }, item(9),
      ] } });
    });
    vi.stubGlobal("fetch", request);
    const result = await fetchMacPlatforms([1, 2, 3, 4, 5, 6, 7, 8, 1, 0, -1, NaN, 2.1]);
    expect(result).toEqual(new Map([[1, true], [2, false], [3, false]]));
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("caps the work in a platform request and stops on the first provider error", async () => {
    const ids = Array.from({ length: MAC_LOOKUP_LIMIT + 50 }, (_, index) => index + 1);
    const request = vi.fn(async (url: URL) => {
      const input = JSON.parse(url.searchParams.get("input_json")!);
      return Response.json({ response: { store_items: input.ids.map(({ appid }: { appid: number }) =>
        ({ appid, success: 1, platforms: { mac: true } })) } });
    });
    vi.stubGlobal("fetch", request);
    expect((await fetchMacPlatforms(ids)).size).toBe(MAC_LOOKUP_LIMIT);
    expect(request).toHaveBeenCalledTimes(MAC_LOOKUP_LIMIT / 32);
    request.mockClear().mockResolvedValueOnce(Response.json({ response: {
      store_items: [{ appid: 1, success: 1, platforms: { mac: false } }],
    } })).mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect(await fetchMacPlatforms(ids)).toEqual(new Map([[1, false]]));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("bounds optional lookups and prioritizes new titles even at the end of a large library", () => {
    const oldIds = Array.from({ length: 5000 }, (_, i) => i + 1);
    const ids = [...oldIds, 5001, 5001, 5002, -1, NaN];
    expect(selectEnrichmentIds(ids, new Set(oldIds), 0)).toEqual([5001, 5002, 1, 2, 3, 4, 5, 6]);
    expect(selectEnrichmentIds(ids, new Set(oldIds), 86_400_000)).toEqual([5001, 5002, 9, 10, 11, 12, 13, 14]);
  });

  it("rejects incomplete ownership responses before they can mark titles as missing", async () => {
    vi.stubEnv("STEAM_API_KEY", "test");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      response: { game_count: 2, games: [{ appid: 1, name: "Only one" }] },
    })));
    await expect(fetchSteamLibraryPreview(steamid64)).rejects.toThrow(/incomplete library/);
  });

  it("never treats Metacritic as a Steam review percentage", () => {
    expect(
      normalizeSteamStoreAppMetadata({
        genres: [{ description: "RPG" }, { description: "Simulation" }],
        categories: [{ description: "Online Co-op" }],
        release_date: { coming_soon: false, date: "Feb 26, 2016" },
        metacritic: { score: 89 },
      }),
    ).toMatchObject({
      genres: ["RPG", "Simulation"],
      tags: ["Online Co-op"],
      releaseYear: 2016,
      steamReviewScore: null,
    });
  });

  it("treats Store fetch failures as per-app metadata misses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("rate limited", { status: 429 })),
    );

    const result = await fetchSteamStoreMetadataForAppIds([220, 413150]);

    expect(result.metadataByAppId.size).toBe(0);
    expect([...result.failedAppIds].sort((a, b) => a - b)).toEqual([220, 413150]);
  });
});
