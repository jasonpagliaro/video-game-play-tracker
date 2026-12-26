import { describe, expect, it } from "vitest";

import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { suggestGames } from "@/lib/backlog/play-suggestions";
import type { GameSummary } from "@/lib/backlog/types";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const now = new Date("2026-12-26T12:00:00Z");
const pc = { device: "pc", minutes: 30 } as const;

function library(...rows: Partial<GameSummary>[]) {
  return buildPlayLibrary(rows.map((row, i) => ({
    ...game({ id: String(i), queueRank: (i + 1) * 1000, steamAppId: 100 + i }), ...row,
  })), defaultSettings(), now).items;
}

describe("on-demand suggestions", () => {
  it("uses an actual Steam warning for Playable games without exposing raw data or adjusting positions", () => {
    const items = library({
      steamDeckCompatibilityCategory: "playable",
      steamDeckCompatibilityItems: ["ControllerGlyphsDoNotMatchDeckDevice", "InterfaceTextIsNotLegible"].map(token => ({
        status: "warning", label: "Old text", locToken: "#SteamDeckVerified_TestResult_" + token, rawDisplayType: 3,
      })),
      deckPlayabilityRaw: { private: "data" },
    }, { steamDeckCompatibilityCategory: "unsupported", protondbTier: "platinum" },
    { steamDeckCompatibilityCategory: "unknown", protondbTier: "gold" });
    const picks = suggestGames(items, { device: "deck", minutes: 30 }).picks;
    expect(picks).toHaveLength(1);
    expect(picks[0].game).toMatchObject({ deckNote: "Text may be hard to read", queuePosition: 1 });
    expect(picks[0].game).not.toHaveProperty("deckPlayabilityRaw");
    expect(items.map(game => game.queuePosition)).toEqual([1, 2, 3]);
  });

  it("pages through distinct explained picks without editing either queue or the player's decisions", () => {
    const items = library(
      { queueLocked: true, bedtimeRank: 2000, bedtimeImpression: "Try again" },
      { queueRank: 1 }, { rotationSkipCount: 2 }, { bedtimeRank: 1000 },
      { queueRank: null, currentRotation: true, resumeNote: "At the gate" },
    );
    const before = structuredClone(items);
    const first = suggestGames(items, pc);
    const next = suggestGames(items, { ...pc, offset: 3 });
    expect(first.total).toBe(5);
    expect(first.picks).toHaveLength(3);
    expect(first.picks[0].game.queueRank).toBe(1);
    expect(next.picks).toHaveLength(2);
    const all = [...first.picks, ...next.picks];
    expect(new Set(all.map(pick => pick.game.id)).size).toBe(5);
    for (const pick of all) expect(pick.reason.trim()).not.toBe("");
    expect(suggestGames(items, pc)).toEqual(first);
    expect(items).toEqual(before);
  });

  it("never fills empty slots with removed, unavailable, deferred or finished games", () => {
    const tomorrow = new Date("2026-12-27T12:00:00Z");
    const items = library(
      { queueRank: null }, { parkedForLater: true }, { status: "parked" }, { status: "completed" },
      { status: "dnf" }, { status: "done_for_now" }, { status: "wont_complete" },
      { syncState: "ignored" }, { syncState: "missing_from_latest_sync" },
      { queueRank: 1, rotationSkipUntil: tomorrow }, { deferUntilGameId: "other" },
      { currentRotation: true, queueRank: null, rotationSkipUntil: tomorrow },
      { currentRotation: true, queueRank: null, deferUntilGameId: "other" },
    );
    expect(suggestGames(items, pc).picks).toEqual([]);
    expect(suggestGames(library({ rotationSkipUntil: now }), pc).total).toBe(1);
  });

  it("includes the separate co-op rotation only when requested", () => {
    const items = library({ queueRank: null, coopRotation: true, supportsCoop: true });
    expect(suggestGames(items, pc).total).toBe(0);
    expect(suggestGames(items, { ...pc, coop: true }).total).toBe(1);
  });

  it("discovers new Mac options beyond the queue without suggesting existing or unavailable games", () => {
    const rows = library(
      { macSupported: true, queueRank: null }, { macSupported: true, queueLocked: true },
      { macSupported: true, bedtimeRank: 1000 }, { macSupported: null, playedOnMac: true },
      { macSupported: true, deferUntilGameId: "1" }, { macSupported: true, currentRotation: true },
      { macSupported: true, coopRotation: true }, { macSupported: true, syncState: "missing_from_latest_sync" },
      { macSupported: true, status: "parked" }, { macSupported: true, syncState: "ignored" },
      { macSupported: true, rotationSkipUntil: new Date("2027-01-01") },
    );
    const snapshot = structuredClone(rows);
    const result = suggestGames(rows, { ...pc, device: "mac", discovery: true });
    expect(result.picks.map(pick => pick.game.id).sort()).toEqual(["0", "1"]);
    expect(suggestGames(rows, { ...pc, discovery: true }).total).toBe(0);
    expect(rows).toEqual(snapshot);
  });

  it("requires explicit Mac support and keeps Bedtime-only entries off the PC", () => {
    const items = library(
      { macSupported: null, installed: true, playedOnMac: true },
      { macSupported: false, bedtimeRank: 1000 },
      { macSupported: true, bedtimeRank: 2000, queueRank: null },
      { macSupported: true, bedtimeRank: 3000, deferUntilGameId: "other" },
    );
    const mac = { ...pc, device: "mac" } as const;
    expect(suggestGames(items, mac).picks.map(p => p.game.id)).toEqual(["2"]);
    expect(suggestGames(items, { ...mac, bedtime: true }).total).toBe(1);
    expect(suggestGames(items, pc).picks.map(p => p.game.id)).not.toContain("2");
  });

  it("uses official Deck ratings even with strong unofficial evidence or a PC install", () => {
    const items = library(
      { steamDeckCompatibilityCategory: "unknown", protondbTier: "platinum" },
      { steamDeckCompatibilityCategory: "unsupported", installed: true },
      { steamDeckCompatibilityCategory: "verified" }, { steamDeckCompatibilityCategory: "playable" },
    );
    const { picks } = suggestGames(items, { device: "deck", minutes: null });
    expect(picks.map(p => p.game.deck).sort()).toEqual(["playable", "verified"]);
  });

  it("weighs interest, effective PC installation and short total estimates for a quick start", () => {
    for (const pair of [
      library({ personalInterest: "low" }, { personalInterest: "high" }),
      library({ installed: false, installOverride: false, detectedInstalled: true }, { installed: true }),
      library({ estimatedHours: 30, mainStoryHours: 0.25 }, { mainStoryHours: 0.5 }),
    ]) {
      expect(suggestGames(pair, pc).picks[0].game.id).toBe("1");
    }
  });

  it("changes the shortlist for a longer session without repeating a pick on the next page", () => {
    const data = library(
      { installed: true, lastPlayed: now }, { installed: true, playtimeMinutes: 70 },
      { installed: true, playtimeMinutes: 140 }, { mainStoryHours: 20 },
      { mainStoryHours: 0.5 }, { mainStoryHours: 0.2, personalInterest: "low" },
    );
    const picks = (minutes: 15 | 30 | 120, offset = 0) =>
      suggestGames(data, { ...pc, minutes, offset }).picks.map(p => p.game.id);
    expect(picks(15)).toEqual(["0", "1", "2"]);
    expect(picks(30)).toContain("4");
    expect(picks(120)).toContain("3");
    expect(new Set([...picks(30), ...picks(30, 3)]).size).toBe(6);
  });

  it("keeps estimates honest and recognizes Bedtime trials before Steam syncs", () => {
    const data = library(
      { mainStoryHours: 0.505 }, { completionType: "endless", estimatedHours: 0.25 },
      { bedtimeTried: true },
    );
    const { picks } = suggestGames(data, pc);
    expect(picks.some(p => p.reason.includes("fits your time"))).toBe(false);
    expect(picks.find(p => p.game.bedtimeTried)?.reason).toMatch(/tried this before/);
  });
});
