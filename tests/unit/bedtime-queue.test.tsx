// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BedtimeQueue } from "@/components/dashboard/bedtime-queue";
import { bedtimeRequest } from "@/lib/backlog/bedtime";
import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const library = buildPlayLibrary([
  game({ id: "First", queueRank: 1000, bedtimeRank: 400, bedtimeTried: true, bedtimeImpression: "Play with a controller" }),
  game({ id: "Locked", queueRank: 2000, queueLocked: true, bedtimeRank: 300, playedOnMac: true }),
  game({ id: "Last", queueRank: 3000, bedtimeRank: 200 }),
  game({ id: "Current", currentRotation: true, status: "in_progress", bedtimeRank: 100 }),
  game({ id: "Mac", steamAppId: 402, macSupported: true }),
  game({ id: "Unknown", steamAppId: 403, installed: true }),
  game({ id: "Later", queueRank: 4000, bedtimeRank: 500, rotationSkipUntil: new Date("2027-01-02T00:00:00Z") }),
], defaultSettings(), new Date("2026-12-26T00:00:00Z"));

const order = ["Current", "Last", "Locked", "First", "Later"];
const { items } = library;

function setup(full = false) {
  const save = vi.fn().mockResolvedValue(true);
  const controls = { busy: false, full, first: "First", last: "Last", skipDays: 1, show: vi.fn(), run: vi.fn(), bulk: vi.fn() };
  const { rerender } = render(<BedtimeQueue library={library} controls={controls} onBedtime={save} />);
  return { save, ...controls, refresh: (next: typeof items) => rerender(
    <BedtimeQueue library={{ ...library, items: next }} controls={controls} onBedtime={save} />,
  ) };
}

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
async function menu(id: string) {
  fireEvent.keyDown(button("More actions for " + id), { key: "Enter" });
  return within(await screen.findByRole("menu"));
}

const originalHitTest = document.elementFromPoint;
afterEach(() => {
  cleanup();
  document.elementFromPoint = originalHitTest;
});

describe("Bedtime queue", () => {
  it("uses only Mac listings in Bedtime and preserves its order on close", () => {
    const { refresh, run, save } = setup();
    refresh(items.map(item => ({ ...item, macSupported: true })));
    click("Pick for me");
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.queryByRole("radio", { name: "PC" })).toBeNull();
    const links = () => dialog.getAllByRole("link").map(link => link.getAttribute("href"))
      .filter(href => href?.startsWith("/games/"));
    const first = links();
    click("Last one");
    expect([...first, ...links()].sort()).toEqual(["/games/Current", "/games/First", "/games/Last", "/games/Locked"]);
    click("Close");
    expect(screen.getAllByRole("listitem").map(row => row.dataset.bedtimeGame)).toEqual(order);
    expect(run).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("lets the player limit the picker to Mac listings or add unknown titles by Steam ID", async () => {
    const { save, run, show } = setup();
    expect(screen.getByRole("link", { name: "Main queue" }).getAttribute("href")).toBe("/queue");
    click("Add game");
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/Mac unknown/)).toBeTruthy();
    expect(dialog.queryByText(/Installed/)).toBeNull();
    expect(dialog.queryByRole("button", { name: "Add First to Bedtime" })).toBeNull();
    click("Mac listed");
    expect(dialog.queryByText("Unknown")).toBeNull();
    expect(dialog.getByText("Mac")).toBeTruthy();
    click("Mac listed");
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "403" } });
    click("Add Unknown to Bedtime");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenCalledWith({ gameId: "Unknown", command: "add" });
    expect(run).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("suggests Mac games on an empty list, with a choice of which games to append together", async () => {
    const { refresh, save, run, show } = setup();
    refresh(items.map(item => ({
      ...item, bedtimeRank: null, macSupported: item.id === "Unknown" ? null : item.id !== "Last",
    })));
    click("Suggest three");
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(/Apple silicon/)).toBeTruthy();
    expect(dialog.getAllByRole("button", { pressed: false })).toHaveLength(3);
    for (const name of ["Current", "Later", "Unknown", "Last"]) {
      expect(dialog.queryByRole("button", { name: "Select " + name })).toBeNull();
    }
    click("Select Mac");
    click("Select First");
    click("Select Locked");
    click("Deselect First");
    expect(save).not.toHaveBeenCalled();
    save.mockResolvedValueOnce(false);
    click("Add 2 to Bedtime");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(button("Select Mac").getAttribute("aria-pressed")).toBe("true");
    click("Add 2 to Bedtime");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenLastCalledWith({ gameId: "Mac", alsoAdd: ["Locked"], command: "add", suggested: true });
    expect(run).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("keeps existing picks out of library suggestions, with no writes on cancel", () => {
    const { save, refresh } = setup();
    refresh(items.map(item => ({ ...item, macSupported: item.id !== "Unknown" })));
    click("Add game");
    click("Suggest three");
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getAllByRole("button", { pressed: false })).toHaveLength(1);
    click("Select Mac");
    click("Close");
    expect(save).not.toHaveBeenCalled();
    expect(screen.getAllByRole("listitem").map(row => row.dataset.bedtimeGame)).toEqual(order);
  });

  it("allows explicit manual selections across searches, even without a Mac listing", async () => {
    const { save } = setup();
    click("Add game");
    click("Select several");
    click("Select Unknown");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "402" } });
    click("Select Mac");
    click("Add 2 to Bedtime");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ gameId: "Unknown", command: "add", alsoAdd: ["Mac"] });
  });

  it("rejects duplicate games and batch fields on non-add commands", () => {
    const gameId = "cb281e09-2cfb-4858-aa55-b222ba1ff3db";
    const batch = { gameId, command: "add", expectedRank: null, alsoAdd: ["6da34efd-48e1-4674-bd78-4511343e0fcf"] };
    expect(bedtimeRequest.safeParse(batch).success).toBe(true);
    expect(bedtimeRequest.safeParse({ ...batch, alsoAdd: [gameId.toUpperCase()] }).success).toBe(false);
    expect(bedtimeRequest.safeParse({ ...batch, expectedRank: 1 }).success).toBe(false);
    expect(bedtimeRequest.safeParse({ ...batch, command: "remove", expectedRank: 1 }).success).toBe(false);
  });

  it("keeps Bedtime order independent even with locked, deferred or active games", async () => {
    const { save, run, show } = setup();
    expect(screen.getAllByRole("listitem").map(row => row.dataset.bedtimeGame)).toEqual(order);
    expect(screen.getByText(/Played on Mac · Main #2 \(locked\)/)).toBeTruthy();
    expect(button("Move Current up in Bedtime").hasAttribute("disabled")).toBe(true);
    click("Move Locked up in Bedtime");
    fireEvent.keyDown(button("Reorder Current in Bedtime"), { key: "ArrowDown" });
    click("Reorder Later in Bedtime");
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    click("Move in Bedtime");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save.mock.calls.map(([edit]) => edit)).toEqual([
      { gameId: "Locked", command: "move_before", targetGameId: "Last" },
      { gameId: "Current", command: "move_after", targetGameId: "Last" },
      { gameId: "Later", command: "move_before", targetGameId: "Current" },
    ]);
    expect(run).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("only accepts drops within Bedtime and cannot pause a main rotation game", () => {
    const { save, run } = setup();
    const grip = button("Reorder Current in Bedtime");
    grip.setPointerCapture = vi.fn();
    grip.hasPointerCapture = () => true;
    grip.releasePointerCapture = vi.fn();
    const pointer = { pointerId: 1, isPrimary: true, button: 0, clientX: 48, clientY: 90 };
    const outside = document.createElement("div");
    outside.dataset.pauseFirst = "";
    for (const hit of [outside, screen.getByText("Locked")]) {
      document.elementFromPoint = () => hit;
      fireEvent.pointerDown(grip, pointer);
      fireEvent.pointerMove(grip, { ...pointer, clientY: 220 });
      fireEvent.pointerUp(grip, { ...pointer, clientY: 220 });
    }
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ gameId: "Current", command: "move_after", targetGameId: "Locked" });
    expect(run).not.toHaveBeenCalled();
  });

  it("keeps trying, writing impressions and removing separate from main actions", async () => {
    const { save, run, show } = setup();
    expect(screen.getByRole("link", { name: "Launch First in Steam" }).getAttribute("href")).toBe("steam://run/100");
    click("Tried First");
    expect(save).toHaveBeenCalledWith({ gameId: "First", command: "tried", tried: false });
    click("Impression of First");
    const note = screen.getByRole("textbox");
    expect((note as HTMLTextAreaElement).value).toBe("Play with a controller");
    fireEvent.change(note, { target: { value: "  Great on the Mac  " } });
    save.mockResolvedValueOnce(false);
    click("Save impression");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((note as HTMLTextAreaElement).value).toContain("Great on the Mac");
    click("Save impression");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenLastCalledWith({ gameId: "First", command: "impression", impression: "Great on the Mac" });
    const actions = await menu("Locked");
    expect(actions.queryByText("Main queue")).toBeNull();
    fireEvent.click(actions.getByText("Remove from Bedtime"));
    expect(save).toHaveBeenLastCalledWith({ gameId: "Locked", command: "remove" });
    expect(run).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("preserves a draft when another device updates the impression", () => {
    const { save, refresh } = setup();
    click("Impression of First");
    const note = screen.getByRole("textbox") as HTMLTextAreaElement;
    fireEvent.change(note, { target: { value: "Try again tomorrow" } });
    refresh(items.map(item => item.id === "First" ? { ...item, bedtimeImpression: "Try headphones" } : item));
    expect(note.value).toBe("Try again tomorrow");
    expect(screen.getByRole("alert").textContent).toContain("Copy your draft");
    expect(button("Save impression").hasAttribute("disabled")).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("requires an explicit main menu selection before moving a game, deferring it or choosing a swap", async () => {
    const { save, run, show } = setup(true);
    const game = items.find(item => item.id === "Last");
    const actions = await menu("Last");
    expect(run).not.toHaveBeenCalled();
    fireEvent.click(actions.getByText("Move up in main queue"));
    expect(run).toHaveBeenCalledWith(game, "promote");
    fireEvent.click((await menu("Last")).getByText(/Defer in main queue/));
    expect(show).toHaveBeenLastCalledWith({ kind: "defer", game });
    fireEvent.click((await menu("Last")).getByText(/Swap into Now playing/));
    expect(show).toHaveBeenLastCalledWith({ kind: "replace", game });
    expect(run).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });
});
