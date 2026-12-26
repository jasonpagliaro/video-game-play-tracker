import { describe, expect, it } from "vitest";

import {
  extractSteamDeckCompatibilityFromHtml,
  normalizeProtonDbSummary,
} from "@/lib/steam/deck-playability-fetch";
import {
  assessDeck,
  deckPickNote,
  getDeckExperienceLabel,
  normalizeSteamDeckCompatibilityCategory,
} from "@/lib/steam/deck-playability";

describe("Steam Deck playability metadata", () => {
  it("maps Steam compatibility category values and labels known criteria tokens", () => {
    const html =
      '<div data-deckcompatibility="{&quot;appid&quot;:227580,&quot;resolved_category&quot;:2,&quot;resolved_items&quot;:[{&quot;display_type&quot;:3,&quot;loc_token&quot;:&quot;#SteamDeckVerified_TestResult_NativeResolutionNotDefault&quot;},{&quot;display_type&quot;:4,&quot;loc_token&quot;:&quot;#SteamDeckVerified_TestResult_DefaultControllerConfigFullyFunctional&quot;}]}"></div>';

    const parsed = extractSteamDeckCompatibilityFromHtml(html);

    expect(parsed?.category).toBe("playable");
    expect(parsed?.items).toEqual([
      {
        status: "warning",
        label: "Native resolution is not the default",
        locToken: "#SteamDeckVerified_TestResult_NativeResolutionNotDefault",
        rawDisplayType: 3,
      },
      {
        status: "pass",
        label: "Default controller config works",
        locToken: "#SteamDeckVerified_TestResult_DefaultControllerConfigFullyFunctional",
        rawDisplayType: 4,
      },
    ]);
    expect(parsed?.raw.resolved_category).toBe(2);
  });

  it("handles category text, unknown values, missing payloads, and malformed payloads", () => {
    expect(normalizeSteamDeckCompatibilityCategory(0)).toBe("unknown");
    expect(normalizeSteamDeckCompatibilityCategory(1)).toBe("unsupported");
    expect(normalizeSteamDeckCompatibilityCategory(2)).toBe("playable");
    expect(normalizeSteamDeckCompatibilityCategory(3)).toBe("verified");
    expect(normalizeSteamDeckCompatibilityCategory("Steam Deck Verified")).toBe("verified");
    expect(normalizeSteamDeckCompatibilityCategory("not evaluated")).toBe("unknown");
    expect(extractSteamDeckCompatibilityFromHtml("<div></div>")).toBeNull();
    expect(extractSteamDeckCompatibilityFromHtml('<div data-deckcompatibility="{&quot;broken&quot;"></div>')).toBeNull();
  });

  it("normalizes ProtonDB aggregate summaries", () => {
    const summary = normalizeProtonDbSummary({
      bestReportedTier: "platinum",
      confidence: "strong",
      score: 0.78,
      tier: "gold",
      total: 2066,
      trendingTier: "platinum",
    });

    expect(summary).toMatchObject({
      tier: "gold",
      confidence: "strong",
      score: 0.78,
      reportCount: 2066,
    });
  });

  const now = new Date("2026-12-26T00:00:00Z");
  const linux = {
    steamDeckCompatibilityCategory: null, protondbTier: "gold", protondbConfidence: "strong",
    protondbReportCount: 27, protondbCheckedAt: now.toISOString(),
  };

  it.each(["good", "strong", "Moderate"])("keeps %s Linux confidence separate from Deck compatibility", confidence => {
    expect(assessDeck({ ...linux, protondbConfidence: confidence }, now).label).toBe("Linux rating only");
    expect(assessDeck({ ...linux, steamDeckCompatibilityCategory: "verified" }, now).label).toBe("Verified by Steam");
    expect(assessDeck({ ...linux, steamDeckCompatibilityCategory: "playable" }, now).label).toBe("Playable with caveats");
  });

  it.each([{ protondbConfidence: "low" }, { protondbConfidence: null }, { protondbConfidence: "inadequate" },
    { protondbReportCount: 1 }, { protondbReportCount: null }])("qualifies limited evidence %o", weak => {
    expect(assessDeck({ ...linux, ...weak }, now).label).toBe("Limited Linux evidence");
  });

  it("keeps empty and pending reports neutral", () => {
    expect(assessDeck({ ...linux, protondbReportCount: 0 }, now).label).toBe("Deck status unknown");
    expect(assessDeck({ ...linux, protondbTier: "pending" }, now).label).toBe("Linux rating pending");
    expect(assessDeck({ ...linux, protondbTier: "n/a" }, now).label).toBe("Deck status unknown");
    expect(assessDeck({ ...linux, protondbTier: null, steamDeckCompatibilityCategory: "unsupported" }, now).label)
      .toBe("Unsupported by Steam");
  });

  it("flags differences both ways without turning low confidence into a verdict", () => {
    expect(assessDeck({ ...linux, steamDeckCompatibilityCategory: "unsupported", protondbConfidence: "low" }, now))
      .toMatchObject({ differs: true, communityNote: "Limited evidence" });
    expect(assessDeck({ ...linux, steamDeckCompatibilityCategory: "unsupported", protondbReportCount: 0 }, now).differs).toBe(false);
    expect(deckPickNote({ ...linux, steamDeckCompatibilityCategory: "verified", protondbTier: "borked" }, now))
      .toBe("Linux reports differ");
    expect(assessDeck({ ...linux, steamDeckCompatibilityCategory: "playable", protondbTier: "bronze" }, now).differs).toBe(true);
    expect(assessDeck({ ...linux, steamDeckCompatibilityCategory: "playable", protondbTier: "silver" }, now).differs).toBe(false);
  });

  it("ages checks independently, even when a newer shared timestamp exists", () => {
    const old = new Date(now.getTime() - 90 * 86400000);
    const game = { ...linux, steamDeckCompatibilityCategory: "verified" as const, deckPlayabilityUpdatedAt: now };
    expect(assessDeck({ ...game, protondbCheckedAt: old.toISOString() }, now))
      .toMatchObject({ steamOld: false, communityOld: true });
    expect(assessDeck({ ...game, steamDeckCheckedAt: old.toISOString() }, now))
      .toMatchObject({ steamOld: true, communityOld: false });
    expect(assessDeck({ ...game, protondbCheckedAt: null, deckPlayabilityUpdatedAt: old }, now))
      .toMatchObject({ steamOld: true, communityOld: true });
    expect(deckPickNote({ ...game, steamDeckCheckedAt: old.toISOString() }, now)).toBe("Older Steam rating");
    expect(getDeckExperienceLabel({ ...linux, protondbCheckedAt: old.toISOString() }, now)).toContain("Older Linux data");
  });
});
