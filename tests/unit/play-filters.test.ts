import { describe, expect, it } from "vitest";

import { OPEN_ENDED_COMPLETION_TYPES } from "@/lib/backlog/constants";
import { EMPTY_FILTERS, matchesPlayFilters, supportsCoop } from "@/lib/backlog/play-filters";
import { buildPlayLibrary, getPlayLists } from "@/lib/backlog/play-library";
import type { GameSummary } from "@/lib/backlog/types";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

function playGame(overrides: Partial<GameSummary> = {}) {
  return buildPlayLibrary([{ ...game(), ...overrides }], defaultSettings()).items[0];
}

describe("co-op support", () => {
  it("recognizes explicit Steam features and tags, including local and online modes", () => {
    for (const tag of [
      "Co-op", "Online Co-Op", "LAN Co-op", "Shared/Split Screen Co-op", "Local Co-Op",
      "Co-op Campaign", "  online  coop ", "Cooperative",
    ]) {
      expect(supportsCoop(["Action", tag]), tag).toBe(true);
    }
  });

  it("does not assume multiplayer, a category or a rotation means co-op support", () => {
    expect(supportsCoop()).toBe(false);
    expect(supportsCoop(null)).toBe(false);
    expect(supportsCoop(["Multi-player", "Multiplayer", "Online PvP", "Remote Play Together",
      "Shared/Split Screen", "4 Player Local", "No co-op"])).toBe(false);
    const filters = { ...EMPTY_FILTERS, coop: true };
    expect(matchesPlayFilters(playGame({ coopRotation: true, backlogSlot: "coop" }), filters)).toBe(false);
    expect(matchesPlayFilters(playGame({ supportsCoop: true }), filters)).toBe(true);
  });
});

describe("play filters", () => {
  it("uses effective installation even if the snapshot disagrees", () => {
    const filters = { ...EMPTY_FILTERS, installed: true };
    for (const installed of [true, false]) {
      const item = playGame({ installed, installOverride: installed, detectedInstalled: !installed });
      expect(matchesPlayFilters(item, filters)).toBe(installed);
    }
  });

  it.each([
    [null, false, false],
    ["unknown", false, false],
    ["unsupported", false, false],
    ["playable", false, true],
    ["verified", true, true],
  ] as const)("uses only the official Deck status for %s", (category, verified, playable) => {
    const item = playGame({ steamDeckCompatibilityCategory: category, protondbTier: "platinum" });
    expect(item.deck).toBe(category ?? "unknown");
    expect(matchesPlayFilters(item, { ...EMPTY_FILTERS, deck: "verified" })).toBe(verified);
    expect(matchesPlayFilters(item, { ...EMPTY_FILTERS, deck: "playable" })).toBe(playable);
  });

  it("uses total game-specific hours with saved estimates first and an inclusive ceiling", () => {
    const item = playGame({ estimatedHours: 5.5, mainStoryHours: 3, playtimeMinutes: 300 });
    expect(item.finishHours).toBe(5.5);
    expect(matchesPlayFilters(item, { ...EMPTY_FILTERS, hours: 5.5 })).toBe(true);
    expect(matchesPlayFilters(item, { ...EMPTY_FILTERS, hours: 5 })).toBe(false);
    for (const estimatedHours of [null, 0, -2, Infinity, NaN]) {
      expect(playGame({ estimatedHours, mainStoryHours: 3 }).finishHours).toBe(3);
    }
  });

  it("excludes unknown durations, category defaults and open-ended games from hour limits", () => {
    const items = [
      playGame({ backlogSlot: "short" }),
      playGame({ mainStoryHours: -1 }),
      ...OPEN_ENDED_COMPLETION_TYPES.map((completionType) =>
        playGame({ completionType, estimatedHours: 2, mainStoryHours: 3 })),
    ];
    for (const item of items) {
      expect(item.finishHours).toBeNull();
      expect(matchesPlayFilters(item, { ...EMPTY_FILTERS, hours: 20 })).toBe(false);
      expect(matchesPlayFilters(item, EMPTY_FILTERS)).toBe(true);
    }
  });

  it("combines criteria while keeping the original queue order, positions and ranks", () => {
    const match = { ...game(), installed: true, supportsCoop: true,
      steamDeckCompatibilityCategory: "verified" as const, mainStoryHours: 5 };
    const library = buildPlayLibrary([
      { ...match, id: "Last", queueRank: 3000 },
      { ...match, id: "First", queueRank: 1000 },
      { ...match, id: "Hidden", queueRank: 2000, supportsCoop: false },
    ], defaultSettings());
    const { queue } = getPlayLists(library.items);
    const filters = { installed: true, coop: true, deck: "playable", hours: 5 } as const;
    const filtered = queue.filter((item) => matchesPlayFilters(item, filters));
    expect(filtered.map((item) => [item.id, item.queuePosition, item.queueRank])).toEqual([
      ["First", 1, 1000], ["Last", 3, 3000],
    ]);
    expect(queue.filter((item) => matchesPlayFilters(item, EMPTY_FILTERS)).map((item) => item.id))
      .toEqual(["First", "Hidden", "Last"]);
  });

  it("keeps raw metadata and tag lists out of the play library", () => {
    const source = { ...game(), tags: ["Co-op"], genres: ["Action"], deckPlayabilityRaw: { source: "raw" } };
    const [item] = buildPlayLibrary([source], defaultSettings()).items;
    expect(item).not.toHaveProperty("tags");
    expect(item).not.toHaveProperty("genres");
    expect(item).not.toHaveProperty("deckPlayabilityRaw");
  });
});
