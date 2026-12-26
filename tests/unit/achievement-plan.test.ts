import { describe, expect, it } from "vitest";
import { coversImport, planAchievements } from "@/lib/steam/achievement-plan";
import { ACHIEVEMENT_BATCH_SIZE } from "@/lib/steam/achievements";

const now = new Date("2026-12-26T06:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - 3600000 * hours);
const game = (appId: number) => ({
  appId, minutes: 0, lastPlayed: null, rank: null, current: false,
  previousMinutes: null, previousPlayed: null, attemptedAt: null, state: null,
});
const checked = { ...game(1), minutes: 15, previousMinutes: 15, state: "ok" as const, attemptedAt: ago(2) };

describe("Steam achievement priority", () => {
  it("prioritizes current, changed, recent, played and queue-front games without sorting the queue", () => {
    const games = [game(1), { ...game(2), minutes: 123 }, { ...game(3), minutes: 6, lastPlayed: ago(1) },
      { ...game(4), current: true }, { ...checked, appId: 5, minutes: 16 }, { ...game(6), rank: 2 }];
    expect(planAchievements(games, now).map(g => g.appId)).toEqual([4, 5, 3, 2, 6, 1]);
    expect(games.map(g => g.appId)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("reserves backfill capacity when there is a lot of new play", () => {
    const busy = Array.from({ length: 20 }, (_, i) => ({ ...game(i + 1), current: true }));
    const games = [...busy, ...Array.from({ length: 20 }, (_, i) => game(i + 100))];
    const batch = planAchievements(games, now);
    expect(batch).toHaveLength(ACHIEVEMENT_BATCH_SIZE);
    expect(batch.filter(row => !row.current)).toHaveLength(6);
  });

  it("keeps making progress on both retries and first checks", () => {
    const retries = Array.from({ length: 20 }, (_, i) => ({
      ...checked, appId: i + 100, attemptedAt: ago(24), state: "retry" as const,
    }));
    const firstChecks = Array.from({ length: 20 }, (_, i) => game(i + 1));
    const plan = planAchievements([...firstChecks, ...retries], now);
    expect(plan.filter(row => row.state === "retry")).toHaveLength(2);
    expect(plan.filter(row => !row.attemptedAt)).toHaveLength(10);
  });

  it("avoids fresh checks, then retries errors and periodically revisits unchanged or unsupported games", () => {
    const quiet = { ...checked, attemptedAt: ago(24) };
    expect(planAchievements([checked, quiet, { ...quiet, state: "unavailable" },
      { ...checked, state: "private" }, { ...checked, current: true }], now)).toEqual([]);
    for (const row of [{ ...quiet, state: "retry" as const }, { ...quiet, current: true },
      { ...checked, lastPlayed: ago(1) }, { ...checked, attemptedAt: ago(31 * 24) },
      { ...checked, state: "unavailable" as const, attemptedAt: ago(91 * 24) }]) {
      expect(planAchievements([row], now)).toEqual([row]);
    }
  });

  it("retains stronger CSV evidence and allows more achievements to be added to a game", () => {
    const csv = { achievementsUnlocked: 4, achievementsTotal: 5, achievementPercent: 80 };
    expect(coversImport(csv, 3, 5)).toBe(false);
    expect(coversImport(csv, 4, 4)).toBe(false);
    expect(coversImport(csv, 4, 6)).toBe(true);
    expect(coversImport({ ...csv, achievementsUnlocked: null, achievementsTotal: null }, 2, 5)).toBe(false);
  });
});
