import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractSteamDeckCompatibilityFromHtml,
  fetchDeckPlayabilityForAppIds,
  normalizeProtonDbSummary,
} from "@/lib/steam/deck-playability-fetch";
import type { SteamStoreMetadata } from "@/lib/steam/metadata";

const html = '<div data-deckcompatibility="{&quot;appid&quot;:10,&quot;resolved_category&quot;:3}"></div>';
const store: SteamStoreMetadata = {
  steamDeckCompatibilityCategory: "playable",
  genres: null, tags: null, steamReviewScore: null, steamReviewSummary: null, releaseYear: null, raw: {},
};

describe("Deck source evidence", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("requires an aggregate tier and distinguishes missing numbers from actual zeroes", () => {
    expect(normalizeProtonDbSummary({ bestReportedTier: "gold", trendingTier: "platinum", total: 11 })).toBeNull();
    expect(normalizeProtonDbSummary({ tier: "pending", score: 1 })).toMatchObject({ tier: "pending", score: null });
    expect(normalizeProtonDbSummary({ tier: "unrecognized", confidence: "strong" })).toBeNull();
    expect(normalizeProtonDbSummary({ tier: "gold", score: null, total: null }))
      .toMatchObject({ tier: "gold", score: null, reportCount: null, confidence: null });
    expect(normalizeProtonDbSummary({ tier: "silver", score: false, total: "" }))
      .toMatchObject({ score: null, reportCount: null });
    expect(normalizeProtonDbSummary({ tier: "gold", score: 87, total: -1 }))
      .toMatchObject({ score: null, reportCount: null });
    expect(normalizeProtonDbSummary({ tier: "borked", score: 0, total: "0" }))
      .toMatchObject({ score: 0, reportCount: 0 });
  });

  it("only dates Steam in Store-only checks and leaves unknown ratings undated", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { playabilityByAppId } = await fetchDeckPlayabilityForAppIds([10, 20], {
      perAppLimit: 0, metadataByAppId: new Map<number, SteamStoreMetadata>([
        [10, store], [20, { ...store, steamDeckCompatibilityCategory: "unknown" }],
      ]),
    });
    expect(fetch).not.toHaveBeenCalled();
    const checked = playabilityByAppId.get(10)!;
    expect(checked.deckPlayabilityRaw?.steamDeckCheckedAt).toBe(checked.deckPlayabilityUpdatedAt!.toISOString());
    expect(checked.deckPlayabilityRaw).not.toHaveProperty("protondbCheckedAt");
    expect(playabilityByAppId.has(20)).toBe(false);
  });

  it("rejects another game's Steam page without dropping matching ProtonDB evidence", async () => {
    expect(extractSteamDeckCompatibilityFromHtml(html, 20)).toBeNull();
    expect(extractSteamDeckCompatibilityFromHtml(html, 10)?.category).toBe("verified");
    vi.stubGlobal("fetch", async (url: URL) => url.hostname === "store.steampowered.com"
      ? new Response(html) : Response.json({ tier: "silver", total: 1 }));
    const { playabilityByAppId } = await fetchDeckPlayabilityForAppIds([10, 20]);
    const both = playabilityByAppId.get(10)!;
    const date = both.deckPlayabilityUpdatedAt!.toISOString();
    expect(both.deckPlayabilityRaw).toMatchObject({ steamDeckCheckedAt: date, protondbCheckedAt: date });
    const community = playabilityByAppId.get(20)!;
    expect(community.steamDeckCompatibilityCategory).toBeNull();
    expect(community.deckPlayabilityRaw).not.toHaveProperty("steamDeckCheckedAt");
    expect(community.deckPlayabilityRaw?.protondbCheckedAt).toBe(community.deckPlayabilityUpdatedAt!.toISOString());
  });

  it("does not advance a prior community check for a partial summary", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ confidence: "strong", total: 25 }));
    const { playabilityByAppId } = await fetchDeckPlayabilityForAppIds([10], { metadataByAppId: new Map([[10, store]]) });
    expect(playabilityByAppId.get(10)?.deckPlayabilityRaw).not.toHaveProperty("protondbCheckedAt");
    expect(playabilityByAppId.get(10)?.protondbConfidence).toBeNull();
  });
});
