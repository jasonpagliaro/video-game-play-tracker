import { SLOT_LABELS, STATUS_LABELS } from "./constants";
import { getFinishHours } from "./playtime-metrics";
import { isCheckInDue, needsCheckInBaseline } from "./check-ins";
import { formatMinutes } from "./format";
import { isPlayableStatus, isQueueEligible, reorderQueueByCommand, type QueueMove } from "./queue";
import { isRotationSkipActive } from "./rotation-fill";
import type { AppSettings, GameSummary } from "./types";
import { deckPickNote } from "@/lib/steam/deck-playability";

const DAY = 86_400_000;

function shortDate(date: Date, now: Date) {
  return date.toLocaleDateString("en-US", {
    month: "short", day: "numeric", timeZone: "UTC",
    year: date.getUTCFullYear() === now.getUTCFullYear() ? undefined : "numeric",
  });
}

// Only send fields used for browsing or actions to the client. Keep raw imports,
// detailed compatibility evidence and account identifiers on the server.
export function buildPlayLibrary(games: GameSummary[], settings: AppSettings, now = new Date()) {
  const available = games.filter((game) =>
    game.queueRank != null && isQueueEligible(game) && !isRotationSkipActive(game, now),
  ).sort((a, b) => a.queueRank! - b.queueRank!);
  const positions = new Map(available.map((game, index) => [game.id, index + 1]));
  const titles = new Map(games.map(game => [game.id, game.title]));
  const items = games.map((game) => {
    const { id, title, steamAppId, status, currentRotation, backlogSlot, completionType, installed,
      queueLocked, queueRank, rotationSkipUntil, reassessAfter, dateAdded, lastPlayed, playtimeMinutes } = game;
    const parked = status === "parked";
    const coopRotation = !!game.coopRotation;
    const resumeNote = game.resumeNote ?? null;
    const skipUntil = rotationSkipUntil?.getTime() ?? null;
    const deferred = isRotationSkipActive(game, now);
    const snoozed = deferred && isQueueEligible(game);
    const queuePosition = positions.get(id) ?? null;
    const recent = dateAdded && dateAdded.getTime() >= now.getTime() - 30 * DAY;
    const played = playtimeMinutes ? formatMinutes(playtimeMinutes) + " played" : "Unplayed";
    const elapsed = lastPlayed ? Math.floor((now.getTime() - lastPlayed.getTime()) / DAY) : null;
    const lastSession = elapsed == null ? null : elapsed <= 0 ? "Today" : elapsed === 1 ? "Yesterday"
      : elapsed < 31 ? elapsed + " days ago" : shortDate(lastPlayed!, now);
    const category = backlogSlot === "experimental" ? null : SLOT_LABELS[backlogSlot].split(" / ")[0];
    const later = snoozed && game.deferUntilGameId ? "After " + (titles.get(game.deferUntilGameId) ?? "another game") :
      snoozed && rotationSkipUntil ? "Back " + shortDate(rotationSkipUntil, now) :
      parked && reassessAfter ? reassessAfter <= now ? "Ready to revisit" : "Review " + shortDate(reassessAfter, now)
      : parked ? "Parked" : null;

    const playable = (isQueueEligible(game) || parked) && game.syncState !== "ignored";
    const finishHours = getFinishHours(game);
    const missingFromSteam = game.syncState === "missing_from_latest_sync";
    return {
      id, title, steamAppId, status, currentRotation, backlogSlot, completionType, installed,
      coopRotation, resumeNote, skipUntil,
      checkIn: game.checkIn ?? null,
      checkInDue: isCheckInDue(game, settings, now),
      firstCheckIn: needsCheckInBaseline(game, settings),
      missingFromSteam,
      deferUntilGameId: game.deferUntilGameId ?? null,
      skipCount: game.rotationSkipCount,
      bedtimeRank: game.bedtimeRank ?? null,
      bedtimeTried: game.bedtimeTried ?? false,
      bedtimeImpression: game.bedtimeImpression ?? null,
      macSupported: game.macSupported ?? null,
      playedOnMac: game.playedOnMac ?? false,
      supportsCoop: game.supportsCoop ?? false,
      vrOnly: !!game.vrOnly, coopAccess: game.coopAccess ?? null,
      saveAnytime: !!game.saveAnytime, idler: !!game.idler,
      deck: game.steamDeckCompatibilityCategory ?? "unknown",
      deckNote: deckPickNote(game, now),
      finishHours,
      personalInterest: game.personalInterest,
      playedRecently: elapsed != null && elapsed >= 0 && elapsed < 30,
      longBreak: elapsed != null && elapsed >= 180,
      suggestible: isPlayableStatus(game) && !deferred && !missingFromSteam,
      manualInstall: game.installOverride != null,
      detectedInstalled: game.detectedInstalled ?? null,
      inboxPending: !!game.inboxPending && playable && !snoozed,
      activityPending: !!game.activityPending && playable && !parked && !snoozed,
      queuePosition, queueRank, queueLocked, parked, snoozed, later, played, playtimeMinutes, lastSession, category,
      playable,
      canSkip: game.rotationSkipCount < settings.rotationSkipLimit,
      added: recent ? dateAdded.getTime() : null,
      addedLabel: recent ? "Added " + shortDate(dateAdded, now) : null,
      laterOrder: (parked ? reassessAfter : rotationSkipUntil)?.getTime() ?? Number.MAX_SAFE_INTEGER,
      lastPlayed: lastPlayed?.getTime() ?? 0,
      note: game.notes,
      state: currentRotation ? "Now playing" : coopRotation ? "Co-op" : later ?? (queuePosition != null ? "#" + queuePosition : STATUS_LABELS[status]),
    };
  });
  return {
    items,
    cap: settings.maxActiveRotationCount,
    skipDays: settings.rotationSkipCooldownDays,
    windowSize: Math.max(1, settings.queueSlidingWindowSize),
  };
}

export type PlayLibrary = ReturnType<typeof buildPlayLibrary>;
export type PlayGame = PlayLibrary["items"][number];

export function getPlayLists(items: PlayGame[]) {
  const active = items.filter((g) => g.currentRotation).sort((a, b) => b.lastPlayed - a.lastPlayed);
  const queue = items.filter((g) => g.queuePosition != null).sort((a, b) => a.queuePosition! - b.queuePosition!);
  const movable = queue.filter((g) => !g.queueLocked);
  const later = items.filter((g) => g.later).sort((a, b) => a.laterOrder - b.laterOrder);
  const recent = items.filter((g) => g.added != null).sort((a, b) => b.added! - a.added!);
  const coop = items.filter((g) => g.coopRotation).sort((a, b) => b.lastPlayed - a.lastPlayed);
  const inbox = items.filter((g) => g.inboxPending || g.activityPending)
    .sort((a, b) => Number(b.activityPending) - Number(a.activityPending) || (b.added ?? b.lastPlayed) - (a.added ?? a.lastPlayed));
  const review = items.filter(g => g.playable && g.queueRank != null && g.skipCount >= 2)
    .sort((a, b) => a.queueRank! - b.queueRank!);
  return { active, coop, queue, movable, later, recent, inbox, review };
}

// Use the same ordering rules as the server, but keep the last confirmed
// database ranks for stale-write checks until revalidation finishes.
export function previewMove(items: PlayGame[], move: QueueMove) {
  const available = items.filter((game) => game.queuePosition != null);
  const ordered = reorderQueueByCommand(available, move);
  const positions = new Map(ordered.map((game, i) => [game.id, i + 1]));
  return items.map((game) => {
    const queuePosition = positions.get(game.id);
    return queuePosition && queuePosition !== game.queuePosition ? { ...game, queuePosition } : game;
  });
}
