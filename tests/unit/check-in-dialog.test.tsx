// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CheckInHistory } from "@/components/backlog/check-in-history";
import { CheckInDialog } from "@/components/dashboard/check-in-dialog";
import type { CheckInEntry, CheckInGame } from "@/lib/backlog/check-ins";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/server/actions/game-actions", () => ({ saveCheckInAction: save }));

const previous: CheckInEntry = {
  id: "prior", date: Date.parse("2026-12-21T10:30:00Z"), minutes: 85, decision: "continue",
  milestone: "Opened the gate", notes: "Try the lift", fun: 4, friction: null, desire: null,
};
const game: CheckInGame = {
  id: "game", title: "Moonbase", status: "in_progress", currentRotation: false, coopRotation: true,
  playtimeMinutes: 220, checkIn: previous, checkInDue: true,
};
const button = (name: string) => screen.getByRole("button", { name });
const type = (name: string, value: string) => fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });

afterEach(() => { cleanup(); save.mockReset(); });

describe("active game check-ins", () => {
  it("saves just the explicit decision, ratings and milestone against the original co-op snapshot", async () => {
    save.mockResolvedValueOnce({ ok: true });
    const { rerender } = render(<CheckInHistory game={game} history={[previous]} />);
    fireEvent.click(button("Check-in due"));
    rerender(<CheckInHistory game={{ ...game, checkIn: null }} history={[]} />);
    fireEvent.click(screen.getByRole("radio", { name: "Pause" }));
    expect(screen.getByText(/end of your main queue/)).toBeTruthy();
    type("Milestone", "  Crossed the bridge ");
    type("Check-in notes", "  Find a shortcut ");
    fireEvent.click(screen.getByText("Rate this session"));
    const rate = (name: string) => fireEvent.click(within(screen.getByRole("group", { name })).getByRole("button", { name: "3" }));
    rate("Fun");
    rate("Friction");
    rate("Friction");
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button("Save check-in"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenCalledWith({
      gameId: game.id, expectedStatus: "in_progress", expectedCoop: true, expectedLastId: previous.id,
      decision: "pause", milestone: "Crossed the bridge", notes: "Find a shortcut", fun: 3,
    });
  });

  it("rejects blank DNF reasons, blocks duplicate submits and preserves a failed draft", async () => {
    let finish!: (result: { ok: false; message: string }) => void;
    save.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const close = vi.fn();
    render(<CheckInDialog game={game} close={close} />);
    fireEvent.click(screen.getByRole("radio", { name: "Did not finish" }));
    type("Reason for stopping", "   ");
    const submit = button("Save check-in");
    const form = submit.closest("form")!;
    expect(submit.hasAttribute("disabled")).toBe(true);
    fireEvent.submit(form);
    expect(save).not.toHaveBeenCalled();
    type("Reason for stopping", " Too repetitive ");
    type("Milestone", "Second floor");
    fireEvent.click(submit);
    expect(submit.hasAttribute("disabled")).toBe(true);
    fireEvent.submit(form);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ decision: "dnf", reason: "Too repetitive" }));
    finish({ ok: false, message: "Refresh first" });
    expect((await screen.findByRole("alert")).textContent).toBe("Refresh first");
    expect(screen.getByDisplayValue("Second floor")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Reason for stopping" })).toHaveProperty("value", " Too repetitive ");
    expect(close).not.toHaveBeenCalled();
  });

  it("shows dated milestones after leaving the rotation with no further actions", () => {
    const last = { ...previous, id: "last", date: previous.date + 86_400_000, milestone: "Final room", decision: "complete" } as const;
    render(<CheckInHistory game={{ ...game, status: "completed", coopRotation: false, checkIn: last }} history={[last, previous]} />);
    expect(screen.queryByRole("button", { name: "Check in" })).toBeNull();
    const latest = within(screen.getAllByRole("article")[0]);
    expect(latest.getByText("Final room")).toBeTruthy();
    expect(latest.getByText("Completed")).toBeTruthy();
    expect(latest.getByRole("time").getAttribute("datetime")).toBe(new Date(last.date).toISOString());
    fireEvent.click(screen.getByText(/Earlier check-ins/));
    expect(screen.getByText("Opened the gate")).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });
});
