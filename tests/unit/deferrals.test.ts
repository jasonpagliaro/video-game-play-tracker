import { describe, expect, it } from "vitest";
import { blockedPrerequisites, nextSaturday } from "@/lib/backlog/deferrals";
import { bedtimeRequest } from "@/lib/backlog/bedtime";
import { buildPlayLibrary, getPlayLists } from "@/lib/backlog/play-library";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

describe("weekends", () => {
  it.each([
    ["2026-12-26T06:59Z", "America/Denver", "2026-12-26T07:00Z"],
    ["2026-12-26T07:00Z", "America/Denver", "2027-01-02T07:00Z"],
    ["2026-03-07T20:00Z", "America/Denver", "2026-03-14T06:00Z"],
    ["2026-10-31T11:15Z", "America/Denver", "2026-11-07T07:00Z"],
    ["2026-12-27T19:45Z", "Asia/Kathmandu", "2027-01-01T18:15Z"],
  ])("resolves the next local Saturday after %s in %s", (date, zone, expected) => {
    expect(nextSaturday(new Date(date), zone)).toEqual(new Date(expected));
  });
});

it("excludes the whole chain when choosing a prerequisite", () => {
  const items = [
    { id: "A", deferUntilGameId: "B" }, { id: "B", deferUntilGameId: "C" },
    { id: "C" }, { id: "D", deferUntilGameId: "B" }, { id: "E" },
  ];
  expect(blockedPrerequisites(items, "C")).toEqual(new Set(["A", "B", "C", "D"]));
  expect(blockedPrerequisites(items, "B")).toEqual(new Set(["A", "B", "D"]));
});

it("keeps conditionally deferred games in Later and out of the inbox and main list", () => {
  const later = game({ id: "Later", deferUntilGameId: "Active", queueRank: 1000, inboxPending: true,
    activityPending: true, rotationSkipCount: 2, bedtimeRank: 1 });
  const library = buildPlayLibrary([later, game({ id: "Second", queueRank: 2000 }),
    game({ id: "Active", currentRotation: true, title: "Sky", status: "in_progress" })], defaultSettings());
  const lists = getPlayLists(library.items);
  expect(lists.later[0]).toMatchObject({ id: "Later", later: "After Sky", queueRank: 1000, bedtimeRank: 1 });
  expect(lists.review.map(g => g.id)).toEqual(["Later"]);
  expect(lists.inbox).toHaveLength(0);
  expect(lists.queue.map(g => g.id)).toEqual(["Second"]);
});

it("requires guarded Bedtime commands with no main queue fields", () => {
  const gameId = "e32429c1-98bf-4bca-b8ee-2ece2df4b43a";
  const request = { gameId, expectedRank: 1 };
  for (const command of ["move_before", "move_after", "impression", "tried", "add", "play", "promote"]) {
    expect(bedtimeRequest.safeParse({ ...request, command }).success).toBe(false);
  }
  expect(bedtimeRequest.safeParse({ ...request, command: "remove", queueRank: 4 }).success).toBe(false);
  expect(bedtimeRequest.safeParse({ ...request, command: "tried", previousTried: false, tried: true }).success).toBe(true);
});
