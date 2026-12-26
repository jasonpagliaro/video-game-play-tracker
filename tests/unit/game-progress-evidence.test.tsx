import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { GameProgressEvidence } from "@/components/backlog/game-progress-evidence";

const game = {
  playtimeMinutes: 45,
  estimatedHours: 2,
  lastPlayed: new Date("2026-06-20T12:00:00Z"),
  backlogSlot: "short",
  completionType: "completable",
  achievementPercent: 25,
  lastSyncedAt: new Date("2026-06-21T12:00:00Z"),
  steamReviewScore: 95,
  releaseYear: 2019,
  installed: true,
  currentRotation: true,
  steamDeckCompatibilityCategory: "verified",
  steamDeckCompatibilityItems: [
    {
      status: "pass",
      label: "Default controller config works",
      locToken: "#SteamDeckVerified_TestResult_DefaultControllerConfigFullyFunctional",
      rawDisplayType: 4,
    },
  ],
  protondbTier: "platinum",
  protondbConfidence: "strong",
  protondbScore: 0.91,
  protondbReportCount: 42,
  deckPlayabilityUpdatedAt: new Date("2026-06-27T00:00:00Z"),
} satisfies ComponentProps<typeof GameProgressEvidence>["game"];

describe("GameProgressEvidence", () => {
  it("renders computed playtime details and Deck evidence for the detail page", () => {
    const html = renderToStaticMarkup(createElement(GameProgressEvidence, { game }));

    expect(html).toContain("Steam and progress");
    expect(html).toContain("Playtime");
    expect(html).toContain("45m");
    expect(html).toContain("Estimated time used");
    expect(html).toContain("38%");
    expect(html).toContain("Remaining");
    expect(html).toContain("1.3h");
    expect(html).toContain("Typical finish");
    expect(html).toContain("2.0h");
    expect(html).toContain("Estimate basis");
    expect(html).toContain("Game-specific estimate");
    expect(html).toContain("Deck experience");
    expect(html).toContain("Verified by Steam");
    expect(html).toContain("ProtonDB (Linux)");
    expect(html).toContain("Steam");
    expect(html).toContain("Verified");
    expect(html).toContain("ProtonDB");
    expect(html).toContain("Platinum");
    expect(html).toContain("42 reports");
    expect(html).toContain("Default controller config works");
  });

  const render = (fields: Partial<ComponentProps<typeof GameProgressEvidence>["game"]>) =>
    renderToStaticMarkup(createElement(GameProgressEvidence, { game: { ...game, ...fields } }));
  it("shows separate check dates and conflicts without claiming a workaround", () => {
    const html = render({
      steamDeckCompatibilityCategory: "unsupported", steamDeckCompatibilityItems: [],
      steamDeckCheckedAt: "2026-06-25T12:00:00Z", protondbCheckedAt: "2024-04-15T12:00:00Z",
      protondbConfidence: "low",
    });
    expect(html).toContain("Steam and Linux ratings differ");
    expect(html).toContain("Unsupported");
    expect(html).toContain("Platinum · Limited evidence");
    expect(html).toContain("Jun 25, 2026");
    expect(html).toContain("Apr 15, 2024 · Older data");
    expect(html).not.toContain("workaround");
  });

  const synced = {
    achievementsUnlocked: 0, achievementsTotal: 32, achievementPercent: 0,
    achievementSyncedAt: new Date("2026-06-22T12:00:00Z"),
  };

  it("shows a real zero and dates Steam achievements separately from the library sync", () => {
    const html = render({ ...synced, achievementState: "ok" });
    expect(html).toContain("0 of 32 · 0%");
    expect(html).toContain("Steam · Jun 22, 2026");
    expect(html).not.toContain("CSV import");
  });

  it.each([
    ["private", "Private on Steam"], ["incomplete", "Incomplete Steam data"],
    ["unavailable", "Steam stats unavailable"], ["retry", "Steam check failed"],
  ] as const)("retains the last successful reading when the next attempt is %s", (achievementState, label) => {
    const html = render({
      ...synced, achievementsUnlocked: 8, achievementPercent: 25,
      achievementState, achievementAttemptedAt: new Date("2026-06-24T12:00:00Z"),
    });
    expect(html).toContain("8 of 32 · 25%");
    expect(html).toContain("Steam · Jun 22, 2026");
    expect(html).toContain(`${label} · Jun 24, 2026`);
  });

  it("distinguishes CSV evidence from unavailable or pending Steam data", () => {
    const csv = render({ achievementState: "private" });
    expect(csv).toContain("25%");
    expect(csv).toContain("CSV import");
    expect(csv).toContain("Private on Steam");
    const blank = { achievementPercent: null };
    expect(render(blank)).not.toContain("Achievements");
    const linked = { ...blank, steamAppId: 42, steamid64Owner: "76561198000000001", syncState: "synced" } as const;
    expect(render(linked)).toContain("Awaiting Steam check");
    expect(render({ ...linked, syncState: "ignored" })).not.toContain("Awaiting Steam check");
    const unavailable = render({ ...linked, achievementState: "unavailable" });
    expect(unavailable).toContain("Steam stats unavailable");
    expect(unavailable).not.toContain("Awaiting Steam check");
    expect(unavailable).not.toContain("0%");
  });
});
