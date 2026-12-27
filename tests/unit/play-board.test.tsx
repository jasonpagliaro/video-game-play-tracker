// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayBoard } from "@/components/dashboard/play-board";
import { buildPlayLibrary, getPlayLists, previewMove } from "@/lib/backlog/play-library";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const actions = vi.hoisted(() => ({
  queueCommandFeedbackAction: vi.fn(),
  rotationCommandFeedbackAction: vi.fn(),
  autoSaveGameFieldAction: vi.fn(),
  saveResumeNoteAction: vi.fn(),
  boardBatchAction: vi.fn(),
  bedtimeAction: vi.fn(),
  checkMacSupportAction: vi.fn(),
}));
vi.mock("@/server/actions/game-actions", () => actions);

// The App Router publishes a fresh search string after native history changes.
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (notify: () => void) => {
    window.addEventListener("popstate", notify);
    return () => window.removeEventListener("popstate", notify);
  };
  return {
    useSearchParams() {
      return new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search));
    },
  };
});

const now = new Date("2026-12-25T12:00:00Z");
const tomorrow = new Date("2026-12-26T12:00:00Z");
const items = [
  game({ id: "Current", status: "in_progress", currentRotation: true, installed: true, notes: "Third save" }),
  game({ id: "First", queueRank: 1000 }),
  game({ id: "Deferred", queueRank: 2000, rotationSkipUntil: tomorrow }),
  game({ id: "Locked", queueRank: 3000, queueLocked: true }),
  game({ id: "Other", queueRank: 4000, rotationSkipUntil: now }),
  game({ id: "New", dateAdded: now, steamAppId: 724 }),
  game({ id: "Parked", status: "parked", parkedForLater: true, reassessAfter: now }),
  game({ id: "Completed", status: "completed" }),
];
const library = buildPlayLibrary(items, defaultSettings(), now);
const originalHitTest = document.elementFromPoint;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
  document.elementFromPoint = originalHitTest;
  vi.clearAllMocks();
});

describe("filtering games", () => {
  beforeEach(() => {
    const replace = window.history.replaceState.bind(window.history);
    vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
      replace(...args);
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
  });

  const match = { installed: true, supportsCoop: true, steamDeckCompatibilityCategory: "verified", mainStoryHours: 5 } as const;
  const filteredLibrary = buildPlayLibrary([
    ...items,
    game({ id: "Together", queueRank: 1500, ...match }),
    game({ id: "Long", queueRank: 5000, ...match, estimatedHours: 12, protondbTier: "borked",
      protondbConfidence: "strong", protondbReportCount: 20 }),
  ], defaultSettings(), now);
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const order = () => Array.from(document.querySelectorAll<HTMLLIElement>("[data-list-game]"), row => row.value);
  const choose = (name: string) => fireEvent.click(within(screen.getByRole("dialog")).getByRole("radio", { name }));
  const picks = () => Array.from(screen.getByRole("dialog").querySelectorAll<HTMLElement>("[data-picker-game]"),
    link => link.dataset.pickerGame);

  it("applies intent within the current filters and recovers empty picks without clearing search", () => {
    window.history.replaceState(null, "", "/queue?installed=1");
    render(<PlayBoard library={filteredLibrary} queuePage />);
    click("Pick for me");
    expect(screen.getByRole("radio", { name: "Balanced", checked: true })).toBeTruthy();
    choose("Continue");
    expect(picks()).toEqual(["Current"]);
    choose("Something new");
    expect(picks().sort()).toEqual(["Long", "Together"]);
    click("Close");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Together" } });
    click("Pick for me");
    choose("Continue");
    expect(picks()).toEqual([]);
    choose("Balanced");
    expect(picks()).toEqual(["Together"]);
    click("Close");
    expect(screen.getByDisplayValue("Together")).toBeTruthy();
    expect(window.location.search).toBe("?installed=1");
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("restores the same shuffled page only for this account and tab", () => {
    const data = buildPlayLibrary(Array.from({ length: 9 }, (_, i) =>
      game({ id: "Pick " + i, queueRank: (i + 1) * 1000, ...match })), defaultSettings(), now);
    const open = (key: string) => {
      const board = render(<PlayBoard library={data} sessionKey={key} queuePage />);
      click("Pick for me");
      return board;
    };
    const selected = (name: string) => screen.getByRole("radio", { name, checked: true });
    const first = open("one");
    choose("1h");
    choose("Surprise me");
    const pageOne = picks();
    click("Next three");
    const pageTwo = picks();
    expect(new Set([...pageOne, ...pageTwo]).size).toBe(6);
    click("Close");
    click("Pick for me");
    expect(selected("Surprise me")).toBeTruthy();
    expect(picks()).toEqual(pageTwo);
    first.unmount();
    const other = open("two");
    expect(selected("Balanced")).toBeTruthy();
    expect(selected("30m")).toBeTruthy();
    other.unmount();
    const restored = open("one");
    expect(selected("Surprise me")).toBeTruthy();
    expect(picks()).toEqual(pageTwo);
    click("Previous picks");
    expect(picks()).toEqual(pageOne);
    restored.unmount();
    window.sessionStorage.clear();
    open("one");
    expect(selected("1h")).toBeTruthy();
    expect(selected("Balanced")).toBeTruthy();
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("hands off to Steam without writing and starts only on explicit request", async () => {
    const data = buildPlayLibrary([
      game({ id: "Playing", installed: true, currentRotation: true }),
      { ...game({ id: "Pinned", queueRank: 1000, queueLocked: true, steamAppId: 21 }), detectedInstalled: false },
      game({ id: "New pick", queueRank: 2000, steamAppId: 33, bedtimeRank: 4000 }),
    ], { ...defaultSettings(), maxActiveRotationCount: 2 }, now);
    render(<PlayBoard library={data} />);
    click("Pick for me");
    const dialog = within(screen.getByRole("dialog"));
    for (const [name, href] of [
      ["Launch Playing", "steam://run/100"], ["Install Pinned", "steam://install/21"],
      ["Open in Steam New pick", "steam://nav/games/details/33"],
    ]) {
      const link = dialog.getByRole("link", { name });
      expect(link.getAttribute("href")).toBe(href);
      link.addEventListener("click", event => event.preventDefault());
      fireEvent.click(link);
    }
    expect(dialog.getByText("Queue spot locked")).toBeTruthy();
    expect(dialog.getAllByRole("button", { name: /^Start / })).toHaveLength(1);
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
    click("Start New pick in Now playing");
    await waitFor(() => expect(actions.rotationCommandFeedbackAction).toHaveBeenCalledTimes(1));
    expect(Object.fromEntries(actions.rotationCommandFeedbackAction.mock.calls[0][0])).toMatchObject({
      gameId: "New pick", command: "play", expectedRank: "2000", expectedBedtimeRank: "4000", fromPicker: "true",
    });
    expect(actions.bedtimeAction).not.toHaveBeenCalled();
  });

  it("returns to the same picks on cancel and swaps only the chosen game at capacity", async () => {
    const data = buildPlayLibrary([
      game({ id: "Active", currentRotation: true, status: "in_progress" }),
      ...Array.from({ length: 6 }, (_, i) => game({ id: "Pick " + i, queueRank: (i + 1) * 1000,
        steamDeckCompatibilityCategory: "verified" })),
    ], { ...defaultSettings(), maxActiveRotationCount: 1 }, now);
    render(<PlayBoard library={data} />);
    click("Pick for me");
    const picker = within(screen.getByRole("dialog"));
    for (const name of ["Steam Deck", "1h"]) fireEvent.click(picker.getByRole("radio", { name }));
    click("Next three");
    const trigger = picker.getAllByRole("button", { name: /^Swap in Pick/ })[0];
    const title = trigger.getAttribute("aria-label")!.slice("Swap in ".length);
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Swap in " + title })).toBeTruthy();
    click("Back to picks");
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    for (const name of ["Steam Deck", "1h"]) expect(picker.getByRole("radio", { name, checked: true })).toBeTruthy();
    expect(picker.getByRole("button", { name: "Previous picks" })).toBeTruthy();
    expect(actions.rotationCommandFeedbackAction).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Swap in " + title })).getByText("Active"));
    await waitFor(() => expect(actions.rotationCommandFeedbackAction).toHaveBeenCalledTimes(1));
    expect(Object.fromEntries(actions.rotationCommandFeedbackAction.mock.calls[0][0])).toMatchObject({
      gameId: title, command: "play", replacementGameId: "Active", fromPicker: "true",
    });
  });

  it("offers three explainable picks on request and pages without changing the board", () => {
    render(<PlayBoard library={filteredLibrary} />);
    const initial = order();
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Pick for me");
    const dialog = within(screen.getByRole("dialog"));
    const links = () => dialog.getAllByRole("link").map(link => link.getAttribute("href"))
      .filter(href => href?.startsWith("/games/"));
    const first = links();
    expect(first).toHaveLength(3);
    expect(first).toContain("/games/Current");
    expect(dialog.getByText(/Now playing.*Installed on PC/)).toBeTruthy();
    click("Next three");
    expect(new Set([...first, ...links()]).size).toBe(6);
    click("Previous picks");
    expect(links()).toEqual(first);
    click("Next three");
    fireEvent.click(dialog.getByRole("radio", { name: "15m" }));
    expect(links()).toContain("/games/Current");
    fireEvent.click(dialog.getByRole("radio", { name: "Steam Deck" }));
    expect(links().sort()).toEqual(["/games/Long", "/games/Together"]);
    expect(dialog.getByText(/Deck Verified.*Linux reports differ/)).toBeTruthy();
    expect(dialog.getByText(/Only two games match/)).toBeTruthy();
    click("Close");
    expect(order()).toEqual(initial);
    expect(window.location.search).toBe("");
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("keeps active filters and search, even when only one game qualifies", () => {
    window.history.replaceState(null, "", "/queue?deck=verified&installed=1&hours=5");
    render(<PlayBoard library={filteredLibrary} queuePage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Together" } });
    click("Pick for me");
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("link", { name: /^Together/ }).getAttribute("href")).toBe("/games/Together");
    expect(dialog.getByRole("link", { name: "Open in Steam Together" }).getAttribute("href")).toBe("steam://nav/games/details/100");
    expect(dialog.getByText(/Queue #2.*Deck Verified.*~5\.0h total/)).toBeTruthy();
    expect(dialog.getByText(/Only one game matches/)).toBeTruthy();
    click("Close");
    expect(window.location.search).toBe("?deck=verified&installed=1&hours=5");
    expect(screen.getByDisplayValue("Together")).toBeTruthy();
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("keeps the page per tab and the chosen device and time per account, even with a Deck filter", () => {
    const data = buildPlayLibrary(Array.from({ length: 8 }, (_, i) =>
      game({ id: "Choice " + i, queueRank: (i + 1) * 1000, ...match })), defaultSettings(), now);
    const board = (key: string) => render(<PlayBoard library={data} sessionKey={key} queuePage />);
    const selected = (name: string) => screen.getByRole("radio", { name, checked: true });
    const first = board("one");
    click("Filters");
    fireEvent.click(screen.getByRole("radio", { name: "Verified" }));
    fireEvent.keyDown(document, { key: "Escape" });
    click("Pick for me");
    expect(selected("Steam Deck")).toBeTruthy();
    for (const name of ["PC", "1h"]) fireEvent.click(screen.getByRole("radio", { name }));
    click("Next three");
    click("Close");
    click("Pick for me");
    expect(screen.getByText("4\u20136 of 8 matches")).toBeTruthy();
    first.unmount();
    const second = board("one");
    click("Pick for me");
    expect(selected("PC")).toBeTruthy();
    expect(selected("1h")).toBeTruthy();
    expect(screen.getByText("4\u20136 of 8 matches")).toBeTruthy();
    click("Remove Deck Verified from board and picks");
    expect(screen.getByText("1\u20133 of 8 matches")).toBeTruthy();
    expect(selected("PC")).toBeTruthy();
    second.unmount();
    board("two");
    click("Pick for me");
    expect(selected("30m")).toBeTruthy();
    expect(screen.getByText("1\u20133 of 8 matches")).toBeTruthy();
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("can widen empty picks without losing the rest of the filters or invoking a game action", () => {
    window.history.replaceState(null, "", "/queue?installed=1&hours=5&extra=1");
    render(<PlayBoard library={filteredLibrary} queuePage />);
    expect(screen.getByRole("link", { name: "Sort & bulk edit" }).getAttribute("href"))
      .toBe("/queue?view=table&installed=1&hours=5");
    expect(screen.getByRole("link", { name: "Bedtime" }).getAttribute("href"))
      .toBe("/queue?view=bedtime&installed=1&hours=5");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "No results" } });
    click("Pick for me");
    expect(screen.getByText(/No matching games/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Remove Search .*No results.* from board and picks/ }));
    expect(within(screen.getByRole("dialog")).getByRole("link", { name: /^Together/ })).toBeTruthy();
    click("Remove Up to 5h total from board and picks");
    click("Close");
    expect(window.location.search).toBe("?extra=1&installed=1");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("keeps browsing in memory when both storage APIs are unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    render(<PlayBoard library={filteredLibrary} />);
    click("Pick for me");
    fireEvent.click(screen.getByRole("radio", { name: "1h" }));
    click("Next three");
    click("Close");
    click("Pick for me");
    expect(screen.getByRole("radio", { name: "1h", checked: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous picks" })).toBeTruthy();
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("checks missing Mac listings only on request and reuses them across device changes", async () => {
    actions.checkMacSupportAction.mockResolvedValueOnce({ listings: [{ appid: 42, listed: true }], more: false });
    const data = buildPlayLibrary([
      game({ id: "Notebook", queueRank: 1000, steamAppId: 42 }),
      game({ id: "Unlisted", queueRank: 2000, steamAppId: 43, installed: true }),
    ], defaultSettings(), now);
    render(<PlayBoard library={data} />);
    click("Pick for me");
    const dialog = within(screen.getByRole("dialog"));
    expect(actions.checkMacSupportAction).not.toHaveBeenCalled();
    const select = (name: string) => fireEvent.click(dialog.getByRole("radio", { name }));
    select("Mac");
    expect(dialog.queryByRole("link")).toBeNull();
    await dialog.findByText(/Mac listed/);
    select("PC");
    select("Mac");
    expect(dialog.getByRole("link", { name: /^Notebook/ }).getAttribute("href")).toBe("/games/Notebook");
    expect(dialog.getByRole("link", { name: "Open in Steam Notebook" }).getAttribute("href")).toBe("steam://nav/games/details/42");
    expect(actions.checkMacSupportAction).toHaveBeenCalledTimes(1);
    expect(data.items[0].macSupported).toBeNull();
    for (const [name, action] of Object.entries(actions)) {
      if (name !== "checkMacSupportAction") expect(action).not.toHaveBeenCalled();
    }
  });

  it("keeps original positions, playing context and link filters without saving a move", () => {
    window.history.replaceState(null, "", "/?other=1#games");
    render(<PlayBoard library={filteredLibrary} />);
    const initial = order();
    click("Filters");
    click("Installed");
    click("Co-op");
    fireEvent.click(screen.getByRole("radio", { name: "Verified" }));
    fireEvent.click(screen.getByRole("radio", { name: "Up to 5 hours" }));
    click("Show 1 game");
    expect(order()).toEqual([2]);
    expect(screen.getByText("Third save")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Full queue" }).getAttribute("href"))
      .toBe("/queue?installed=1&coop=1&deck=verified&hours=5");
    expect(screen.queryByRole("button", { name: /Drag .* to reorder|Move Together up/ })).toBeNull();
    click("Remove Up to 5h filter");
    expect(order()).toEqual([2, 5]);
    click("Clear filters");
    expect(order()).toEqual(initial);
    expect(window.location.search + window.location.hash).toBe("?other=1#games");
    expect(screen.getByRole("button", { name: "Drag Together to reorder" })).toBeTruthy();
    for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
  });

  it("reads deep links and follows same-page navigation without keeping stale filters", () => {
    window.history.replaceState(null, "", "/queue?installed=1&hours=999&deck=none");
    render(<PlayBoard library={filteredLibrary} queuePage />);
    expect(order()).toEqual([2, 5]);
    expect(screen.getByRole("button", { name: "Remove Installed filter" })).toBeTruthy();
    window.history.pushState(null, "", "/queue");
    fireEvent.popState(window);
    expect(order()).toEqual([1, 2, 3, 4, 5]);
    expect(screen.queryByRole("group", { name: "Active filters" })).toBeNull();
  });

  it("filters before pagination and drops bulk selections when the visible set changes", () => {
    const large = buildPlayLibrary(Array.from({ length: 31 }, (_, i) =>
      game({ id: "Game " + i, queueRank: (i + 1) * 1000, installed: i >= 29 })), defaultSettings(), now);
    render(<PlayBoard library={large} queuePage />);
    click("Select games");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Game 1" }));
    click("Filters");
    click("Installed");
    click("Show 2 games");
    expect(order()).toEqual([30, 31]);
    click("Select games");
    expect(screen.getByText("0 selected")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all visible games" }));
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Move selected/ })).toBeNull();
    click("Clear filters");
    expect(order()).toHaveLength(25);
    expect(screen.queryByRole("group", { name: "Edit selected games" })).toBeNull();
    expect(actions.boardBatchAction).not.toHaveBeenCalled();
  });

  it("distinguishes an empty filtered list from an empty queue and preserves the search when cleared", () => {
    render(<PlayBoard library={library} />);
    click("Filters");
    click("Installed");
    click("Show 0 games");
    expect(screen.getByText("No games in this list match your filters.")).toBeTruthy();
    expect(document.querySelector("[data-pause-first]")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "724" } });
    expect(screen.getByText("No games match both your search and filters.")).toBeTruthy();
    click("Clear filters");
    expect(screen.getByText("New")).toBeTruthy();
    expect(screen.queryByText("First")).toBeNull();
    click("Clear search");
    expect(order()).toEqual([1, 2, 3]);
  });
});

describe("play lists", () => {
  it("keeps co-op separate from solo capacity and shows the saved resume note", () => {
    const withCoop = buildPlayLibrary([...items, game({
      id: "Together", status: "in_progress", coopRotation: true, resumeNote: "Find the locker", notes: "General notes",
    })], defaultSettings(), now);
    render(<PlayBoard library={{ ...withCoop, cap: 2 }} />);
    expect(screen.getByText("1 / 2")).toBeTruthy();
    expect(screen.getByText("Find the locker")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Swap out Together" })).toBeNull();
    expect(getPlayLists(withCoop.items).coop.map((g) => g.id)).toEqual(["Together"]);
    expect(screen.getByRole("button", { name: "Start a game" })).toBeTruthy();
  });

  it("combines recent activity and new games once, including auto-parked purchases", async () => {
    const withInbox = buildPlayLibrary([...items,
      game({ id: "Both", inboxPending: true, activityPending: true }),
      game({ id: "Sandbox", inboxPending: true, status: "parked" }),
      game({ id: "Hidden", activityPending: true, queueRank: 8000, rotationSkipUntil: tomorrow }),
    ], defaultSettings(), now);
    expect(getPlayLists(withInbox.items).inbox.map((g) => g.id)).toEqual(["Both", "Sandbox"]);
    render(<PlayBoard library={withInbox} />);
    fireEvent.click(screen.getByRole("button", { name: /Inbox/ }));
    const parked = within(screen.getByText("Sandbox").closest("li")!);
    expect(parked.getByRole("button", { name: "Keep parked" })).toBeTruthy();
    fireEvent.click(parked.getByRole("button", { name: "Queue" }));
    expect(Object.fromEntries(actions.rotationCommandFeedbackAction.mock.calls[0][0])).toMatchObject({
      command: "return", gameId: "Sandbox", expectedStatus: "parked",
    });
    await waitFor(() => expect(screen.getByRole("region", { name: "Games" }).getAttribute("aria-busy")).toBe("false"));
  });

  it("uses available positions, skips locked games on bumps, and leaves raw ranks alone", () => {
    const { queue, later, recent } = getPlayLists(library.items);
    expect(queue.map((g) => [g.id, g.queuePosition])).toEqual([["First", 1], ["Locked", 2], ["Other", 3]]);
    expect(later.map((g) => g.id)).toEqual(["Parked", "Deferred"]);
    expect(recent.map((g) => g.id)).toEqual(["New"]);
    const moved = getPlayLists(previewMove(library.items, { gameId: "First", command: "demote" }));
    expect(moved.queue.map((g) => g.id)).toEqual(["Other", "Locked", "First"]);
    expect(moved.queue[2].queueRank).toBe(1000);
    expect(getPlayLists(buildPlayLibrary(items, defaultSettings(), tomorrow).items).queue[1].id).toBe("Deferred");
  });

  it("previews a long drop by shifting only the available unlocked rows", () => {
    const games = buildPlayLibrary([...items, game({ id: "Last", queueRank: 9000 })], defaultSettings(), now).items;
    const moved = previewMove(games, { gameId: "Last", command: "move_before", targetGameId: "First" });
    expect(getPlayLists(moved).queue.map((g) => [g.id, g.queuePosition, g.queueRank])).toEqual([
      ["Last", 1, 9000], ["Locked", 2, 3000], ["First", 3, 1000], ["Other", 4, 4000],
    ]);
    expect(getPlayLists(games).queue.map((g) => g.id)).toEqual(["First", "Locked", "Other", "Last"]);
    expect(getPlayLists(moved).later).toEqual(getPlayLists(games).later);
  });

  it.each([
    [false, "First", "Other", "move_after", "1000", "4000"],
    [true, "Other", "First", "move_before", "4000", "1000"],
  ] as const)("saves a single guarded drop on queuePage=%s", async (queuePage, from, to, command, rank, targetRank) => {
    render(<PlayBoard library={library} queuePage={queuePage} />);
    const grip = screen.getByRole("button", { name: `Drag ${from} to reorder` });
    expect(screen.queryByRole("button", { name: "Drag Locked to reorder" })).toBeNull();
    const destination = screen.getByText(to);
    const pointer = mockDrag(grip, destination);
    fireEvent.pointerDown(grip, pointer);
    fireEvent.pointerMove(grip, { ...pointer, clientY: 220 });
    expect(actions.queueCommandFeedbackAction).not.toHaveBeenCalled();
    fireEvent.pointerUp(grip, { ...pointer, clientY: 220 });
    fireEvent.click(grip, { detail: 1 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(actions.queueCommandFeedbackAction).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(actions.queueCommandFeedbackAction.mock.calls[0][0])).toMatchObject({
      gameId: from, command, targetGameId: to, expectedRank: rank, expectedTargetRank: targetRank, availableOnly: "true",
    });
    await waitFor(() => expect(grip.getAttribute("aria-disabled")).toBe("false"));
  });

  it("ignores cancelled gestures and drops on locked, unrelated, or unchanged rows", () => {
    render(<PlayBoard library={library} />);
    const grip = screen.getByRole("button", { name: "Drag First to reorder" });
    for (const mode of ["Escape", "pointercancel", "outside", "First", "Locked"]) {
      const hit = mode === "outside" ? document.body : screen.getByText(["First", "Locked"].includes(mode) ? mode : "Other");
      const pointer = mockDrag(grip, hit);
      fireEvent.pointerDown(grip, pointer);
      fireEvent.pointerMove(grip, { ...pointer, clientY: 220 });
      if (mode === "Escape") fireEvent.keyDown(window, { key: mode });
      if (mode === "pointercancel") fireEvent.pointerCancel(grip, pointer);
      fireEvent.pointerUp(grip, { ...pointer, clientY: 220 });
    }
    expect(actions.queueCommandFeedbackAction).not.toHaveBeenCalled();
    fireEvent.click(grip);
    expect(screen.getByRole("spinbutton", { name: "Queue position" })).toBeTruthy();
  });

  it("keeps navigation, notes and installation context without a wall of metrics", () => {
    render(<PlayBoard library={library} />);
    expect(screen.getByText("Third save")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Launch Current" }).getAttribute("href")).toBe("steam://run/100");
    expect(screen.queryByText("Est. time used")).toBeNull();
    expect(screen.queryByText("Deferred")).toBeNull();
    expect(screen.getByRole("button", { name: "Move First up" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "Move Locked down" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move Other up" }));
    const [form] = actions.queueCommandFeedbackAction.mock.calls[0];
    expect(Object.fromEntries(form)).toMatchObject({
      gameId: "Other", command: "promote", expectedRank: "4000", availableOnly: "true",
    });
  });

  it("keeps a full rotation intact until the user chooses the exact outgoing game", async () => {
    render(<PlayBoard library={{ ...library, cap: 1 }} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Swap in" })[0]);
    expect(actions.rotationCommandFeedbackAction).not.toHaveBeenCalled();
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: /Current/ }));
    await waitFor(() => expect(actions.rotationCommandFeedbackAction).toHaveBeenCalledTimes(1));
    const [form] = actions.rotationCommandFeedbackAction.mock.calls[0];
    expect(Object.fromEntries(form)).toMatchObject({
      command: "play", gameId: "First", replacementGameId: "Current", expectedActive: "false",
    });
  });

  it("can swap from an active card with room to spare and find an unqueued game by Steam ID", async () => {
    render(<PlayBoard library={library} />);
    fireEvent.click(screen.getByRole("button", { name: "Swap out Current" }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "724" } });
    fireEvent.click(dialog.getByRole("button", { name: /New/ }));
    await waitFor(() => expect(actions.rotationCommandFeedbackAction).toHaveBeenCalledTimes(1));
    const [form] = actions.rotationCommandFeedbackAction.mock.calls[0];
    expect(Object.fromEntries(form)).toMatchObject({ command: "play", gameId: "New", replacementGameId: "Current", expectedRank: "" });
  });

  it("can retrieve a deferral early or queue a recent addition without opening its details", async () => {
    render(<PlayBoard library={library} />);
    fireEvent.click(screen.getByRole("button", { name: /Later/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Back to queue" })[1]);
    const [form] = actions.rotationCommandFeedbackAction.mock.calls[0];
    expect(Object.fromEntries(form)).toMatchObject({ command: "unskip", gameId: "Deferred" });
    await waitFor(() => expect(screen.getByRole("region", { name: "Games" }).getAttribute("aria-busy")).toBe("false"));
    fireEvent.click(screen.getByRole("button", { name: /Recently added/ }));
    fireEvent.click(screen.getByRole("button", { name: "Queue" }));
    expect(Object.fromEntries(actions.queueCommandFeedbackAction.mock.calls[0][0])).toMatchObject({
      command: "add_to_queue", gameId: "New",
    });
  });

  it("limits mounted rows while search still covers every game", () => {
    const large = buildPlayLibrary(Array.from({ length: 614 }, (_, i) => game({
      id: "Game " + i, queueRank: (i + 1) * 1000,
    })), defaultSettings(), now);
    render(<PlayBoard library={large} queuePage />);
    expect(screen.getAllByRole("listitem")).toHaveLength(25);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Game 613" } });
    expect(screen.getByText("Game 613")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Drag .* to reorder/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Move Game 613 down" }).hasAttribute("disabled")).toBe(true);
  });
});

// jsdom has PointerEvent but no layout engine or native pointer capture.
function mockDrag(grip: HTMLElement, hit: HTMLElement) {
  grip.setPointerCapture = vi.fn();
  grip.hasPointerCapture = () => true;
  grip.releasePointerCapture = vi.fn();
  document.elementFromPoint = () => hit;
  return { pointerId: 1, isPrimary: true, button: 0, clientX: 48, clientY: 90 };
}
