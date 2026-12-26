// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BoardReturnLink } from "@/components/dashboard/board-navigation";
import { PlayBoard } from "@/components/dashboard/play-board";
import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const write = vi.hoisted(() => vi.fn());
vi.mock("@/server/actions/game-actions", () => ({
  queueCommandFeedbackAction: write, rotationCommandFeedbackAction: write, boardBatchAction: write,
  autoSaveGameFieldAction: write, bedtimeAction: write, saveResumeNoteAction: write,
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const settings = { ...defaultSettings(), queueSlidingWindowSize: 5 };
const games = Array.from({ length: 32 }, (_, i) =>
  game({ id: "g" + (i + 1), title: "Space " + (i + 1), queueRank: 1000 * (i + 1), installed: true }));
const library = buildPlayLibrary(games, settings);
const sessionKey = "board:test";
const rows = () => Array.from(document.querySelectorAll<HTMLElement>("[data-list-game]"), row => row.dataset.listGame);
const link = (id: string) => document.querySelector<HTMLAnchorElement>('[data-list-game="' + id + '"] a')!;
function visit(id: string) {
  const target = link(id);
  target.addEventListener("click", event => event.preventDefault(), { once: true });
  fireEvent.click(target);
}
function focusedGame() {
  return document.activeElement?.closest<HTMLElement>("[data-list-game]")?.dataset.listGame;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  expect(write).not.toHaveBeenCalled();
});

describe("returning to the board", () => {
  it("jumps without reordering and finds the same game if it moves beyond the previous visible range", async () => {
    const board = render(<PlayBoard library={library} queuePage sessionKey={sessionKey} />);
    expect(rows()).toHaveLength(25);
    fireEvent.click(screen.getByRole("button", { name: "Jump to position" }));
    const position = screen.getByRole("spinbutton");
    fireEvent.change(position, { target: { value: "30" } });
    fireEvent.submit(position.closest("form")!);
    await waitFor(() => expect(focusedGame()).toBe("g30"));
    expect(rows()).toEqual(games.map(game => game.id));
    board.unmount();

    const fresh = render(<PlayBoard library={library} queuePage sessionKey={sessionKey} />);
    visit("g2");
    fresh.unmount();
    const changed = games.map(game => game.id === "g2" ? { ...game, queueRank: 50000 } : game);
    render(<PlayBoard library={buildPlayLibrary(changed, settings)} queuePage sessionKey={sessionKey} />);
    await waitFor(() => expect(focusedGame()).toBe("g2"));
    expect(rows().at(-1)).toBe("g2");
    expect(rows().slice(0, 2)).toEqual(["g1", "g3"]);
  });

  it("restores the list, search, filters and deep range, falling back to a neighboring row if removed", async () => {
    window.history.replaceState(null, "", "/queue?installed=1");
    const board = render(<PlayBoard library={library} queuePage sessionKey={sessionKey} />);
    expect(screen.queryByRole("button", { name: "Jump to position" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Later/ }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Space" } });
    fireEvent.click(screen.getByRole("button", { name: "Show 7 more" }));
    const id = rows().at(-1)!;
    const neighbor = rows().at(-2);
    visit(id);
    board.unmount();
    const detail = render(<BoardReturnLink sessionKey={sessionKey} gameId={id} />);
    expect(screen.getByRole("link", { name: "Back to queue" }).getAttribute("href")).toBe("/queue?installed=1");
    detail.unmount();
    render(<PlayBoard library={buildPlayLibrary(games.filter(game => game.id !== id), settings)}
      queuePage sessionKey={sessionKey} />);
    await waitFor(() => expect(focusedGame()).toBe(neighbor));
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("Space");
    expect(rows()).toHaveLength(31);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("button", { name: /^Later/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("returns from details to the filtered picks and focuses the same game even if its page changes", async () => {
    window.history.replaceState(null, "", "/queue?installed=1");
    const board = render(<PlayBoard library={library} queuePage sessionKey={sessionKey} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Space 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Pick for me" }));
    fireEvent.click(screen.getByRole("button", { name: "Next three" }));
    expect(screen.getByText("4–6 of 13 matches")).toBeTruthy();
    const pick = screen.getByRole("dialog").querySelector<HTMLAnchorElement>("[data-picker-game]")!;
    const id = pick.dataset.pickerGame!;
    pick.addEventListener("click", event => event.preventDefault(), { once: true });
    fireEvent.click(pick);
    board.unmount();

    const detail = render(<BoardReturnLink sessionKey={sessionKey} gameId={id} />);
    expect(screen.getByRole("link", { name: "Back to picks" }).getAttribute("href")).toBe("/queue?installed=1");
    detail.unmount();

    const changed = games.map(game => game.id === id ? { ...game, queueRank: 50000 } : game);
    render(<PlayBoard library={buildPlayLibrary(changed, settings)} queuePage sessionKey={sessionKey} />);
    await waitFor(() => expect(document.activeElement?.getAttribute("data-picker-game")).toBe(id));
    expect(screen.getByText(/13 of 13 matches$/)).toBeTruthy();
    expect(screen.getByRole("dialog").querySelectorAll("[data-picker-game]")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Remove Installed on PC from board and picks" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Remove Search .*Space 2.* from board and picks/ })).toBeTruthy();
  });

  it("recovers Home on reload without carrying a bulk selection", async () => {
    const board = render(<PlayBoard library={library} sessionKey={sessionKey} />);
    expect(screen.queryByRole("button", { name: "Jump to position" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Show .* more/ }));
    const visible = rows();
    const target = link(visible.at(-1)!).closest("li")!;
    fireEvent.click(screen.getByRole("button", { name: "Select games" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Space 1" }));
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 200, 300, 72));
    fireEvent(window, new Event("pagehide"));
    board.unmount();
    render(<PlayBoard library={library} sessionKey={sessionKey} />);
    await waitFor(() => expect(focusedGame()).toBe(visible.at(-1)));
    expect(rows()).toEqual(visible);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(window.sessionStorage.getItem(sessionKey)).toBeNull();
  });

  it("ignores unrelated accounts and untrusted or unavailable storage", () => {
    const board = render(<PlayBoard library={library} sessionKey={sessionKey} />);
    visit("g1");
    board.unmount();
    const detail = render(<BoardReturnLink sessionKey="other" gameId="g1" />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/backlog");
    window.sessionStorage.setItem(sessionKey, JSON.stringify({
      href: "//other.example", id: "g1", tab: "queue", query: "", limit: 25, index: 0,
    }));
    detail.rerender(<BoardReturnLink sessionKey={sessionKey} gameId="g1" />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/backlog");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Blocked"); });
    detail.rerender(<BoardReturnLink sessionKey={sessionKey} gameId="g1" />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/backlog");
  });
});
