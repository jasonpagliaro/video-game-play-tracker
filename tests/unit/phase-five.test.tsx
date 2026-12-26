// @vitest-environment jsdom
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocalDate } from "@/components/backlog/local-date";
import { GameTable } from "@/components/backlog/game-table";
import { CsvImportPanel } from "@/components/import/csv-import-panel";
import { WarningPanel } from "@/components/warnings/warning-panel";
import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { getPlaytimeMetrics } from "@/lib/backlog/playtime-metrics";
import { reviewReasons } from "@/lib/backlog/record-review";
import { getRotationFillCandidates } from "@/lib/backlog/rotation-fill";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const actions = vi.hoisted(() => ({
  previewQueueSortAction: vi.fn(), sortQueueFeedbackAction: vi.fn(),
  bulkUpdateGamesAction: vi.fn(), autoSaveGameFieldAction: vi.fn(), queueCommandFeedbackAction: vi.fn(),
}));
vi.mock("@/server/actions/game-actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const settings = { ...defaultSettings(), checkinIntervalDays: 7, checkinIntervalHoursPlayed: 2 };
const now = new Date("2026-12-26T12:00:00Z");
const games = [game({ id: "Alpha", queueRank: 1000 }), game({ id: "Bravo", queueRank: 4000 })];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("review before changing data", () => {
  it("blocks hidden edits and only sends selected IDs to a cancellable preview", async () => {
    actions.previewQueueSortAction.mockResolvedValue({
      preview: { moves: [{ id: "Bravo", title: "Bravo", from: 2, to: 1 }, { id: "Alpha", title: "Alpha", from: 1, to: 2 }],
        total: 611, fingerprint: "plan" },
    });
    render(<GameTable games={games} settings={settings} view="queue" showQueueControls />);
    fireEvent.click(screen.getByLabelText("Select Alpha"));
    fireEvent.click(screen.getByLabelText("Select Bravo"));
    const search = screen.getByPlaceholderText("Search titles");
    fireEvent.change(search, { target: { value: "Bravo" } });
    expect(screen.getByText(/1 hidden/)).toBeTruthy();
    expect(screen.queryByText("Apply to 2")).toBeNull();
    expect(screen.queryByText("Preview selected rebalance")).toBeNull();
    expect(screen.queryByText("Preview full sort")).toBeNull();
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByText("Preview selected rebalance"));
    await screen.findByText(/2 of 611 queue positions/);
    expect(actions.previewQueueSortAction.mock.calls[0][0].getAll("selectedIds")).toEqual(["Alpha", "Bravo"]);
    fireEvent.click(screen.getByText("Cancel"));
    expect(actions.sortQueueFeedbackAction).not.toHaveBeenCalled();
    expect(actions.bulkUpdateGamesAction).not.toHaveBeenCalled();
  });

  it("invalidates an import when a different file with the same name is picked", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      filename: "games.csv", rowCount: 1, validCount: 1, skippedCount: 0, mapping: {}, rows: [], unknownColumns: [],
    }) });
    vi.stubGlobal("fetch", fetch);
    render(<CsvImportPanel />);
    const upload = screen.getByLabelText("Steam library CSV");
    const choose = (title: string) => fireEvent.change(upload, { target: { files: [new File([title], "games.csv")] } });
    const apply = screen.getByRole("button", { name: "Apply import" }) as HTMLButtonElement;
    choose("Alpha");
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await waitFor(() => expect(apply.disabled).toBe(false));
    choose("Bravo");
    expect(apply.disabled).toBe(true);
    expect(screen.queryByText(/Preview: games/)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("separate evidence from decisions", () => {
  it("hydrates a UTC timestamp before displaying the player's previous evening", async () => {
    const original = Date.prototype.toLocaleDateString;
    vi.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(function (this: Date, locale, options) {
      return original.call(this, locale, { ...options, timeZone: options?.timeZone ?? "America/Denver" });
    });
    const view = <LocalDate date="2026-12-26T01:30:00Z" />;
    const host = document.createElement("div");
    host.innerHTML = renderToString(view);
    expect(host.textContent).toBe("Dec 26, 2026");
    const error = vi.fn();
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => { root = hydrateRoot(host, view, { onRecoverableError: error }); });
    expect(host.textContent).toBe("Dec 25, 2026");
    expect(error).not.toHaveBeenCalled();
    await act(async () => root.unmount());
  });

  it("keeps overlapping flags read-only, including intentional manual overrides", () => {
    const item = { ...game({ currentRotation: true, playtimeMinutes: 17 }), installOverride: true, detectedInstalled: false };
    const before = structuredClone(item);
    expect(reviewReasons(item)).toEqual(["rotation", "install", "played"]);
    render(<GameTable games={[item]} settings={settings} />);
    fireEvent.click(screen.getByText(/Optional review · 1 games?/));
    expect(screen.getByText(/Steam playtime with Not Started status.*17m/)).toBeTruthy();
    expect(item).toEqual(before);
    expect(actions.autoSaveGameFieldAction).not.toHaveBeenCalled();
  });

  it("keeps missing games ranked but skips them for suggestions and fill", () => {
    const missing = game({ queueRank: 1, syncState: "missing_from_latest_sync" });
    const library = buildPlayLibrary([missing, ...games], settings, now);
    expect(library.items[0]).toMatchObject({ queuePosition: 1, missingFromSteam: true, suggestible: false });
    expect(getRotationFillCandidates([missing, ...games], settings, { now })).toEqual(games);
    expect(reviewReasons(missing)).toEqual(["missing"]);
  });

  it("distinguishes a missing baseline, a due check-in and disabled intervals", () => {
    const active = { ...game({ currentRotation: true, playtimeMinutes: 4000 }), dateStarted: null };
    const recent = { ...active, dateStarted: now };
    const old = { ...active, dateStarted: new Date("2026-10-01") };
    const prompts = buildPlayLibrary([active, recent, old, games[0]], settings, now).items;
    expect(prompts.map(g => [g.firstCheckIn, g.checkInDue])).toEqual([[true,false],[false,false],[false,true],[false,false]]);
    expect(buildPlayLibrary([recent], { ...settings, checkinIntervalDays: 0 }, now).items[0].firstCheckIn).toBe(true);
    expect(buildPlayLibrary([active], { ...settings, checkinIntervalDays: 0, checkinIntervalHoursPlayed: 0 }, now)
      .items[0].firstCheckIn).toBe(false);
  });

  it("shows the same story time in detail and the picker and labels rough fallbacks", () => {
    const item = game({ estimatedHours: null, mainStoryHours: 24.4 });
    expect(buildPlayLibrary([item], settings, now).items[0].finishHours).toBe(24.4);
    expect(getPlaytimeMetrics(item).typicalFinish).toBe("24.4h");
    expect(getPlaytimeMetrics(games[0]).basis).toBe("Rough category estimate");
    render(<WarningPanel scope="rotation" warnings={[]} />);
    expect(screen.getByText("No rotation warnings")).toBeTruthy();
    expect(screen.queryByText(/queue variety/)).toBeNull();
  });
});
