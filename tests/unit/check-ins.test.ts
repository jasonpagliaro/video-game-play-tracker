import { describe, expect, it } from "vitest";
import { checkInRequest, isCheckInDue } from "@/lib/backlog/check-ins";
import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const now = new Date("2026-12-26T12:00:00Z");
const settings = { ...defaultSettings(), checkinIntervalDays: 7, checkinIntervalHoursPlayed: 2 };
const entry = { id: "previous", date: now.getTime(), minutes: 360, decision: "continue" } as const;
const input = {
  gameId: "11111111-1111-4011-8011-111111111111",
  expectedStatus: "in_progress", expectedCoop: false, expectedLastId: null, decision: "continue",
};

describe("active game check-ins", () => {
  it("allows a plain decision without inventing ratings, and trims optional fields", () => {
    expect(checkInRequest.parse(input)).toEqual(input);
    expect(checkInRequest.parse({ ...input, milestone: "  Got a map   ", notes: " New route ", fun: 5 }))
      .toMatchObject({ milestone: "Got a map", notes: "New route", fun: 5 });
    expect(checkInRequest.safeParse({ ...input, decision: "dnf", reason: "  " }).success).toBe(false);
  });

  it("rejects invalid ratings, oversized entries, stale-state omissions and server-owned fields", () => {
    for (const invalid of [
      { fun: 0 }, { friction: 6 }, { desire: 1.5 }, { decision: "start" }, { notes: "x".repeat(501) },
      { milestone: "x".repeat(121) }, { expectedLastId: undefined }, { expectedCoop: undefined },
      { userId: input.gameId }, { queueRank: 1 }, { playtimeMinutes: 5 }, { gameId: "missing" },
    ]) expect(checkInRequest.safeParse({ ...input, ...invalid }).success).toBe(false);
  });

  it("uses elapsed days or newly recorded playtime for active games only", () => {
    const active = { ...game({ currentRotation: true, playtimeMinutes: 479 }), checkIn: entry };
    expect(isCheckInDue(active, settings, now)).toBe(false);
    expect(isCheckInDue({ ...active, playtimeMinutes: 480 }, settings, now)).toBe(true);
    const week = new Date(now.getTime() + 7 * 86_400_000);
    const items = buildPlayLibrary([active, { ...active, id: "coop", currentRotation: false, coopRotation: true },
      { ...active, id: "queued", currentRotation: false, queueRank: 1000 }], settings, week).items;
    expect(items.map(item => item.checkInDue)).toEqual([true, true, false]);
    expect(items[0].checkIn).toEqual(entry);
  });

  it("doesn't treat lifetime hours as time played this week", () => {
    const active = { ...game({ currentRotation: true, playtimeMinutes: 4000 }), dateStarted: now };
    expect(isCheckInDue(active, settings, now)).toBe(false);
    expect(isCheckInDue({ ...active, checkIn: { ...entry, minutes: null } }, settings, now)).toBe(false);
    expect(isCheckInDue({ ...active, dateStarted: new Date("2026-12-01") }, settings, now)).toBe(true);
  });
});
