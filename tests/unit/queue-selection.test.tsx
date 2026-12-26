// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Controls } from "@/components/dashboard/game-controls";
import { QueueDragHandle } from "@/components/dashboard/queue-drag-handle";
import { QueueCheck, QueueToolbar, useQueueSelection } from "@/components/dashboard/queue-selection";
import { buildPlayLibrary, getPlayLists, type PlayGame } from "@/lib/backlog/play-library";
import { defaultSettings } from "@/lib/db/repository";
import { game } from "./dashboard-fixture";

const { active, queue, later } = getPlayLists(buildPlayLibrary([
  game({ id: "Solo", currentRotation: true }),
  game({ id: "First", queueRank: 1000 }),
  game({ id: "Locked", queueRank: 2000, queueLocked: true }),
  game({ id: "Third", queueRank: 3000 }),
  game({ id: "Parked", status: "parked", parkedForLater: true }),
  game({ id: "Delayed", queueRank: 4000, rotationSkipUntil: new Date("2099-01-01") }),
], defaultSettings()).items);

const run = vi.fn();
const bulk = vi.fn();
const controls = { busy: false, full: false, skipDays: 90, run, bulk, show: vi.fn() } satisfies Controls;
function Board({ tab = "queue", rows = tab === "queue" ? queue : later }: { tab?: "queue" | "later"; rows?: PlayGame[] }) {
  const selection = useQueueSelection(tab, rows, controls);
  return (
    <div data-play-board>
      <input aria-label="Filter" />
      <article data-swap-game="Solo">
        <QueueDragHandle game={active[0]} controls={controls} queue={queue} />
      </article>
      <button data-start-game>Start here</button>
      <QueueToolbar selection={selection} />
      <ol>{rows.map((item) => (
        <li key={item.id} data-list-game={item.id} value={item.queuePosition ?? undefined}>
          {selection.active ? <QueueCheck selection={selection} game={item} /> :
            !item.queueLocked && <QueueDragHandle game={item} controls={controls} queue={queue} />}
        </li>
      ))}</ol>
    </div>
  );
}

const button = (name: string) => screen.getByRole("button", { name });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Queue selection and keyboard controls", () => {
  it("submits visible unlocked games in queue order regardless of click order", () => {
    render(<Board />);
    fireEvent.click(button("Select games"));
    expect(screen.queryByRole("checkbox", { name: "Select Locked" })).toBeNull();
    fireEvent.click(screen.getByText("Third"));
    fireEvent.click(screen.getByText("First"));
    fireEvent.click(button("Move selected to bottom"));
    expect(bulk).toHaveBeenCalledWith([queue[0], queue[2]], "move_to_bottom", undefined);
    expect(button("Select games")).toBeTruthy();
  });

  it("clears picks on tab change and returns both parked and deferred games", () => {
    const { rerender } = render(<Board />);
    fireEvent.click(button("Select games"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all visible games" }));
    expect(screen.getByText("2 selected")).toBeTruthy();
    rerender(<Board tab="later" />);
    fireEvent.click(button("Select games"));
    expect(screen.getByText("0 selected")).toBeTruthy();
    fireEvent.keyDown(window, { key: "a", ctrlKey: true });
    fireEvent.click(button("Back to queue"));
    expect(bulk).toHaveBeenCalledWith(later, "return", undefined);
  });

  it("caps group changes at the first hundred available games", () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({ ...queue[0], id: String(i), title: `Game ${i}` }));
    render(<Board rows={rows} />);
    fireEvent.click(button("Select games"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select first 100 visible games" }));
    expect(screen.getByText("100 selected")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Select Game 100" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Park"));
    expect(bulk).toHaveBeenCalledWith(rows.slice(0, 100), "park", undefined);
  });

  it("navigates and selects from the keyboard but ignores typing and open dialogs", () => {
    render(<Board />);
    const input = screen.getByRole("textbox");
    input.focus();
    fireEvent.keyDown(input, { key: "j" });
    fireEvent.keyDown(input, { key: "?" });
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole("dialog")).toBeNull();
    input.blur();
    fireEvent.keyDown(window, { key: "j" });
    expect(document.activeElement).toBe(button("Drag First to reorder"));
    fireEvent.keyDown(window, { key: "x" });
    expect(screen.getByText("1 selected")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    const focus = document.activeElement;
    fireEvent.keyDown(window, { key: "j" });
    expect(document.activeElement).toBe(focus);
  });
});

it("targets the exact solo game, a free slot, or an unlocked pause position", () => {
  render(<Board />);
  function drag(from: HTMLElement, to: HTMLElement) {
    from.setPointerCapture = vi.fn();
    from.hasPointerCapture = () => false;
    document.elementFromPoint = () => to;
    const event = { isPrimary: true, pointerId: 1, button: 0, clientX: 24, clientY: 12 };
    fireEvent.pointerDown(from, event);
    fireEvent.pointerMove(from, { ...event, clientY: 110 });
    fireEvent.pointerUp(from, { ...event, clientY: 110 });
  }
  const grip = button("Drag First to reorder");
  const playing = button("Drag Solo to Up next");
  drag(grip, playing);
  expect(run).toHaveBeenLastCalledWith(queue[0], "play", { replacementGameId: "Solo" });
  drag(grip, button("Start here"));
  expect(run).toHaveBeenLastCalledWith(queue[0], "play");
  drag(playing, screen.getAllByRole("listitem")[2]);
  expect(run).toHaveBeenLastCalledWith(active[0], "pause", { targetGameId: "Third" });
  drag(playing, screen.getAllByRole("listitem")[1]);
  expect(run).toHaveBeenCalledTimes(3);
});
