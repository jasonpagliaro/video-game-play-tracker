import type { GameStatus } from "./constants";
import { FORCED_NEXT_RANK, isQueueEligible } from "./queue";
import type { AppSettings, GameSummary } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export type RotationFillGame = Pick<
  GameSummary,
  | "id"
  | "title"
  | "status"
  | "installed"
  | "currentRotation"
  | "backlogSlot"
  | "completionType"
  | "priorityScore"
  | "queueRank"
  | "queueLocked"
  | "personalInterest"
  | "estimatedHours"
  | "syncState"
  | "rotationSkipCount"
  | "rotationSkipUntil"
  | "deferUntilGameId"
  | "parkedForLater"
  | "reassessAfter"
>;

export type RotationFillSettings = Pick<
  AppSettings,
  "maxActiveRotationCount" | "rotationSkipCooldownDays" | "rotationSkipLimit" | "parkedReassessmentDays"
>;

export type RotationGamePatch = {
  status?: GameStatus;
  installed?: boolean;
  currentRotation?: boolean;
  queueRank?: number | null;
  queueLocked?: boolean;
  rotationSkipCount?: number;
  rotationSkipUntil?: Date | null;
  deferUntilGameId?: string | null;
  rotationLastSkippedAt?: Date | null;
  parkedForLater?: boolean;
  reassessAfter?: Date | null;
};

export function getOpenRotationSlots(
  games: Pick<RotationFillGame, "currentRotation">[],
  settings: Pick<RotationFillSettings, "maxActiveRotationCount">,
) {
  const activeCount = games.filter((game) => game.currentRotation).length;
  return Math.max(0, settings.maxActiveRotationCount - activeCount);
}

export function getRotationFillCandidates<T extends RotationFillGame>(
  games: T[],
  settings: RotationFillSettings,
  options: { now?: Date; limit?: number } = {},
) {
  const now = options.now ?? new Date();
  const openSlots = getOpenRotationSlots(games, settings);
  const limit = Math.min(openSlots, options.limit ?? openSlots);
  const pool = games.filter((game) => isRotationFillCandidate(game, now)).sort(compareByQueueRank);
  const slotCounts = new Map<RotationFillGame["backlogSlot"], number>();
  const count = (game: T) => slotCounts.get(game.backlogSlot) ?? 0;
  for (const game of games) {
    if (game.currentRotation) slotCounts.set(game.backlogSlot, count(game) + 1);
  }

  const picks: T[] = [];
  while (picks.length < limit && pool.length) {
    // Respect locked positions. Within the unlocked prefix, queue order breaks ties.
    let best = 0;
    if (!pool[0].queueLocked && pool[0].queueRank !== FORCED_NEXT_RANK) {
      for (let i = 1; i < pool.length && !pool[i].queueLocked; i++) {
        if (count(pool[i]) < count(pool[best])) best = i;
      }
    }
    const [pick] = pool.splice(best, 1);
    picks.push(pick);
    slotCounts.set(pick.backlogSlot, count(pick) + 1);
  }
  return picks;
}

export function isRotationFillCandidate(game: RotationFillGame, now: Date = new Date()) {
  return (
    game.queueRank != null &&
    game.syncState !== "missing_from_latest_sync" &&
    !game.parkedForLater &&
    isQueueEligible(game) &&
    !isRotationSkipActive(game, now)
  );
}

export function isRotationSkipActive(
  game: Pick<RotationFillGame, "rotationSkipUntil" | "deferUntilGameId">,
  now: Date = new Date(),
) {
  const skipUntil = dateTime(game.rotationSkipUntil);
  return !!game.deferUntilGameId || (skipUntil != null && skipUntil > now.getTime());
}

export function requiresRotationDecision(
  game: Pick<RotationFillGame, "rotationSkipCount">,
  settings: Pick<RotationFillSettings, "rotationSkipLimit">,
) {
  return game.rotationSkipCount >= settings.rotationSkipLimit;
}

export function canTemporarilySkipRotationSuggestion(
  game: Pick<RotationFillGame, "rotationSkipCount" | "rotationSkipUntil">,
  settings: Pick<RotationFillSettings, "rotationSkipLimit">,
  now: Date = new Date(),
) {
  return !isRotationSkipActive(game, now) && !requiresRotationDecision(game, settings);
}

export function buildRotationSkipPatch(
  game: Pick<RotationFillGame, "rotationSkipCount" | "rotationSkipUntil">,
  settings: Pick<RotationFillSettings, "rotationSkipCooldownDays" | "rotationSkipLimit">,
  now: Date = new Date(),
): RotationGamePatch {
  if (!canTemporarilySkipRotationSuggestion(game, settings, now)) {
    throw new Error("This game needs a keep, park, or won't-complete decision.");
  }
  return {
    rotationSkipCount: game.rotationSkipCount + 1,
    rotationSkipUntil: addDays(now, settings.rotationSkipCooldownDays),
    rotationLastSkippedAt: now,
  };
}

export function buildAddToRotationPatch(): RotationGamePatch {
  return {
    currentRotation: true,
    queueRank: null,
    queueLocked: false,
    rotationSkipCount: 0,
    rotationSkipUntil: null,
    deferUntilGameId: null,
    rotationLastSkippedAt: null,
    parkedForLater: false,
    reassessAfter: null,
  };
}

export function buildParkForLaterPatch(
  settings: Pick<RotationFillSettings, "parkedReassessmentDays">,
  now: Date = new Date(),
): RotationGamePatch {
  return {
    status: "parked",
    currentRotation: false,
    queueRank: null,
    queueLocked: false,
    rotationSkipCount: 0,
    rotationSkipUntil: null,
    deferUntilGameId: null,
    rotationLastSkippedAt: null,
    parkedForLater: true,
    reassessAfter: addDays(now, settings.parkedReassessmentDays),
  };
}

export function buildReturnFromParkedPatch(previousStatus?: GameStatus | null, installed = false): RotationGamePatch {
  return {
    status: previousStatus === "in_progress" ? "in_progress"
      : previousStatus === "installed" && installed ? "installed" : "not_started",
    currentRotation: false,
    queueLocked: false,
    rotationSkipCount: 0,
    rotationSkipUntil: null,
    deferUntilGameId: null,
    rotationLastSkippedAt: null,
    parkedForLater: false,
    reassessAfter: null,
  };
}

// A chosen snooze is independent of the automated suggestion skip budget.
export function buildSnoozePatch(days: number, now: Date = new Date()): RotationGamePatch {
  if (![1, 7, 30].includes(days)) throw new Error("Choose 1, 7, or 30 days.");
  return { rotationSkipUntil: addDays(now, days) };
}

export function buildWontCompletePatch(): RotationGamePatch {
  return {
    status: "wont_complete",
    installed: false,
    currentRotation: false,
    queueRank: null,
    queueLocked: false,
    rotationSkipCount: 0,
    rotationSkipUntil: null,
    deferUntilGameId: null,
    rotationLastSkippedAt: null,
    parkedForLater: false,
    reassessAfter: null,
  };
}

export function isParkedReassessmentDue(
  game: Pick<RotationFillGame, "status" | "parkedForLater" | "reassessAfter">,
  now: Date = new Date(),
) {
  const reassessAfter = dateTime(game.reassessAfter);
  return game.status === "parked" && game.parkedForLater && reassessAfter != null && reassessAfter <= now.getTime();
}

function compareByQueueRank(a: Pick<RotationFillGame, "queueRank" | "title">, b: Pick<RotationFillGame, "queueRank" | "title">) {
  const rank = (a.queueRank ?? Number.MAX_SAFE_INTEGER) - (b.queueRank ?? Number.MAX_SAFE_INTEGER);
  if (rank !== 0) return rank;
  return a.title.localeCompare(b.title);
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * DAY_MS);
}

function dateTime(value: Date | string | null | undefined) {
  if (!value) return null;
  const date = typeof value === "string" ? new Date(value) : value;
  const time = date.getTime();
  return Number.isNaN(time) ? null : time;
}
