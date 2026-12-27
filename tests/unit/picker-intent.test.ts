import { describe, expect, it } from "vitest";

import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { pickerSetup } from "@/lib/backlog/play-filters";
import { suggestGames } from "@/lib/backlog/play-suggestions";
import type { GameSummary } from "@/lib/backlog/types";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const now = new Date("2026-12-27T12:00:00Z");
const old = new Date("2018-11-05T12:00:00Z");
const pc = { device: "pc", minutes: 15 } as const;

function library(...rows: Partial<GameSummary>[]) {
  return buildPlayLibrary(rows.map((row, i) => ({
    ...game({ id: String(i), steamAppId: 10 + i, queueRank: (i + 1) * 1000 }), ...row,
  })), defaultSettings(), now).items;
}

describe("picker intent", () => {
  it("does not reward losing an estimate or just crossing the old four-session boundary", () => {
    const score = (mainStoryHours: number | null) =>
      suggestGames(library({ mainStoryHours }), { ...pc, minutes: 120 }).picks[0].score;
    expect(score(3.1)).toBeGreaterThanOrEqual(score(null));
    expect(score(8)).toBeGreaterThanOrEqual(score(8.1));
  });

  it("prioritizes recent play over a stale session or a brief launch on a short break", () => {
    const score = (lastPlayed: Date, playtimeMinutes: number) =>
      suggestGames(library({ lastPlayed, playtimeMinutes }), pc).picks[0].score;
    expect(score(now, 45)).toBeGreaterThan(score(old, 45));
    expect(score(now, 45)).toBeGreaterThan(score(now, 1));
  });

  it("uses explicit setup tags without removing VR titles or assuming optional VR is required", () => {
    const score = (tags: string[], minutes: 15 | 120 = 15) => suggestGames(
      library({ installed: true, ...pickerSetup(tags) }), { ...pc, minutes }).picks[0].score;
    expect(score(["VR Only"])).toBeLessThan(score([]));
    expect(score(["VR Supported", "Tracked Controller Support"])).toBe(score([]));
    expect(score(["Save Anytime"])).toBeGreaterThan(score([]));
    expect(score(["Save Anytime"], 120)).toBe(score([], 120));
    expect(pickerSetup(["Local Co-Op"]).coopAccess).toBe("local");
    expect(pickerSetup(["Local Co-Op", "Online Co-op"]).coopAccess).toBe("online");
    expect(pickerSetup(["Remote Play Together"]).coopAccess).toBeNull();
  });

  it("keeps idle titles eligible without treating recently logged hours as active play", () => {
    const played = { lastPlayed: now, playtimeMinutes: 1000 };
    const pick = (tags: string[]) => suggestGames(library({ ...played, ...pickerSetup(tags) }), pc).picks[0];
    expect(pick(["Idler"]).score).toBeLessThan(pick([]).score);
    expect(pick(["Idler"]).reason).toContain("background");
  });

  it("retains old rotations while only rewarding an easy return with recent evidence or a note", () => {
    const active = { currentRotation: true, queueRank: null, playtimeMinutes: 60, lastPlayed: old };
    const data = library(active, { ...active, resumeNote: "Past the bridge" });
    const result = suggestGames(data, { ...pc, intent: "continue" });
    expect(result.picks.map(p => p.game.id)).toEqual(["1", "0"]);
    expect(result.picks[0].reason).toContain("resume note");
    expect(result.picks[1].reason).toContain("2018");
  });

  it("keeps three strong candidates ahead of a distant uninstalled discovery", () => {
    const strong = { installed: true, personalInterest: "high", playtimeMinutes: 45, lastPlayed: now } as const;
    const items = library(strong, strong, strong, { installed: false, personalInterest: "unknown", mainStoryHours: 0.4 });
    const result = suggestGames(items, { ...pc, minutes: 30, intent: "balanced" });
    expect(result.picks.map(p => p.game.id).sort()).toEqual(["0", "1", "2"]);
    expect(result.total).toBe(4);
  });

  it("distinguishes a return point from an old trial without overriding personal status", () => {
    const items = library(
      { status: "in_progress" }, { resumeNote: "Past the bridge" }, { bedtimeTried: true },
      { playtimeMinutes: 10, lastPlayed: now }, { currentRotation: true, queueRank: null, playtimeMinutes: 10, lastPlayed: old },
      { lastPlayed: old, playtimeMinutes: 5 }, { lastPlayed: now, playtimeMinutes: 1 },
      { playedOnMac: true }, { lastPlayed: old }, { playtimeMinutes: 1 }, { resumeNote: "  " },
    );
    const original = structuredClone(items);
    const returns = [0, 3].flatMap(offset =>
      suggestGames(items, { ...pc, intent: "continue", offset }).picks.map(p => p.game.id));
    expect(returns.sort()).toEqual(["0", "1", "2", "3", "4"]);
    expect(suggestGames(items, { ...pc, intent: "new" }).picks.map(p => p.game.id)).toEqual(["10"]);
    expect(suggestGames(items.slice(5, 10), { ...pc, intent: "continue" }).total).toBe(0);
    expect(suggestGames(items.slice(0, 10), { ...pc, intent: "new" }).total).toBe(0);
    expect(items).toEqual(original);
  });

  it.each(["balanced", "continue", "new", "surprise"] as const)("respects exclusions in %s mode", intent => {
    const exclusions: Partial<GameSummary>[] = [
      { queueRank: null }, { status: "completed" }, { status: "dnf" }, { status: "wont_complete" },
      { status: "done_for_now" }, { status: "parked" }, { parkedForLater: true },
      { syncState: "ignored" }, { syncState: "missing_from_latest_sync" },
      { rotationSkipUntil: new Date("2026-12-28T12:00:00Z") }, { deferUntilGameId: "other" },
      { coopRotation: true, queueRank: null },
    ];
    const history = intent === "continue" ? { playtimeMinutes: 50, lastPlayed: now } : {};
    const items = library(...exclusions.map(row => ({ ...history, ...row })), history);
    const result = suggestGames(items, { ...pc, intent, seed: 42 });
    expect(result.total).toBe(1);
    expect(result.picks[0].game.id).toBe(String(exclusions.length));
    expect(suggestGames(items, { ...pc, intent, device: "deck", seed: 42 }).total).toBe(0);
    expect(suggestGames(items, { ...pc, intent, device: "mac", seed: 42 }).total).toBe(0);
  });

  it("keeps the pin, stable pages and the selected game on return from a surprise", () => {
    const items = library({ queueRank: 1 }, ...Array.from({ length: 12 }, () => ({})));
    const before = structuredClone(items);
    const options = { ...pc, intent: "surprise", seed: 123 } as const;
    const pages = (seed: number) => [0, 3, 6, 9, 12].flatMap(offset =>
      suggestGames(items, { ...options, seed, offset }).picks.map(p => p.game.id));
    const first = pages(options.seed);
    expect(first[0]).toBe("0");
    expect(first).toHaveLength(items.length);
    expect(new Set(first)).toEqual(new Set(items.map(g => g.id)));
    expect(pages(options.seed)).toEqual(first);
    expect(pages(987)).not.toEqual(first);
    const returned = suggestGames(items, { ...options, anchorId: first[7] });
    expect(returned.offset).toBe(6);
    expect(returned.picks.map(p => p.game.id)).toEqual(first.slice(6, 9));
    expect(items).toEqual(before);
  });
});
