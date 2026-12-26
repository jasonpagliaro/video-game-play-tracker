// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
}));
vi.mock("@/server/actions/game-actions", () => actions);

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
  document.elementFromPoint = originalHitTest;
  vi.clearAllMocks();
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
    expect(screen.getByRole("button", { name: "Add game" })).toBeTruthy();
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
