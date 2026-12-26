import { beforeEach, describe, expect, it, vi } from "vitest";

const repositoryMocks = vi.hoisted(() => ({
  addQueuedGameToRotation: vi.fn(),
  applyQueueCommand: vi.fn(),
  applyBoardBatch: vi.fn(),
  applyRotationCommand: vi.fn(),
  bulkUpdateGames: vi.fn(),
  fillRotationFromQueue: vi.fn(),
  getGameVisibilitySnapshot: vi.fn(),
  markGameWontCompleteFromSuggestion: vi.fn(),
  parkGameForLater: vi.fn(),
  previewQueueSort: vi.fn(),
  returnParkedGameToQueue: vi.fn(),
  setCurrentRotation: vi.fn(),
  setInstalled: vi.fn(),
  skipRotationSuggestion: vi.fn(),
  sortUserQueue: vi.fn(),
  updateGameFields: vi.fn(),
  updateGameStatus: vi.fn(),
}));
const cookieMocks = vi.hoisted(() => ({
  set: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => cookieMocks),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: vi.fn(async () => ({ id: "user-1", email: "user@example.com", role: "authenticated" })),
}));

vi.mock("@/lib/db/repository", () => repositoryMocks);

import { revalidatePath } from "next/cache";
import {
  autoSaveGameFieldAction,
  boardBatchAction,
  queueCommandFeedbackAction,
  rotationCommandFeedbackAction,
  returnParkedGameToQueueFeedbackAction,
  sortQueueFeedbackAction,
} from "@/server/actions/game-actions";
import { ACTION_FEEDBACK_COOKIE, parseActionFeedback } from "@/lib/action-feedback";
import type { GameVisibilitySnapshot } from "@/lib/backlog/autosave";

function formData(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    data.set(key, value);
  }
  return data;
}

function visibilitySnapshot(overrides: Partial<GameVisibilitySnapshot> = {}): GameVisibilitySnapshot {
  return {
    id: "game-1",
    title: "Game",
    status: "not_started",
    currentRotation: false,
    queueRank: null,
    backlogSlot: "action",
    completionType: "completable",
    syncState: "imported",
    playtimeMinutes: 0,
    detailHref: "/games/game-1",
    ...overrides,
  };
}

describe("game action feedback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repositoryMocks.getGameVisibilitySnapshot.mockResolvedValue(visibilitySnapshot());
  });

  it("confirms when a game is forced into Up next", async () => {
    await queueCommandFeedbackAction(formData({ gameId: "game-1", command: "force_next_in_queue" }));

    expect(repositoryMocks.applyQueueCommand).toHaveBeenCalledWith(
      { id: "user-1", email: "user@example.com", role: "authenticated" },
      { gameId: "game-1", command: "force_next_in_queue", targetGameId: undefined },
    );
    expect(cookieMocks.set).toHaveBeenCalledWith(
      ACTION_FEEDBACK_COOKIE,
      expect.any(String),
      expect.objectContaining({ maxAge: 30, path: "/", sameSite: "lax" }),
    );
    expect(parseActionFeedback(cookieMocks.set.mock.calls[0][1])).toMatchObject({
      status: "success",
      message: "Moved to Up next.",
    });
  });

  it("makes a successful move reversible and rejects malformed bulk commands", async () => {
    repositoryMocks.applyQueueCommand.mockResolvedValueOnce("token");
    await queueCommandFeedbackAction(formData({ gameId: "game-1", command: "promote" }));
    expect(parseActionFeedback(cookieMocks.set.mock.calls[0][1])).toMatchObject({ status: "success", undoToken: "token" });
    await boardBatchAction({ command: "park", selected: [] });
    expect(repositoryMocks.applyBoardBatch).not.toHaveBeenCalled();
    expect(parseActionFeedback(cookieMocks.set.mock.calls[1][1])?.status).toBe("error");
  });

  it("checks the source and destination when dragging a solo card to the queue", async () => {
    await rotationCommandFeedbackAction(formData({
      gameId: "current", command: "pause", targetGameId: "next", expectedActive: "true",
      expectedCoop: "false", expectedTargetRank: "2000", expectedSkipUntil: "",
    }));
    expect(repositoryMocks.applyRotationCommand).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      expect.objectContaining({ command: "pause", targetGameId: "next", expectedActive: true, expectedCoop: false,
        expectedTargetRank: 2000, expectedSkipUntil: null }),
    );
  });

  it("returns queue action errors for user-visible feedback", async () => {
    repositoryMocks.applyQueueCommand.mockRejectedValueOnce(new Error("Locked queue items cannot be moved."));

    await queueCommandFeedbackAction(formData({ gameId: "game-1", command: "promote" }));

    expect(parseActionFeedback(cookieMocks.set.mock.calls[0][1])).toMatchObject({
      status: "error",
      message: "Locked queue items cannot be moved.",
    });
  });

  it("checks the destination rank before forwarding a drop", async () => {
    const move = { gameId: "moved", command: "move_after", targetGameId: "other", expectedRank: "1000" };
    await queueCommandFeedbackAction(formData({ ...move, expectedTargetRank: "invalid" }));
    expect(repositoryMocks.applyQueueCommand).not.toHaveBeenCalled();
    expect(parseActionFeedback(cookieMocks.set.mock.calls[0][1])).toMatchObject({ status: "error" });
    await queueCommandFeedbackAction(formData({ ...move, expectedTargetRank: "4000" }));
    expect(repositoryMocks.applyQueueCommand).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      { ...move, expectedRank: 1000, expectedTargetRank: 4000 },
    );
  });

  it("passes the visible queue and optimistic state to authenticated commands", async () => {
    await queueCommandFeedbackAction(formData({
      gameId: "moved", command: "promote", expectedRank: "3000", availableOnly: "true",
    }));
    expect(repositoryMocks.applyQueueCommand).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      expect.objectContaining({ gameId: "moved", expectedRank: 3000, availableOnly: true }),
    );
    await rotationCommandFeedbackAction(formData({
      gameId: "next", command: "play", replacementGameId: "current",
      expectedActive: "false", expectedStatus: "parked", expectedRank: "",
    }));
    expect(repositoryMocks.applyRotationCommand).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user-1" }),
      expect.objectContaining({
        gameId: "next", command: "play", replacementGameId: "current",
        expectedActive: false, expectedStatus: "parked", expectedRank: null,
      }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/games/current");
    expect(revalidatePath).toHaveBeenCalledWith("/games/next");
    expect(parseActionFeedback(cookieMocks.set.mock.calls[1][1])?.status).toBe("success");
  });

  it("rejects bad snooze durations, unknown commands and malformed status without writing", async () => {
    await rotationCommandFeedbackAction(formData({ gameId: "a", command: "snooze", days: "-2" }));
    await rotationCommandFeedbackAction(formData({ gameId: "a", command: "constructor" }));
    await rotationCommandFeedbackAction(formData({ gameId: "a", command: "pause", expectedStatus: "bad" }));
    expect(repositoryMocks.applyRotationCommand).not.toHaveBeenCalled();
    expect(cookieMocks.set.mock.calls.map(([, feedback]) => parseActionFeedback(feedback)?.status))
      .toEqual(["error", "error", "error"]);
  });

  it("shows a stale swap failure without reporting success", async () => {
    repositoryMocks.applyRotationCommand.mockRejectedValueOnce(new Error("That replacement is no longer active."));
    await rotationCommandFeedbackAction(formData({ gameId: "a", command: "play", replacementGameId: "stale" }));
    expect(parseActionFeedback(cookieMocks.set.mock.calls[0][1])).toMatchObject({
      status: "error", message: "That replacement is no longer active.",
    });
  });

  it("confirms sort and return-to-queue actions", async () => {
    await sortQueueFeedbackAction(formData({ preset: "app_recommendation", scope: "all", preview: "confirmed" }));
    await returnParkedGameToQueueFeedbackAction(formData({ gameId: "game-1" }));

    expect(repositoryMocks.sortUserQueue).toHaveBeenCalledWith(
      { id: "user-1", email: "user@example.com", role: "authenticated" },
      "app_recommendation", "confirmed", undefined,
    );
    expect(repositoryMocks.returnParkedGameToQueue).toHaveBeenCalledWith(
      { id: "user-1", email: "user@example.com", role: "authenticated" },
      "game-1",
    );
    expect(parseActionFeedback(cookieMocks.set.mock.calls[0][1])).toMatchObject({
      status: "success",
      message: "Queue sorted.",
    });
    expect(parseActionFeedback(cookieMocks.set.mock.calls[1][1])).toMatchObject({
      status: "success",
      message: "Returned to queue.",
    });
  });
});

describe("game autosave revalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repositoryMocks.getGameVisibilitySnapshot.mockResolvedValue(visibilitySnapshot());
  });

  it("uses detail-only revalidation when backlog category saves outside the queue", async () => {
    repositoryMocks.updateGameFields.mockResolvedValueOnce({ queueAffected: false });
    repositoryMocks.getGameVisibilitySnapshot.mockResolvedValueOnce(visibilitySnapshot({ backlogSlot: "puzzle" }));

    const result = await autoSaveGameFieldAction({ gameId: "game-1", field: "backlogSlot", value: "puzzle" });

    expect(result).toMatchObject({ ok: true, value: { backlogSlot: "puzzle" } });
    expect(repositoryMocks.updateGameFields).toHaveBeenCalledWith(
      { id: "user-1", email: "user@example.com", role: "authenticated" },
      "game-1",
      { backlogSlot: "puzzle" },
    );
    expect(revalidatePath).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalledWith("/games/game-1");
  });

  it("uses full app revalidation when a queued game's finish style changes", async () => {
    repositoryMocks.updateGameFields.mockResolvedValueOnce({ queueAffected: true });
    repositoryMocks.getGameVisibilitySnapshot.mockResolvedValueOnce(
      visibilitySnapshot({ completionType: "sandbox", queueRank: 1000 }),
    );

    const result = await autoSaveGameFieldAction({ gameId: "game-1", field: "completionType", value: "sandbox" });

    expect(result).toMatchObject({ ok: true, value: { completionType: "sandbox", queueRank: 1000 } });
    expect(repositoryMocks.updateGameFields).toHaveBeenCalledWith(
      { id: "user-1", email: "user@example.com", role: "authenticated" },
      "game-1",
      { completionType: "sandbox" },
    );
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path)).toEqual([
      "/",
      "/backlog",
      "/rotation",
      "/queue",
      "/completed",
      "/dnf",
      "/parking-lot",
      "/ongoing",
      "/stats",
      "/games/game-1",
    ]);
  });
});
