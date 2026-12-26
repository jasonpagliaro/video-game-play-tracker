import { STATUS_LABELS } from "@/lib/backlog/constants";
import type { GameSummary } from "@/lib/backlog/types";

function pinChanges(game: GameSummary) {
  const changes: string[] = [];
  if (game.parkedForLater || game.status === "parked") changes.push("return it from Parked");
  else if (["completed", "done_for_now", "dnf", "wont_complete"].includes(game.status)) {
    changes.push(`change ${STATUS_LABELS[game.status]} to Not Started`);
  }
  if (game.rotationSkipUntil || game.deferUntilGameId) changes.push("clear the deferral");
  if (game.rotationSkipCount) changes.push("reset its skip count");
  if (game.syncState === "ignored") changes.push("stop ignoring it");
  return changes;
}

export function hasForceNextQueueGate(game: GameSummary) {
  return pinChanges(game).length > 0;
}

export function confirmForceNext(game: GameSummary) {
  const changes = pinChanges(game);
  return !changes.length || window.confirm(`Put ${game.title} first and ${changes.join(", ")}?`);
}
