import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DashboardGameCard } from "@/components/dashboard/dashboard-game-card";
import type { GameSummary } from "@/lib/backlog/types";

const game: GameSummary = {
  id: "game-1",
  title: "10,000,000",
  steamAppId: 227580,
  status: "not_started",
  installed: false,
  currentRotation: false,
  backlogSlot: "short",
  completionType: "unknown",
  priorityScore: 58,
  queueRank: null,
  queueLocked: false,
  rotationSkipCount: 0,
  rotationSkipUntil: null,
  rotationLastSkippedAt: null,
  parkedForLater: false,
  reassessAfter: null,
  personalInterest: "medium",
  playtimeMinutes: 10,
  achievementPercent: null,
  estimatedHours: 2,
  steamReviewScore: null,
  steamReviewSummary: null,
  releaseYear: null,
  steamDeckCompatibilityCategory: null,
  steamDeckCompatibilityItems: null,
  protondbTier: null,
  protondbConfidence: null,
  protondbScore: null,
  protondbReportCount: null,
  deckPlayabilityUpdatedAt: null,
  deckPlayabilityRaw: null,
  lastPlayed: new Date("2015-01-15T00:00:00Z"),
  dateAdded: null,
  lastSyncedAt: null,
  syncState: "synced",
  steamid64Owner: null,
  notes: null,
  dnfReason: null,
};

describe("DashboardGameCard", () => {
  it("renders playtime summary and actions without a lower details menu", () => {
    const html = renderToStaticMarkup(createElement(DashboardGameCard, { game }));

    expect(html).toContain('data-dashboard-playtime-summary="playtime"');
    expect(html).toContain("Steam time");
    expect(html).toContain("10m");
    expect(html).toContain("Est. time used");
    expect(html).toContain("8%");
    expect(html).toContain("Remaining");
    expect(html).toContain("1.8h");
    expect(html).not.toContain("<details");
    expect(html).not.toContain('aria-expanded="false"');
    expect(html).not.toContain("Show play time details");
    expect(html).not.toContain('data-dashboard-playtime-metrics="playtime"');
    expect(html).not.toContain("Details");
    expect(html).not.toContain("Steam App 227580");
    expect(html).not.toContain("Queue priority 58");
  });

  it("renders active-rotation compact cards without the details disclosure", () => {
    const html = renderToStaticMarkup(createElement(DashboardGameCard, { game, variant: "compact" }));

    expect(html).toContain('data-dashboard-card-variant="compact"');
    expect(html).toContain("aspect-[92/43]");
    expect(html).toContain("object-contain");
    expect(html).toContain("(min-width: 1280px) 20vw");
    expect(html).not.toContain("object-cover");
    expect(html).not.toContain("h-24");
    expect(html).not.toContain("sm:h-28");
    expect(html).toContain("10,000,000");
    expect(html).toContain("Not Started");
    expect(html).toContain("Short / Palate Cleanser");
    expect(html).toContain("Needs Type");
    expect(html).not.toContain("<details");
    expect(html).not.toContain("Details");
    expect(html).toContain('data-dashboard-playtime-summary="playtime"');
    expect(html).toContain("Steam time");
    expect(html).toContain("10m");
    expect(html).not.toContain("Steam App 227580");
    expect(html).not.toContain("Score 58");
    expect(html).not.toContain("Queue priority 58");
  });

  it("renders active cards with visible playtime summary and actions", () => {
    const html = renderToStaticMarkup(createElement(DashboardGameCard, { game, variant: "active" }));
    const badgeStripIndex = html.indexOf('data-dashboard-badge-strip="active"');
    const statusIndex = html.indexOf("Not Started", badgeStripIndex);
    const completionIndex = html.indexOf("Needs Type", badgeStripIndex);
    const slotIndex = html.indexOf("Short / Palate Cleanser", badgeStripIndex);
    const summaryIndex = html.indexOf('data-dashboard-playtime-summary="playtime"');

    expect(html).toContain('data-dashboard-card-variant="active"');
    expect(html).toContain("aspect-[92/43]");
    expect(html).toContain("object-contain");
    expect(html).toContain("(min-width: 1280px) 20vw");
    expect(html).not.toContain("object-cover");
    expect(html).not.toContain("h-20");
    expect(html).not.toContain("xl:h-16");
    expect(badgeStripIndex).toBeGreaterThan(-1);
    expect(statusIndex).toBeGreaterThan(badgeStripIndex);
    expect(completionIndex).toBeGreaterThan(statusIndex);
    expect(slotIndex).toBeGreaterThan(completionIndex);
    expect(html).toContain('data-dashboard-badge-row="state"');
    expect(html).toContain('data-dashboard-badge-row="slot"');
    expect(html).not.toContain('data-dashboard-metrics="active"');
    expect(html).toContain('data-dashboard-actions="active"');
    expect(html).toContain("10,000,000");
    expect(summaryIndex).toBeGreaterThan(-1);
    expect(html).toContain("Steam time");
    expect(html).toContain("Est. time used");
    expect(html).not.toContain('aria-expanded="false"');
    expect(html).not.toContain("Show play time details");
    expect(html).not.toContain("Play time");
    expect(html).not.toContain('data-dashboard-playtime-metrics="playtime"');
    expect(html).toContain("Game-specific estimate");
    expect(html).not.toContain("Steam App 227580");
    expect(html).not.toContain("Queue priority 58");
    expect(html).toContain("Open");
    expect(html).toContain("Steam");
    expect(html).toContain("Install");
    expect(html).toContain("Launch");
    expect(html).toContain('href="steam://install/227580"');
    expect(html).not.toContain('href="steam://run/227580"');
    expect(html).toContain('aria-label="10,000,000 is not marked installed yet"');
    expect(html).toContain("disabled");
  });

  it("renders installed active cards with install disabled and launch enabled", () => {
    const html = renderToStaticMarkup(
      createElement(DashboardGameCard, { game: { ...game, installed: true }, variant: "active" }),
    );

    expect(html).toContain("Installed");
    expect(html).toContain("Launch");
    expect(html).toContain('aria-label="10,000,000 is marked installed"');
    expect(html).not.toContain('href="steam://install/227580"');
    expect(html).toContain('href="steam://run/227580"');
  });

  it("renders a Steam Deck badge while keeping detailed evidence collapsed", () => {
    const deckGame: GameSummary = {
      ...game,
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
      deckPlayabilityRaw: { steam: { resolved_category: 3 }, protondb: { tier: "platinum" } },
    };

    const html = renderToStaticMarkup(createElement(DashboardGameCard, { game: deckGame }));

    expect(html).toContain('data-dashboard-deck-badge="playability"');
    expect(html).toContain('data-dashboard-deck-summary="playability"');
    expect(html).toContain("Steam Deck Verified");
    expect(html.indexOf("Steam Deck Verified")).toBeLessThan(html.indexOf("Short / Palate Cleanser"));
    expect(html).toContain("Steam Deck compatibility");
    expect(html).toContain("Steam");
    expect(html).toContain("ProtonDB");
    expect(html).toContain("grid-cols-[3.625rem_minmax(0,1fr)]");
    expect(html).not.toContain("Open Steam Deck compatibility details");
    expect(html).not.toContain("Extra");
    expect(html).not.toContain("Excellent Deck fit");
    expect(html).toContain("Verified");
    expect(html).toContain("Platinum");
    expect(html).toContain("91%");
    expect(html).toContain("42 reports");
    expect(html).not.toContain('data-dashboard-deck-details="playability"');
    expect(html).not.toContain("Show Steam Deck details");
    expect(html).not.toContain('data-dashboard-deck-metrics="playability"');
    expect(html).not.toContain("Default controller config works");
  });

  it("keeps Deck status unknown even with positive Linux reports", () => {
    const html = renderToStaticMarkup(
      createElement(DashboardGameCard, {
        game: {
          ...game,
          protondbTier: "gold",
          protondbConfidence: "strong",
          protondbScore: 0.78,
          protondbReportCount: 20,
        },
      }),
    );

    expect(html).toContain("Deck status unknown");
    expect(html).toContain("Linux rating only");
    expect(html).not.toContain("Steam Deck Verified");
    expect(html).toContain("ProtonDB");
    expect(html).toContain("Gold");
    expect(html).toContain("78%");
    expect(html).toContain("20 reports");
    expect(html).not.toContain("Deck experience");
    expect(html).not.toContain('data-dashboard-deck-metrics="playability"');
  });
});
