"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import {
  ACTION_FEEDBACK_COOKIE,
  createActionFeedback,
  serializeActionFeedback,
} from "@/lib/action-feedback";
import type {
  BacklogSlot,
  CompletionType,
  GameStatus,
  PersonalInterest,
} from "@/lib/backlog/constants";
import {
  isBacklogSlot,
  isCompletionType,
  isGameStatus,
  isPersonalInterest,
  type AutoSaveGameFieldInput,
  type AutoSaveResult,
  type GameVisibilitySnapshot,
} from "@/lib/backlog/autosave";
import { isQueueCommand, isQueueSortPreset } from "@/lib/backlog/queue";
import { requireUser } from "@/lib/auth";
import { boardBatch } from "@/lib/backlog/board-batch";
import { bedtimeRequest } from "@/lib/backlog/bedtime";
import { checkInRequest, type CheckInDecision } from "@/lib/backlog/check-ins";
import { saveCheckIn } from "@/lib/db/check-ins";
import { applyBedtimeEdit, fillMissingMacSupport } from "@/lib/db/bedtime";
import { undoBoardChange } from "@/lib/db/board-undo";
import {
  addQueuedGameToRotation,
  applyBoardBatch,
  applyQueueCommand,
  applyRotationCommand,
  bulkUpdateGames,
  fillRotationFromQueue,
  getGameVisibilitySnapshot,
  markGameWontCompleteFromSuggestion,
  parkGameForLater,
  previewQueueSort,
  returnParkedGameToQueue,
  saveResumeNote,
  setCurrentRotation,
  setInstalled,
  skipRotationSuggestion,
  sortUserQueue,
  updateGameFields,
  updateGameStatus,
  type RotationCommand,
} from "@/lib/db/repository";

function revalidateApp(gameId?: string) {
  revalidatePath("/");
  revalidatePath("/backlog");
  revalidatePath("/rotation");
  revalidatePath("/queue");
  revalidatePath("/completed");
  revalidatePath("/dnf");
  revalidatePath("/parking-lot");
  revalidatePath("/ongoing");
  revalidatePath("/stats");
  if (gameId) revalidatePath(`/games/${gameId}`);
}

function revalidateGame(gameId: string) {
  revalidatePath(`/games/${gameId}`);
}

function errorMessage(error: unknown) {
  return error instanceof Error && !error.message.startsWith("Failed query:")
    ? error.message : "Unable to save change. Try again.";
}

function queueCommandFeedbackMessage(command: string) {
  if (command === "add_to_queue") return "Added to queue.";
  if (command === "force_next_in_queue") return "Moved to Up next.";
  if (command === "remove_from_queue") return "Removed from queue.";
  if (command === "move_to_top") return "Moved to top.";
  if (command === "move_to_bottom") return "Moved to bottom.";
  if (command === "promote") return "Moved up.";
  if (command === "demote") return "Moved down.";
  if (command === "move_before" || command === "move_after") return "Queue position updated.";
  return "Queue updated.";
}

async function setActionFeedback(status: "success" | "error", message: string, undoToken?: string | null) {
  const cookieStore = await cookies();
  const feedback = createActionFeedback(status, message);
  if (undoToken) feedback.undoToken = undoToken;
  cookieStore.set(ACTION_FEEDBACK_COOKIE, serializeActionFeedback(feedback), {
    maxAge: 30,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}

async function snapshotForSavedGame(user: Awaited<ReturnType<typeof requireUser>>, gameId: string) {
  const snapshot = await getGameVisibilitySnapshot(user, gameId);
  if (!snapshot) throw new Error("Game not found.");
  return snapshot;
}

export async function autoSaveGameFieldAction(
  input: AutoSaveGameFieldInput,
): Promise<AutoSaveResult<GameVisibilitySnapshot>> {
  const user = await requireUser();
  try {
    if (!input?.gameId) return { ok: false, message: "Game is missing." };
    let revalidateFullApp = true;
    let undo: string | null = null;

    if (input.field === "status") {
      if (!isGameStatus(String(input.value))) return { ok: false, message: "Invalid status." };
      undo = await updateGameStatus({
        user,
        gameId: input.gameId,
        newStatus: input.value,
        dnfReason: input.dnfReason?.trim() || null,
        replacementGameId: input.replacementGameId?.trim() || null,
      });
    } else if (input.field === "backlogSlot") {
      if (!isBacklogSlot(String(input.value))) return { ok: false, message: "Invalid backlog slot." };
      const { queueAffected } = await updateGameFields(user, input.gameId, { backlogSlot: input.value });
      revalidateFullApp = queueAffected;
    } else if (input.field === "completionType") {
      if (!isCompletionType(String(input.value))) return { ok: false, message: "Invalid completion type." };
      const { queueAffected } = await updateGameFields(user, input.gameId, { completionType: input.value });
      revalidateFullApp = queueAffected;
    } else if (input.field === "personalInterest") {
      if (!isPersonalInterest(String(input.value))) return { ok: false, message: "Invalid interest." };
      const { queueAffected } = await updateGameFields(user, input.gameId, { personalInterest: input.value });
      revalidateFullApp = queueAffected;
    } else if (input.field === "notes") {
      await updateGameFields(user, input.gameId, { notes: input.value.trim() ? input.value : null });
    } else if (input.field === "dnfReason") {
      await updateGameFields(user, input.gameId, { dnfReason: input.value.trim() || null });
    } else if (input.field === "installed") {
      if (input.value !== null && typeof input.value !== "boolean") return { ok: false, message: "Invalid installed value." };
      undo = await setInstalled(user, input.gameId, input.value, input.nextStatus);
    } else if (input.field === "currentRotation") {
      if (typeof input.value !== "boolean") return { ok: false, message: "Invalid rotation value." };
      undo = await setCurrentRotation(user, input.gameId, input.value, input.replacementGameId?.trim() || undefined);
    } else {
      return { ok: false, message: "Unsupported field." };
    }

    if (undo) await setActionFeedback("success", "Game updated.", undo);
    if (revalidateFullApp) {
      revalidateApp(input.gameId);
    } else {
      revalidateGame(input.gameId);
    }
    return { ok: true, value: await snapshotForSavedGame(user, input.gameId) };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function updateGameStatusAction(formData: FormData) {
  const user = await requireUser();
  const token = await updateGameStatus({
    user,
    gameId: String(formData.get("gameId")),
    newStatus: String(formData.get("status")) as GameStatus,
    dnfReason: String(formData.get("dnfReason") ?? "") || null,
    replacementGameId: String(formData.get("replacementGameId") ?? "") || null,
  });
  await setActionFeedback("success", "Game updated.", token);
  revalidateApp();
}

export async function toggleInstalledAction(formData: FormData) {
  const user = await requireUser();
  try {
    const token = await setInstalled(
      user, String(formData.get("gameId")), String(formData.get("installed")) === "true",
      (String(formData.get("nextStatus") ?? "") || undefined) as GameStatus | undefined,
    );
    await setActionFeedback("success", "Game updated.", token);
    revalidateApp(String(formData.get("gameId")));
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
  }
}

export async function toggleCurrentRotationAction(formData: FormData) {
  const user = await requireUser();
  const token = await setCurrentRotation(
    user,
    String(formData.get("gameId")),
    String(formData.get("currentRotation")) === "true",
    String(formData.get("replacementGameId") || "") || undefined,
  );
  await setActionFeedback("success", "Game updated.", token);
  revalidateApp();
}

export async function updateGameFieldsAction(formData: FormData) {
  const user = await requireUser();
  await updateGameFields(user, String(formData.get("gameId")), {
    backlogSlot: formData.get("backlogSlot") ? (String(formData.get("backlogSlot")) as BacklogSlot) : undefined,
    completionType: formData.get("completionType")
      ? (String(formData.get("completionType")) as CompletionType)
      : undefined,
    personalInterest: formData.get("personalInterest")
      ? (String(formData.get("personalInterest")) as PersonalInterest)
      : undefined,
    queueLocked: formData.get("queueLocked") ? String(formData.get("queueLocked")) === "true" : undefined,
    notes: formData.get("notes") ? String(formData.get("notes")) : undefined,
  });
  revalidateApp();
}

export async function queueCommandAction(formData: FormData) {
  const user = await requireUser();
  await runQueueCommandAction(user, formData);
}

function expectedGameState(formData: FormData) {
  const rank = formData.get("expectedRank");
  const active = formData.get("expectedActive");
  const coop = formData.get("expectedCoop");
  const skip = formData.get("expectedSkipUntil");
  const dependency = formData.get("expectedDependency");
  const bedtime = formData.get("expectedBedtimeRank");
  const skipCount = formData.get("expectedSkipCount");
  if (bedtime != null && (!Number.isSafeInteger(Number(bedtime)) || Number(bedtime) < 1)) throw new Error("Invalid Bedtime position.");
  if (skipCount != null && !Number.isSafeInteger(Number(skipCount))) throw new Error("Invalid skip count.");
  if (coop != null && coop !== "true" && coop !== "false") throw new Error("Invalid co-op state.");
  if (skip && !Number.isSafeInteger(Number(skip))) throw new Error("Invalid deferral date.");
  const status = formData.get("expectedStatus");
  if (rank && !Number.isSafeInteger(Number(rank))) throw new Error("Invalid queue position.");
  if (active != null && active !== "true" && active !== "false") throw new Error("Invalid rotation state.");
  if (status != null && (typeof status !== "string" || !isGameStatus(status))) throw new Error("Invalid status.");
  return {
    ...(rank != null && { expectedRank: rank === "" ? null : Number(rank) }),
    ...(active != null && { expectedActive: active === "true" }),
    ...(coop != null && { expectedCoop: coop === "true" }),
    ...(skip != null && { expectedSkipUntil: skip === "" ? null : Number(skip) }),
    ...(dependency != null && { expectedDependency: String(dependency) || null }),
    ...(bedtime != null && { expectedBedtimeRank: Number(bedtime) }),
    ...(skipCount != null && { expectedSkipCount: Number(skipCount) }),
    ...(status != null && { expectedStatus: status }),
  };
}

async function runQueueCommandAction(user: Awaited<ReturnType<typeof requireUser>>, formData: FormData) {
  const gameId = String(formData.get("gameId"));
  const command = String(formData.get("command"));
  if (!isQueueCommand(command)) throw new Error("Invalid queue command.");
  const targetRank = formData.get("expectedTargetRank");
  if (targetRank != null && (!Number.isSafeInteger(Number(targetRank)) || Number(targetRank) < 1)) {
    throw new Error("Invalid destination position.");
  }
  const token = await applyQueueCommand(user, {
    gameId,
    command,
    targetGameId: String(formData.get("targetGameId") ?? "") || undefined,
    ...(targetRank != null && { expectedTargetRank: Number(targetRank) }),
    ...(formData.get("availableOnly") === "true" && { availableOnly: true }),
    ...expectedGameState(formData),
  });
  revalidateApp(gameId);
  return token;
}

const rotationFeedback: Record<RotationCommand, string> = {
  weekend: "Deferred until next Saturday.",
  after_game: "Deferred until the chosen game is completed.",
  clear_skips: "Cleared the skip count. Queue position unchanged.",
  play_coop: "Added to co-op.",
  leave_coop: "Removed from co-op.",
  reviewed: "Removed from the inbox.",
  play: "Added to Now playing.",
  pause: "Paused and returned to the queue.",
  skip: "Skipped for now.",
  snooze: "Game deferred.",
  unskip: "Available again.",
  park: "Parked for later.",
  return: "Returned to the queue.",
  finish: "Marked complete.",
  done_for_now: "Marked done for now.",
};

export async function rotationCommandFeedbackAction(formData: FormData) {
  const user = await requireUser();
  try {
    const gameId = String(formData.get("gameId") ?? "").trim();
    const command = String(formData.get("command")) as RotationCommand;
    const replacementGameId = String(formData.get("replacementGameId") ?? "").trim() || undefined;
    if (!gameId) throw new Error("Choose a game.");
    if (!Object.hasOwn(rotationFeedback, command)) throw new Error("Invalid rotation command.");
    if (replacementGameId && command !== "play") throw new Error("Only Play can swap games.");
    const days = command === "snooze" ? Number(formData.get("days")) : undefined;
    if (days !== undefined && ![1, 7, 30].includes(days)) throw new Error("Choose 1, 7, or 30 days.");
    const targetGameId = String(formData.get("targetGameId") ?? "").trim();
    const expectedTargetRank = Number(formData.get("expectedTargetRank"));
    if (targetGameId && (command !== "pause" || !Number.isSafeInteger(expectedTargetRank) || expectedTargetRank < 1)) {
      throw new Error("Invalid pause destination.");
    }
    const token = await applyRotationCommand(user, {
      gameId, command, replacementGameId, days, ...expectedGameState(formData),
      fromPicker: formData.get("fromPicker") === "true",
      ...(command === "weekend" && { timeZone: String(formData.get("timeZone") ?? "").slice(0, 80) }),
      ...(command === "after_game" && { prerequisiteId: String(formData.get("prerequisiteId") ?? "") }),
      ...(targetGameId && { targetGameId, expectedTargetRank }),
    });
    revalidateApp(gameId);
    if (replacementGameId) revalidateGame(replacementGameId);
    const message = replacementGameId ? "Swapped games. Previous game returned to the queue."
      : days ? `Deferred for ${days} ${days === 1 ? "day" : "days"}.` : rotationFeedback[command];
    await setActionFeedback("success", message, token);
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
  }
}

export async function queueCommandFeedbackAction(formData: FormData) {
  const user = await requireUser();
  try {
    const token = await runQueueCommandAction(user, formData);
    await setActionFeedback("success", queueCommandFeedbackMessage(String(formData.get("command"))), token);
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
  }
}

const checkInFeedback: Record<CheckInDecision, string> = {
  continue: "Check-in saved.",
  pause: "Check-in saved. Paused at the end of your queue.",
  park: "Check-in saved. Moved to Later.",
  complete: "Check-in saved. Game completed.",
  dnf: "Check-in saved. Moved to Dropped.",
};

export async function saveCheckInAction(input: unknown) {
  const user = await requireUser();
  const parsed = checkInRequest.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Check the decision, ratings and note lengths." };
  try {
    const token = await saveCheckIn(user, parsed.data);
    revalidateApp(parsed.data.gameId);
    await setActionFeedback("success", checkInFeedback[parsed.data.decision], token);
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, message: errorMessage(error) };
  }
}

export async function bedtimeAction(input: unknown) {
  const user = await requireUser();
  try {
    const parsed = bedtimeRequest.safeParse(input);
    if (!parsed.success) throw new Error("Check your Bedtime selection and try again.");
    const token = await applyBedtimeEdit(user, parsed.data);
    const { command, tried, gameId, alsoAdd } = parsed.data;
    const message = alsoAdd ? `Added ${alsoAdd.length + 1} games to Bedtime.`
      : command === "add" ? "Added to Bedtime." : command === "remove" ? "Removed from Bedtime."
      : command === "tried" ? (tried ? "Marked as tried." : "Marked as untried.")
      : command === "impression" ? "Impression saved." : "Bedtime order updated.";
    revalidateApp(gameId);
    for (const id of alsoAdd ?? []) revalidateGame(id);
    await setActionFeedback("success", message, token);
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, message: errorMessage(error) };
  }
}

export async function checkMacSupportAction() {
  const user = await requireUser();
  return fillMissingMacSupport(user);
}

export async function boardBatchAction(input: unknown) {
  const user = await requireUser();
  try {
    const parsed = boardBatch.safeParse(input);
    if (!parsed.success) throw new Error("Select up to 100 games and try again.");
    const token = await applyBoardBatch(user, parsed.data);
    revalidateApp();
    const count = parsed.data.selected.length;
    await setActionFeedback("success", `Updated ${count} ${count === 1 ? "game" : "games"}.`, token);
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
  }
}

export async function undoBoardAction(token: string) {
  const user = await requireUser();
  try {
    if (typeof token !== "string") throw new Error("Invalid undo request.");
    await undoBoardChange(user, token);
    revalidateApp();
    revalidatePath("/games/[id]", "page");
    await setActionFeedback("success", "Change undone.");
  } catch (error) {
    revalidateApp();
    await setActionFeedback("error", errorMessage(error));
  }
}

export async function saveResumeNoteAction(input: { gameId: string; note: string; previous: string | null }) {
  const user = await requireUser();
  try {
    if (!input || typeof input.gameId !== "string" || typeof input.note !== "string" || input.note.length > 500 ||
      (input.previous !== null && typeof input.previous !== "string")) throw new Error("Use up to 500 characters.");
    await saveResumeNote(user, input.gameId, input.note, input.previous);
    revalidateApp(input.gameId);
    return { ok: true } as const;
  } catch (error) {
    return { ok: false, message: errorMessage(error) } as const;
  }
}

function sortRequest(data: FormData) {
  const preset = String(data.get("preset"));
  if (!isQueueSortPreset(preset)) throw new Error("Choose a sort order.");
  const scope = data.get("scope");
  const ids = data.getAll("selectedIds").map(String);
  if (scope === "all" && !ids.length) return { preset, selected: undefined };
  if (scope !== "selected" || ids.length < 2 || new Set(ids).size !== ids.length || preset !== "app_recommendation") {
    throw new Error("Review the selection again.");
  }
  return { preset, selected: ids };
}

export async function previewQueueSortAction(data: FormData) {
  const user = await requireUser();
  try {
    const { preset, selected } = sortRequest(data);
    return { preview: await previewQueueSort(user, preset, selected) };
  } catch (error) {
    return { error: errorMessage(error) };
  }
}

export async function sortQueueFeedbackAction(data: FormData) {
  const user = await requireUser();
  try {
    const { preset, selected } = sortRequest(data);
    const fingerprint = String(data.get("preview") ?? "");
    if (!fingerprint) throw new Error("Preview the changes first.");
    const undo = await sortUserQueue(user, preset, fingerprint, selected);
    revalidateApp();
    await setActionFeedback("success", selected ? "Selected games reordered." : "Queue sorted.", undo);
    return true;
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
    return false;
  }
}

async function rotationEdit(message: string, work: () => Promise<string | null>, gameId?: string) {
  try {
    const token = await work();
    revalidateApp(gameId);
    await setActionFeedback("success", token ? message : "No games changed.", token);
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
  }
}

export async function fillRotationFromQueueAction() {
  const user = await requireUser();
  await rotationEdit("Open slots filled.", () => fillRotationFromQueue(user));
}

export async function addRotationSuggestionToRotationAction(formData: FormData) {
  const user = await requireUser();
  const gameId = String(formData.get("gameId"));
  await rotationEdit("Added to rotation.", () => addQueuedGameToRotation(user, gameId), gameId);
}

export async function skipRotationSuggestionAction(formData: FormData) {
  const user = await requireUser();
  const gameId = String(formData.get("gameId"));
  await rotationEdit("Suggestion skipped.", () => skipRotationSuggestion(user, gameId), gameId);
}

export async function parkGameForLaterAction(formData: FormData) {
  const user = await requireUser();
  const gameId = String(formData.get("gameId"));
  await rotationEdit("Parked for later.", () => parkGameForLater(user, gameId), gameId);
}

export async function returnParkedGameToQueueAction(formData: FormData) {
  const user = await requireUser();
  await runReturnParkedGameToQueueAction(user, formData);
}

async function runReturnParkedGameToQueueAction(user: Awaited<ReturnType<typeof requireUser>>, formData: FormData) {
  const gameId = String(formData.get("gameId"));
  const token = await returnParkedGameToQueue(user, gameId);
  revalidateApp(gameId);
  await setActionFeedback("success", "Returned to queue.", token);
}

export async function returnParkedGameToQueueFeedbackAction(formData: FormData) {
  const user = await requireUser();
  try {
    await runReturnParkedGameToQueueAction(user, formData);
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
  }
}

export async function markGameWontCompleteFromSuggestionAction(formData: FormData) {
  const user = await requireUser();
  const gameId = String(formData.get("gameId"));
  await rotationEdit("Moved to Dropped.", () => markGameWontCompleteFromSuggestion(user, gameId), gameId);
}

export async function bulkUpdateGamesAction(formData: FormData) {
  const user = await requireUser();
  try {
    const gameIds = formData.getAll("selectedIds").map(String);
    const action = String(formData.get("bulkAction"));
    if (!gameIds.length || !gameIds.every(Boolean) || ![
      "set_status", "set_slot", "set_completion_type", "set_interest", "park", "wont_complete",
      "add_to_queue", "remove_rotation", "mark_ignored", "recalculate_priority",
    ].includes(action)) throw new Error("Select games and choose an edit.");
    const status = String(formData.get("statusValue"));
    const slot = String(formData.get("slotValue"));
    const type = String(formData.get("typeValue"));
    const interest = String(formData.get("interestValue"));
    const token = await bulkUpdateGames({
      user, gameIds, action,
      status: isGameStatus(status) ? status : undefined,
      backlogSlot: isBacklogSlot(slot) ? slot : undefined,
      completionType: isCompletionType(type) ? type : undefined,
      personalInterest: isPersonalInterest(interest) ? interest : undefined,
    });
    revalidateApp();
    await setActionFeedback("success", token ? "Selection updated." : "No games changed.", token);
    return true;
  } catch (error) {
    await setActionFeedback("error", errorMessage(error));
    return false;
  }
}
