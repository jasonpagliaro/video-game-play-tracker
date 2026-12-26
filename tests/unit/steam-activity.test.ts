import { describe, expect, it } from "vitest";

import { hasFreshSteamActivity } from "@/lib/steam/activity";

const now = new Date("2026-12-25T20:00:00Z");
const previous = {
  steamid64Owner: "76561197960287930",
  syncState: "synced",
  status: "not_started",
  lastSeenInSyncAt: new Date("2026-12-24T20:00:00Z"),
  lastPlayed: new Date("2026-11-01T20:00:00Z"),
  playtimeMinutes: 100,
  currentRotation: false,
  coopRotation: false,
  parkedForLater: false,
  rotationSkipUntil: null,
} as const;
const played = {
  steamid64Owner: previous.steamid64Owner,
  lastPlayed: new Date("2026-12-25T16:00:00Z"),
  playtimeMinutes: previous.playtimeMinutes,
};

describe("new Steam play outside the rotation", () => {
  it("accepts a new timestamp or ten extra minutes between recent checks", () => {
    expect(hasFreshSteamActivity(previous, played, now)).toBe(true);
    expect(hasFreshSteamActivity(previous, { ...played, lastPlayed: null, playtimeMinutes: 110 }, now)).toBe(true);
    expect(hasFreshSteamActivity(previous, { ...played, lastPlayed: null, playtimeMinutes: 109 }, now)).toBe(false);
  });

  it("does not interpret first sync, profile switches or unchanged play as a fresh session", () => {
    expect(hasFreshSteamActivity(undefined, played, now)).toBe(false);
    expect(hasFreshSteamActivity({ ...previous, lastSeenInSyncAt: null }, played, now)).toBe(false);
    expect(hasFreshSteamActivity({ ...previous, steamid64Owner: "different" }, played, now)).toBe(false);
    expect(hasFreshSteamActivity({ ...previous, ...played }, played, now)).toBe(false);
  });

  it("does not prompt for old, future or ambiguous historical data", () => {
    const olderCheck = { ...previous, lastSeenInSyncAt: new Date("2026-12-01") };
    expect(hasFreshSteamActivity(olderCheck, { ...played, lastPlayed: null, playtimeMinutes: 800 }, now)).toBe(false);
    expect(hasFreshSteamActivity(olderCheck, { ...played, lastPlayed: new Date("2026-12-04") }, now)).toBe(false);
    expect(hasFreshSteamActivity(previous, { ...played, lastPlayed: new Date("2026-12-22") }, now)).toBe(false);
    expect(hasFreshSteamActivity(previous, { ...played, lastPlayed: new Date("2027-01-01") }, now)).toBe(false);
    expect(hasFreshSteamActivity(olderCheck, played, now)).toBe(true);
  });

  it("suppresses both timestamp and minute prompts while a game is waiting on another title", () => {
    const waiting = { ...previous, deferUntilGameId: "another-game" };
    expect(hasFreshSteamActivity(waiting, played, now)).toBe(false);
    expect(hasFreshSteamActivity(waiting, { ...played, lastPlayed: null, playtimeMinutes: 120 }, now)).toBe(false);
    expect(hasFreshSteamActivity({ ...waiting, deferUntilGameId: null }, played, now)).toBe(true);
  });

  it("respects both rotations, deliberate skips, deferrals, exclusions and final statuses", () => {
    for (const patch of [
      { currentRotation: true }, { coopRotation: true }, { parkedForLater: true },
      { rotationSkipUntil: new Date("2026-12-28") },
      { status: "parked" }, { status: "wont_complete" }, { status: "completed" },
      { status: "done_for_now" }, { status: "dnf" }, { syncState: "ignored" },
      { syncState: "imported" }, { syncState: "missing_from_latest_sync" },
    ] as const) {
      expect(hasFreshSteamActivity({ ...previous, ...patch }, played, now)).toBe(false);
    }
    expect(hasFreshSteamActivity({ ...previous, rotationSkipUntil: new Date("2026-12-22") }, played, now)).toBe(true);
  });
});
