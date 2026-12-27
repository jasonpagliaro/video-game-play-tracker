import { getFinishHours } from "@/lib/backlog/playtime-metrics";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, notInArray, sql } from "drizzle-orm";

import {
  appSettings,
  checkIns,
  games,
  importBatches,
  steamAccounts,
  statusHistory,
  syncRuns,
  type games as gamesTable,
} from "@/db/schema";
import {
  DEFAULT_ACTIVE_ROTATION_COUNT,
  DEFAULT_CHECKIN_INTERVAL_DAYS,
  DEFAULT_PARKED_REASSESSMENT_DAYS,
  DEFAULT_QUEUE_WINDOW_SIZE,
  DEFAULT_ROTATION_SKIP_COOLDOWN_DAYS,
  DEFAULT_ROTATION_SKIP_LIMIT,
  DEFAULT_SLOT_WEIGHTS,
  OPEN_ENDED_COMPLETION_TYPES,
  type BacklogSlot,
  type CompletionType,
  type GameStatus,
  type PersonalInterest,
} from "@/lib/backlog/constants";
import {
  filterQueueEligibleCandidates,
  forceNextInQueue,
  insertGamesWithCategoryBalance,
  isQueueEligible,
  queuePausedGame,
  reorderQueueByCommand,
  sortQueueByPreset,
  type QueueCommand,
  type QueueSortPreset,
} from "@/lib/backlog/queue";
import { parseSteamCsv } from "@/lib/backlog/csv";
import { blockedPrerequisites, nextSaturday } from "@/lib/backlog/deferrals";
import { calculatePriorityScore, inferBacklogSlot, inferCompletionType } from "@/lib/backlog/inference";
import { normalizeTitle } from "@/lib/backlog/normalize";
import { pickerSetup, supportsCoop } from "@/lib/backlog/play-filters";
import {
  buildAddToRotationPatch,
  buildParkForLaterPatch,
  buildReturnFromParkedPatch,
  buildRotationSkipPatch,
  buildSnoozePatch,
  buildWontCompletePatch,
  getRotationFillCandidates,
  isRotationFillCandidate,
  isRotationSkipActive,
} from "@/lib/backlog/rotation-fill";
import { transitionGameStatus } from "@/lib/backlog/status";
import type { GameVisibilitySnapshot } from "@/lib/backlog/autosave";
import type {
  AppSettings,
  Game,
  GameStatusHistoryEntry,
  GameSummary,
  ParsedCsvGame,
  QueueCandidate,
} from "@/lib/backlog/types";
import { isDatabaseConfigured } from "@/lib/env";
import { fetchSteamStoreMetadataForAppIds } from "@/lib/steam/client";
import { hasFreshSteamActivity } from "@/lib/steam/activity";
import { planEnrichment } from "@/lib/steam/enrichment";
import type { SteamLibraryGame, SteamLibrarySyncData } from "@/lib/steam/library";
import type { SteamStoreMetadata } from "@/lib/steam/metadata";
import { getSteamSyncIntervalHours, isSteamRefreshDue, validateSteamSyncInterval } from "@/lib/steam/auto-refresh";
import { type AppUser, withSystemDb, withUserDb } from "./client";
import { recordBoardChange } from "./board-undo";
import { installationLookup } from "./installations";
import { achievementLookup } from "./achievements";
import type { BoardBatch } from "@/lib/backlog/board-batch";

type GameRow = typeof gamesTable.$inferSelect;
type Tx = Parameters<Parameters<ReturnType<typeof import("./client").getDb>["transaction"]>[0]>[0];

export type ImportDecision = "unqueued" | "queue" | "park" | "wont_complete" | "review";

type QueueMoveCommand = Exclude<QueueCommand, "add_to_queue" | "force_next_in_queue" | "remove_from_queue">;
const FORCE_NEXT_RESET_STATUSES = new Set<GameStatus>([
  "completed",
  "done_for_now",
  "dnf",
  "parked",
  "wont_complete",
]);

export type ImportApplyResult = {
  batchId: string | null;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  rowCount: number;
};

export type SteamImportApplyResult = ImportApplyResult & {
  steamid64: string;
  displayName: string | null;
  profileUrl: string | null;
  syncRunId: string | null;
  missingCount: number;
  queuedCount: number;
  metadataEnrichedCount: number;
  metadataFailedCount: number;
  deckPlayabilityEnrichedCount: number;
  deckPlayabilityFailedCount: number;
};

export type DueSteamAutoRefreshAccount = {
  user: AppUser;
  steamAccountId: string;
  steamid64: string;
  displayName: string | null;
  lastLibrarySyncAt: Date | null;
  intervalHours: number;
  autoQueueNewImports: boolean;
};

export type DueSteamAutoRefreshAccountsResult = {
  checkedCount: number;
  dueAccounts: DueSteamAutoRefreshAccount[];
};

export function defaultSettings(userId?: string): AppSettings {
  return {
    userId,
    maxActiveRotationCount: DEFAULT_ACTIVE_ROTATION_COUNT,
    maxInstalledCount: null,
    checkinIntervalDays: DEFAULT_CHECKIN_INTERVAL_DAYS,
    checkinIntervalHoursPlayed: 2,
    completedSetsInstalledFalse: true,
    dnfSetsInstalledFalse: true,
    parkedSetsInstalledFalse: true,
    inProgressSetsInstalledTrue: true,
    inProgressAddsToRotationWhenSpace: true,
    autoQueueNewImports: false,
    protectManualFieldsFromSync: true,
    steamAutoSyncEnabled: true,
    steamSyncIntervalDays: 1,
    steamSyncIntervalHours: 0,
    queueSlidingWindowSize: DEFAULT_QUEUE_WINDOW_SIZE,
    rotationSkipCooldownDays: DEFAULT_ROTATION_SKIP_COOLDOWN_DAYS,
    rotationSkipLimit: DEFAULT_ROTATION_SKIP_LIMIT,
    parkedReassessmentDays: DEFAULT_PARKED_REASSESSMENT_DAYS,
    slotWeights: DEFAULT_SLOT_WEIGHTS,
  };
}

export async function getSettings(user: AppUser): Promise<AppSettings> {
  if (!isDatabaseConfigured()) return defaultSettings(user.id);
  return withUserDb(user, async (tx) => {
    const existing = await tx.query.appSettings.findFirst({
      where: eq(appSettings.userId, user.id),
    });
    if (existing) return mapSettings(existing);
    const [created] = await tx
      .insert(appSettings)
      .values({ userId: user.id, slotWeights: DEFAULT_SLOT_WEIGHTS })
      .returning();
    return mapSettings(created);
  });
}

// Query only active games' latest decisions for the board. Journal text,
// ratings and milestones are loaded separately on the game detail page.
async function latestCheckIns(tx: Tx, userId: string, ids: string[]) {
  if (!ids.length) return new Map<string, NonNullable<Game["checkIn"]>>();
  const rows = await tx.selectDistinctOn([checkIns.gameId], {
    gameId: checkIns.gameId, id: checkIns.id, date: checkIns.checkinDate,
    minutes: checkIns.playtimeMinutes, decision: checkIns.decision,
  }).from(checkIns).where(and(eq(checkIns.userId, userId), inArray(checkIns.gameId, ids)))
    .orderBy(checkIns.gameId, desc(checkIns.checkinDate), desc(checkIns.id));
  return new Map(rows.map(({ gameId, date, ...entry }) => [gameId, { ...entry, date: date.getTime() }]));
}

export async function getGames(user: AppUser): Promise<GameSummary[]> {
  if (!isDatabaseConfigured()) return [];
  return withUserDb(user, async (tx) => {
    const rows = await tx.query.games.findMany({
      // Only fetch the raw Store and Deck payloads on detail reads.
      columns: { rawImportMetadata: false, deckPlayabilityRaw: false },
      extras: {
        steamDeckCheckedAt: sql<string | null>`${games.deckPlayabilityRaw} ->> 'steamDeckCheckedAt'`.as("steam_deck_checked_at"),
        protondbCheckedAt: sql<string | null>`${games.deckPlayabilityRaw} ->> 'protondbCheckedAt'`.as("protondb_checked_at"),
      },
      where: eq(games.userId, user.id),
      orderBy: [asc(games.queueRank), asc(games.title)],
    });
    const installation = await installationLookup(tx, user.id);
    const achievements = await achievementLookup(tx, user.id);
    const latest = await latestCheckIns(tx, user.id, rows.filter(r => r.currentRotation || r.coopRotation).map(r => r.id));
    return rows.map(row => ({ ...mapGameSummary(row), ...installation(row), dateStarted: row.dateStarted,
      steamDeckCheckedAt: row.steamDeckCheckedAt, protondbCheckedAt: row.protondbCheckedAt,
      achievementPercent: achievements(row).achievementPercent ?? row.achievementPercent,
      checkIn: latest.get(row.id) ?? null }));
  });
}

export async function getFullGames(user: AppUser): Promise<Game[]> {
  if (!isDatabaseConfigured()) return [];
  return withUserDb(user, async (tx) => {
    const rows = await tx.query.games.findMany({
      where: eq(games.userId, user.id),
      orderBy: [asc(games.queueRank), asc(games.title)],
    });
    const installation = await installationLookup(tx, user.id);
    const achievements = await achievementLookup(tx, user.id);
    return rows.map(row => ({ ...mapGame(row), ...installation(row), ...achievements(row) }));
  });
}

export async function getGame(user: AppUser, id: string): Promise<Game | null> {
  if (!isDatabaseConfigured()) return null;
  return withUserDb(user, async (tx) => {
    const row = await tx.query.games.findFirst({
      where: and(eq(games.userId, user.id), eq(games.id, id)),
    });
    if (!row) return null;
    const installation = await installationLookup(tx, user.id);
    const latest = await latestCheckIns(tx, user.id, [id]);
    const achievements = await achievementLookup(tx, user.id, row);
    return { ...mapGame(row), ...installation(row), ...achievements(row), checkIn: latest.get(id) ?? null };
  });
}

export async function getGameStatusHistory(user: AppUser, gameId: string): Promise<GameStatusHistoryEntry[]> {
  if (!isDatabaseConfigured()) return [];
  return withUserDb(user, async (tx) => {
    const rows = await tx
      .select()
      .from(statusHistory)
      .where(and(eq(statusHistory.userId, user.id), eq(statusHistory.gameId, gameId)))
      .orderBy(desc(statusHistory.changedAt));
    return rows.map(mapStatusHistoryEntry);
  });
}

export async function getGameVisibilitySnapshot(user: AppUser, id: string): Promise<GameVisibilitySnapshot | null> {
  if (!isDatabaseConfigured()) return null;
  return withUserDb(user, async (tx) => {
    const row = await tx.query.games.findFirst({
      where: and(eq(games.userId, user.id), eq(games.id, id)),
    });
    return row ? mapGameVisibilitySnapshot(row) : null;
  });
}

export async function updateGameStatus(input: {
  user: AppUser;
  gameId: string;
  newStatus: GameStatus;
  dnfReason?: string | null;
  replacementGameId?: string | null;
}) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withBoardChange(input.user, async (tx) => {
    const settingsRow = await tx.query.appSettings.findFirst({ where: eq(appSettings.userId, input.user.id) });
    const settings = settingsRow ? mapSettings(settingsRow) : defaultSettings(input.user.id);
    const game = await tx.query.games.findFirst({
      where: and(eq(games.userId, input.user.id), eq(games.id, input.gameId)),
    });
    if (!game) throw new Error("Game not found.");
    const activeCount = await getActiveCount(tx, input.user.id);
    const patch = transitionGameStatus({
      game: mapGame(game),
      newStatus: input.newStatus,
      settings,
      activeCount,
      dnfReason: input.dnfReason,
    });
    if ((patch.currentRotation || patch.needsReplacement) && game.syncState === "missing_from_latest_sync") {
      throw new Error("Missing from the latest Steam sync. Review this game before starting it.");
    }
    if (patch.needsReplacement && !input.replacementGameId) {
      throw new Error("Rotation is full. Choose a game to remove from rotation first.");
    }
    const replacement = patch.needsReplacement && input.replacementGameId
      ? await removeActiveReplacement(tx, input.user.id, input.replacementGameId)
      : undefined;
    if (replacement) {
      patch.currentRotation = true;
    }
    delete patch.needsReplacement;
    if (patch.currentRotation) {
      patch.queueRank = null;
      patch.queueLocked = false;
    }
    await tx
      .update(games)
      .set({ ...patch, inboxPending: false, activityPending: false, updatedAt: new Date() })
      .where(and(eq(games.userId, input.user.id), eq(games.id, input.gameId)));
    await tx.insert(statusHistory).values({
      userId: input.user.id,
      gameId: input.gameId,
      previousStatus: game.status,
      newStatus: input.newStatus,
      notes: input.dnfReason ?? null,
    });
    if (replacement) await queueOutgoingGame(tx, replacement, isRotationSkipActive(game) ? null : game.queueRank);
  });
}

export async function setInstalled(user: AppUser, gameId: string, installed: boolean | null, nextStatus?: GameStatus) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withBoardChange(user, async (tx) => {
    const game = await tx.query.games.findFirst({ where: and(eq(games.userId, user.id), eq(games.id, gameId)) });
    if (!game) throw new Error("Game not found.");
    if (installed === null) {
      await tx.update(games).set({ installOverride: null }).where(and(eq(games.userId, user.id), eq(games.id, gameId)));
      return;
    }
    // The legacy Installed status needs an explicit decision on uninstall.
    // Neither an old start date nor lifetime Steam activity can supply it.
    const needsStatus = !installed && game.status === "installed";
    if (needsStatus && (!nextStatus || !["not_started", "in_progress", "parked"].includes(nextStatus))) {
      throw new Error("Choose a status when marking an Installed game uninstalled.");
    }
    if (!needsStatus && nextStatus) throw new Error("The game changed. Check its current status.");
    const status = nextStatus ?? game.status;
    const patch = nextStatus === "parked" ? { ...buildParkForLaterPatch(await getSettingsForUser(tx, user.id)), coopRotation: false } : {};
    await tx
      .update(games)
      .set({ ...patch, installed, installOverride: installed, status, updatedAt: new Date() })
      .where(and(eq(games.userId, user.id), eq(games.id, gameId)));
    await insertStatusHistoryIfChanged(tx, user.id, game, status, "Marked uninstalled");
  });
}

export async function setCurrentRotation(user: AppUser, gameId: string, currentRotation: boolean, replacementGameId?: string) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withBoardChange(user, async (tx) => {
    const target = await tx.query.games.findFirst({ where: and(eq(games.userId, user.id), eq(games.id, gameId)) });
    if (!target) throw new Error("Game not found.");
    if (currentRotation) {
      if (target.currentRotation && !replacementGameId) return;
      await activateGame(tx, target, replacementGameId, false);
      return;
    }
    await tx
      .update(games)
      .set({ currentRotation: false, updatedAt: new Date() })
      .where(and(eq(games.userId, user.id), eq(games.id, gameId)));
  });
}

export async function updateGameFields(
  user: AppUser,
  gameId: string,
  fields: Partial<{
    backlogSlot: BacklogSlot;
    completionType: CompletionType;
    personalInterest: PersonalInterest;
    queueLocked: boolean;
    notes: string | null;
    dnfReason: string | null;
  }>,
) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withUserDb(user, async (tx) => {
    const queueSensitive =
      fields.backlogSlot || fields.completionType || fields.personalInterest || fields.queueLocked != null;
    if (queueSensitive || fields.dnfReason !== undefined) await lockRotation(tx, user.id);
    const [updated] = await tx
      .update(games)
      .set({
        ...fields,
        manualBacklogSlot: fields.backlogSlot ? true : undefined,
        manualCompletionType: fields.completionType ? true : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(games.userId, user.id), eq(games.id, gameId)))
      .returning({ queueRank: games.queueRank });
    if (!updated) throw new Error("Game not found.");
    return { queueAffected: Boolean(queueSensitive && updated.queueRank != null) };
  });
}

export async function bulkUpdateGames(input: {
  user: AppUser;
  gameIds: string[];
  action: string;
  status?: GameStatus;
  backlogSlot?: BacklogSlot;
  completionType?: CompletionType;
  personalInterest?: PersonalInterest;
}) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  const gameIds = [...new Set(input.gameIds.filter(Boolean))];
  if (gameIds.length === 0) return;
  if (input.action === "reclassify") {
    await reclassifyGames(input.user, gameIds);
    return;
  }

  return withBoardChange(input.user, async (tx) => {
    const selected = await tx.query.games.findMany({
      where: and(eq(games.userId, input.user.id), inArray(games.id, gameIds)),
      orderBy: [asc(games.title)],
    });

    if (selected.length !== gameIds.length) throw new Error("Selection changed. Select the games again.");
    if (selected.some(g => g.queueLocked) &&
        ["set_status", "park", "wont_complete", "mark_ignored"].includes(input.action)) {
      throw new Error("Remove locked games from this selection first.");
    }
    if (input.action === "set_status" && input.status) {
      if (input.status === "in_progress" && selected.some(game => game.syncState === "missing_from_latest_sync")) {
        throw new Error("Remove games missing from the latest Steam sync before starting this group.");
      }
      const settingsRow = await tx.query.appSettings.findFirst({ where: eq(appSettings.userId, input.user.id) });
      const settings = settingsRow ? mapSettings(settingsRow) : defaultSettings(input.user.id);
      for (const game of selected) {
        if (game.status === input.status) continue;
        const patch = transitionGameStatus({
          game: mapGame(game),
          newStatus: input.status,
          settings,
          activeCount: await getActiveCount(tx, input.user.id),
          dnfReason: input.status === "dnf" ? game.dnfReason ?? "Bulk DNF decision" : undefined,
        });
        if (patch.needsReplacement) {
          throw new Error("Not enough solo slots. Start one game at a time to choose a replacement.");
        }
        await tx
          .update(games)
          .set({ ...patch, inboxPending: false, activityPending: false, updatedAt: new Date() })
          .where(and(eq(games.userId, input.user.id), eq(games.id, game.id)));
        await tx.insert(statusHistory).values({
          userId: input.user.id,
          gameId: game.id,
          previousStatus: game.status,
          newStatus: input.status,
          notes: "Bulk status update",
        });
      }
      return;
    }

    if (input.action === "set_slot" && input.backlogSlot) {
      await tx
        .update(games)
        .set({ backlogSlot: input.backlogSlot, manualBacklogSlot: true, updatedAt: new Date() })
        .where(and(eq(games.userId, input.user.id), inArray(games.id, gameIds)));
      return;
    }

    if (input.action === "set_completion_type" && input.completionType) {
      await tx
        .update(games)
        .set({ completionType: input.completionType, manualCompletionType: true, updatedAt: new Date() })
        .where(and(eq(games.userId, input.user.id), inArray(games.id, gameIds)));
      return;
    }

    if (input.action === "set_interest" && input.personalInterest) {
      await tx
        .update(games)
        .set({ personalInterest: input.personalInterest, updatedAt: new Date() })
        .where(and(eq(games.userId, input.user.id), inArray(games.id, gameIds)));
      return;
    }

    if (input.action === "park" || input.action === "wont_complete") {
      const settings = await getSettingsForUser(tx, input.user.id);
      const patch = input.action === "park" ? buildParkForLaterPatch(settings) : buildWontCompletePatch();
      await tx.update(games).set({
        ...patch, coopRotation: false, inboxPending: false, activityPending: false,
        installed: input.action === "park" && settings.parkedSetsInstalledFalse ? false : patch.installed,
        updatedAt: new Date(),
      }).where(and(eq(games.userId, input.user.id), inArray(games.id, gameIds)));
      for (const game of selected) await insertStatusHistoryIfChanged(tx, input.user.id, game, patch.status!, "Bulk decision");
      return;
    }

    if (input.action === "remove_rotation") {
      await tx
        .update(games)
        .set({ currentRotation: false, updatedAt: new Date() })
        .where(and(eq(games.userId, input.user.id), inArray(games.id, gameIds)));
      return;
    }

    if (input.action === "mark_ignored") {
      await tx
        .update(games)
        .set({ syncState: "ignored", currentRotation: false, coopRotation: false, queueRank: null, queueLocked: false, deferUntilGameId: null, updatedAt: new Date() })
        .where(and(eq(games.userId, input.user.id), inArray(games.id, gameIds)));
      return;
    }

    if (input.action === "recalculate_priority") {
      for (const game of selected) {
        await tx
          .update(games)
          .set({
            priorityScore: calculatePriorityScore({
              personalInterest: game.personalInterest,
              playtimeMinutes: game.playtimeMinutes,
              steamReviewScore: game.steamReviewScore,
              estimatedHours: game.estimatedHours,
              completionType: game.completionType,
              backlogSlot: game.backlogSlot,
            }),
            updatedAt: new Date(),
          })
          .where(and(eq(games.userId, input.user.id), eq(games.id, game.id)));
      }
      return;
    }

    if (input.action === "add_to_queue") {
      await insertImportedGamesIntoQueue(tx, input.user.id, gameIds);
      await tx.update(games).set({ inboxPending: false, activityPending: false }).where(and(
        eq(games.userId, input.user.id), inArray(games.id, gameIds), sql`${games.queueRank} is not null`,
      ));
      return;
    }

    throw new Error("Choose a supported bulk edit.");
  });
}

async function reclassifyGames(user: AppUser, gameIds: string[]) {
  const selected = await withUserDb(user, async (tx) =>
    tx.query.games.findMany({
      where: and(eq(games.userId, user.id), inArray(games.id, gameIds)),
      orderBy: [asc(games.title)],
    }),
  );
  const metadata = await fetchSteamStoreMetadataForAppIds(
    selected.map((game) => game.steamAppId).filter((appId): appId is number => appId != null),
  );

  await withUserDb(user, async (tx) => {
    await lockRotation(tx, user.id);
    const latest = await tx.select().from(games)
      .where(and(eq(games.userId, user.id), inArray(games.id, gameIds))).for("update");
    for (const game of latest) {
      const patch = buildReclassificationPatch(game, metadata.metadataByAppId.get(game.steamAppId ?? 0));
      await tx
        .update(games)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(games.userId, user.id), eq(games.id, game.id)));
    }
  });
}

export async function updateSettings(user: AppUser, next: Partial<AppSettings>) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withUserDb(user, async (tx) => {
    await lockRotation(tx, user.id);
    const currentActiveCount = await getActiveCount(tx, user.id);
    const settingsRow = await tx.query.appSettings.findFirst({ where: eq(appSettings.userId, user.id) });
    const currentSettings = settingsRow ? mapSettings(settingsRow) : defaultSettings(user.id);
    const mergedSettings = { ...currentSettings, ...next };
    const steamIntervalError = validateSteamSyncInterval(
      mergedSettings.steamSyncIntervalDays,
      mergedSettings.steamSyncIntervalHours,
    );
    if (steamIntervalError) throw new Error(steamIntervalError);
    if (
      typeof next.maxActiveRotationCount === "number" &&
      next.maxActiveRotationCount < currentActiveCount
    ) {
      throw new Error(`Cannot lower active limit below the current ${currentActiveCount} active games.`);
    }
    await tx
      .insert(appSettings)
      .values({ userId: user.id, ...settingsToDb(next) })
      .onConflictDoUpdate({
        target: appSettings.userId,
        set: { ...settingsToDb(next), updatedAt: new Date() },
      });
  });
}

function csvDeckUpdate(existing: GameRow, imported: ParsedCsvGame) {
  const category = imported.steamDeckCompatibilityCategory;
  if (!category || category === "unknown" || category === existing.steamDeckCompatibilityCategory) return {};
  // The CSV can replace the category, but never supplies Steam criteria,
  // evidence of a live Steam check, or a new ProtonDB summary.
  const raw = { ...existing.deckPlayabilityRaw, ...imported.deckPlayabilityRaw };
  delete raw.steam;
  delete raw.steamDeckCheckedAt;
  return {
    steamDeckCompatibilityCategory: category,
    steamDeckCompatibilityItems: null,
    deckPlayabilityUpdatedAt: imported.deckPlayabilityUpdatedAt,
    deckPlayabilityRaw: raw,
  };
}

export async function applyCsvImport(input: {
  user: AppUser;
  filename: string;
  csvText: string;
  decision: ImportDecision;
}): Promise<ImportApplyResult> {
  const preview = parseSteamCsv(input.csvText, input.filename, Number.MAX_SAFE_INTEGER);
  if (!isDatabaseConfigured()) {
    return {
      batchId: null,
      addedCount: preview.validCount,
      updatedCount: 0,
      skippedCount: preview.skippedCount,
      rowCount: preview.rowCount,
    };
  }

  return withUserDb(input.user, async (tx) => {
    await lockRotation(tx, input.user.id);
    let addedCount = 0;
    let updatedCount = 0;
    const importedIds: string[] = [];
    for (const row of preview.rows) {
      if (!row.valid || !row.normalized) continue;
      const existing = await findExistingGame(tx, input.user.id, row.normalized);
      const status = statusForImportDecision(input.decision, row.normalized);
      if (existing) {
        await tx
          .update(games)
          .set({
            title: row.normalized.title,
            playtimeMinutes: row.normalized.playtimeMinutes,
            lastPlayed: row.normalized.lastPlayed,
            steamReviewScore: row.normalized.steamReviewScore,
            steamReviewSummary: row.normalized.steamReviewSummary,
            releaseYear: row.normalized.releaseYear,
            genres: row.normalized.genres,
            tags: row.normalized.tags,
            ...csvDeckUpdate(existing, row.normalized),
            achievementsUnlocked: row.normalized.achievementsUnlocked,
            achievementsTotal: row.normalized.achievementsTotal,
            achievementPercent: row.normalized.achievementPercent,
            ...resolveSyncedClassification(existing, row.normalized),
            priorityScore: row.normalized.priorityScore,
            syncState: existing.syncState === "ignored" ? "ignored" : "imported",
            rawImportMetadata: row.normalized.rawImportMetadata,
            updatedAt: new Date(),
          })
          .where(and(eq(games.userId, input.user.id), eq(games.id, existing.id)));
        updatedCount += 1;
      } else {
        const [created] = await tx
          .insert(games)
          .values({
            userId: input.user.id,
            title: row.normalized.title,
            normalizedTitle: normalizeTitle(row.normalized.title),
            steamAppId: row.normalized.steamAppId,
            source: "Steam",
            playtimeMinutes: row.normalized.playtimeMinutes,
            lastPlayed: row.normalized.lastPlayed,
            steamReviewScore: row.normalized.steamReviewScore,
            steamReviewSummary: row.normalized.steamReviewSummary,
            releaseYear: row.normalized.releaseYear,
            genres: row.normalized.genres,
            tags: row.normalized.tags,
            steamDeckCompatibilityCategory: row.normalized.steamDeckCompatibilityCategory,
            steamDeckCompatibilityItems: row.normalized.steamDeckCompatibilityItems,
            protondbTier: row.normalized.protondbTier,
            protondbConfidence: row.normalized.protondbConfidence,
            protondbScore: row.normalized.protondbScore,
            protondbReportCount: row.normalized.protondbReportCount,
            deckPlayabilityUpdatedAt: row.normalized.deckPlayabilityUpdatedAt,
            deckPlayabilityRaw: row.normalized.deckPlayabilityRaw,
            achievementsUnlocked: row.normalized.achievementsUnlocked,
            achievementsTotal: row.normalized.achievementsTotal,
            achievementPercent: row.normalized.achievementPercent,
            completionType: row.normalized.completionType,
            backlogSlot: row.normalized.backlogSlot,
            priorityScore: row.normalized.priorityScore,
            status,
            inboxPending: input.decision === "review",
            syncState: "imported",
            rawImportMetadata: row.normalized.rawImportMetadata,
          })
          .returning();
        addedCount += 1;
        importedIds.push(created.id);
      }
    }

    if (input.decision === "queue" && importedIds.length > 0) {
      await insertImportedGamesIntoQueue(tx, input.user.id, importedIds);
    }

    const [batch] = await tx
      .insert(importBatches)
      .values({
        userId: input.user.id,
        filename: input.filename,
        rowCount: preview.rowCount,
        addedCount,
        updatedCount,
        skippedCount: preview.skippedCount,
        notes: `Decision: ${input.decision}`,
      })
      .returning();

    return {
      batchId: batch.id,
      addedCount,
      updatedCount,
      skippedCount: preview.skippedCount,
      rowCount: preview.rowCount,
    };
  });
}

export class SteamRefreshSuperseded extends Error {}

export async function getSteamEnrichmentPlan(user: AppUser) {
  if (!isDatabaseConfigured()) return planEnrichment([]);
  return withUserDb(user, async (tx) => planEnrichment(await tx.select({
    steamAppId: games.steamAppId,
    storeAttemptedAt: games.storeAttemptedAt,
    storeEnrichedAt: games.storeEnrichedAt,
    protondbAttemptedAt: sql<string | null>`${games.deckPlayabilityRaw} ->> 'protondbAttemptedAt'`,
    currentRotation: games.currentRotation,
    coopRotation: games.coopRotation,
    queueRank: games.queueRank,
    incomplete: sql<boolean>`${games.macSupported} is null or coalesce(${games.tags}, '[]'::jsonb) = '[]'::jsonb
      or coalesce(${games.genres}, '[]'::jsonb) = '[]'::jsonb
      or ${games.releaseYear} is null or ${games.steamReviewScore} is null
      or coalesce(${games.steamDeckCompatibilityCategory}, 'unknown') = 'unknown'`,
  }).from(games).where(eq(games.userId, user.id))));
}

export async function getKnownSteamAppIds(user: AppUser) {
  return (await getSteamEnrichmentPlan(user)).knownAppIds;
}

export async function applySteamLibraryImport(input: {
  user: AppUser;
  library: SteamLibrarySyncData;
  decision: ImportDecision;
  refresh?: { account: DueSteamAutoRefreshAccount; manual: boolean };
}): Promise<SteamImportApplyResult> {
  if (!input.library.games.length || input.library.privateOrEmpty) {
    throw new Error("Steam returned no usable games. Check game details privacy and retry.");
  }
  if (!isDatabaseConfigured()) {
    return {
      batchId: null,
      syncRunId: null,
      steamid64: input.library.account.steamid64,
      displayName: input.library.account.displayName,
      profileUrl: input.library.account.profileUrl,
      addedCount: input.library.validCount,
      updatedCount: 0,
      missingCount: 0,
      queuedCount: input.decision === "queue" ? input.library.validCount : 0,
      skippedCount: input.library.skippedCount,
      rowCount: input.library.rowCount,
      metadataEnrichedCount: input.library.metadataEnrichedCount,
      metadataFailedCount: input.library.metadataFailedCount,
      deckPlayabilityEnrichedCount: input.library.deckPlayabilityEnrichedCount,
      deckPlayabilityFailedCount: input.library.deckPlayabilityFailedCount,
    };
  }

  return withUserDb(input.user, async (tx) => {
    await lockRotation(tx, input.user.id);
    const now = new Date();
    let decision = input.decision;
    if (input.refresh) {
      // Requests can overlap between cron, open tabs and manual imports. Recheck
      // after the network calls, inside the same lock as the library writes.
      const { account, manual } = input.refresh;
      const current = await tx.query.steamAccounts.findFirst({
        where: and(eq(steamAccounts.id, account.steamAccountId), eq(steamAccounts.userId, input.user.id)),
      });
      const settings = await getSettingsForUser(tx, input.user.id);
      if (!current?.syncEnabled || current.steamid64 !== input.library.account.steamid64 ||
        current.lastLibrarySyncAt?.getTime() !== account.lastLibrarySyncAt?.getTime() ||
        (!manual && (!settings.steamAutoSyncEnabled || getSteamSyncIntervalHours(settings) !== account.intervalHours))) {
        throw new SteamRefreshSuperseded();
      }
      decision = settings.autoQueueNewImports ? "queue" : "review";
    }
    const steamAccount = await upsertSteamAccount(tx, input.user.id, input.library.account, now);
    const existing = await tx.select({
      steamAppId: games.steamAppId,
      steamid64Owner: games.steamid64Owner,
      syncState: games.syncState,
      lastSeenInSyncAt: games.lastSeenInSyncAt,
      lastPlayed: games.lastPlayed,
      playtimeMinutes: games.playtimeMinutes,
      status: games.status,
      currentRotation: games.currentRotation,
      coopRotation: games.coopRotation,
      parkedForLater: games.parkedForLater,
      rotationSkipUntil: games.rotationSkipUntil,
      deferUntilGameId: games.deferUntilGameId,
      tags: games.tags,
      genres: games.genres,
      steamReviewScore: games.steamReviewScore,
      estimatedHours: games.estimatedHours,
      personalInterest: games.personalInterest,
      completionType: games.completionType,
      backlogSlot: games.backlogSlot,
      manualCompletionType: games.manualCompletionType,
      manualBacklogSlot: games.manualBacklogSlot,
    }).from(games).where(and(eq(games.userId, input.user.id), sql`${games.steamAppId} is not null`));
    const previous = new Map(existing.map((game) => [game.steamAppId, game]));
    const attempted = new Set(input.library.metadataAttemptedAppIds);
    const protondbAttempted = new Set(input.library.protondbAttemptedAppIds);
    const uniqueGames = new Map(input.library.games.map((game) => [game.steamAppId, game]));
    const rows = Array.from(uniqueGames.values(), (game) => {
      const saved = previous.get(game.steamAppId);
      // A partial/older Steam response cannot lower the baseline and cause the
      // next identical session to show up again after the player dismissed it.
      const sameOwner = saved?.steamid64Owner === game.steamid64Owner;
      const playtimeMinutes = sameOwner ? Math.max(saved.playtimeMinutes, game.playtimeMinutes) : game.playtimeMinutes;
      const lastPlayed = sameOwner && saved.lastPlayed && (!game.lastPlayed || game.lastPlayed < saved.lastPlayed)
        ? saved.lastPlayed : game.lastPlayed;
      const store = game.rawImportMetadata.store as Record<string, unknown> | undefined;
      const tags = game.tags?.length ? game.tags : saved?.tags ?? null;
      const genres = saved?.genres?.length && store?.genreSource === "steam_tags"
        ? saved.genres : game.genres?.length ? game.genres : saved?.genres ?? null;
      const steamReviewScore = game.steamReviewScore ?? saved?.steamReviewScore ?? null;
      const completionType = saved?.manualCompletionType ? saved.completionType : inferCompletionType({ ...game, tags, genres });
      const backlogSlot = saved?.manualBacklogSlot ? saved.backlogSlot : inferBacklogSlot({ ...game, tags, genres, completionType });
      return {
        ...game,
        userId: input.user.id,
        normalizedTitle: normalizeTitle(game.title),
        storeAttemptedAt: attempted.has(game.steamAppId) || store ? now : null,
        deckPlayabilityRaw: protondbAttempted.has(game.steamAppId)
          ? { ...game.deckPlayabilityRaw, protondbAttemptedAt: now.toISOString() } : game.deckPlayabilityRaw,
        storeEnrichedAt: store ? now : null,
        macCheckedAt: game.macSupported != null ? now : null,
        playtimeMinutes,
        lastPlayed,
        inboxPending: decision === "review" || !!input.refresh,
        activityPending: hasFreshSteamActivity(saved, game, now),
        tags,
        genres,
        steamReviewScore,
        completionType,
        backlogSlot,
        priorityScore: calculatePriorityScore({
          playtimeMinutes,
          personalInterest: saved?.personalInterest,
          estimatedHours: saved?.estimatedHours,
          steamReviewScore,
          completionType,
          backlogSlot,
        }),
        status: statusForImportDecision(decision, game),
        syncState: "synced" as const,
        firstSeenAt: now,
        lastSeenInSyncAt: now,
        lastSyncedAt: now,
      };
    });

    const addedIds: string[] = [];
    // Bound parameters and round trips. Only Steam-owned columns may change on
    // conflict. A missing best-effort response must not erase earlier evidence.
    const batchSize = 200;
    for (let index = 0; index < rows.length; index += batchSize) {
      const saved = await tx.insert(games).values(rows.slice(index, index + batchSize))
        .onConflictDoUpdate({
          target: [games.userId, games.steamAppId],
          targetWhere: sql`steam_app_id is not null`,
          set: {
            title: sql`excluded.title`,
            activityPending: sql`games.activity_pending or excluded.activity_pending`,
            normalizedTitle: sql`excluded.normalized_title`,
            steamid64Owner: sql`excluded.steamid64_owner`,
            playtimeMinutes: sql`excluded.playtime_minutes`,
            playtimeWindowsMinutes: sql`coalesce(excluded.playtime_windows_minutes, games.playtime_windows_minutes)`,
            playtimeMacMinutes: sql`coalesce(excluded.playtime_mac_minutes, games.playtime_mac_minutes)`,
            playtimeLinuxMinutes: sql`coalesce(excluded.playtime_linux_minutes, games.playtime_linux_minutes)`,
            lastPlayed: sql`coalesce(excluded.last_played, games.last_played)`,
            steamReviewScore: sql`excluded.steam_review_score`,
            steamReviewSummary: sql`coalesce(excluded.steam_review_summary, games.steam_review_summary)`,
            storeAttemptedAt: sql`coalesce(excluded.store_attempted_at, games.store_attempted_at)`,
            macSupported: sql`coalesce(excluded.mac_supported, games.mac_supported)`,
            macCheckedAt: sql`coalesce(excluded.mac_checked_at, games.mac_checked_at)`,
            storeEnrichedAt: sql`coalesce(excluded.store_enriched_at, games.store_enriched_at)`,
            releaseYear: sql`coalesce(excluded.release_year, games.release_year)`,
            genres: sql`excluded.genres`,
            tags: sql`excluded.tags`,
            steamDeckCompatibilityCategory: sql`coalesce(nullif(excluded.steam_deck_compatibility_category, 'unknown'), games.steam_deck_compatibility_category)`,
            steamDeckCompatibilityItems: sql`case when nullif(excluded.steam_deck_compatibility_category, 'unknown') is not null
              and games.steam_deck_compatibility_category is distinct from excluded.steam_deck_compatibility_category
              then excluded.steam_deck_compatibility_items
              else coalesce(nullif(excluded.steam_deck_compatibility_items, '[]'::jsonb), games.steam_deck_compatibility_items) end`,
            protondbTier: sql`coalesce(excluded.protondb_tier, games.protondb_tier)`,
            // Keep each aggregate together. A new tier cannot inherit confidence
            // or report counts from a previous result.
            protondbConfidence: sql`case when excluded.protondb_tier is null then games.protondb_confidence else excluded.protondb_confidence end`,
            protondbScore: sql`case when excluded.protondb_tier is null then games.protondb_score else excluded.protondb_score end`,
            protondbReportCount: sql`case when excluded.protondb_tier is null then games.protondb_report_count else excluded.protondb_report_count end`,
            deckPlayabilityUpdatedAt: sql`coalesce(excluded.deck_playability_updated_at, games.deck_playability_updated_at)`,
            deckPlayabilityRaw: sql`case when excluded.deck_playability_raw is null then games.deck_playability_raw
              else coalesce(games.deck_playability_raw, '{}'::jsonb) || excluded.deck_playability_raw end`,
            completionType: sql`case when games.manual_completion_type then games.completion_type else excluded.completion_type end`,
            backlogSlot: sql`case when games.manual_backlog_slot then games.backlog_slot else excluded.backlog_slot end`,
            // Priority may have been set by hand. Sync scores new games only.
            syncState: sql`case when games.sync_state = 'ignored' then games.sync_state else excluded.sync_state end`,
            lastSeenInSyncAt: now,
            lastSyncedAt: now,
            rawImportMetadata: sql`coalesce(games.raw_import_metadata, '{}'::jsonb) || excluded.raw_import_metadata ||
              case when excluded.raw_import_metadata ? 'store' then jsonb_build_object('store',
                coalesce(games.raw_import_metadata->'store', '{}'::jsonb) ||
                jsonb_strip_nulls(excluded.raw_import_metadata->'store'))
              else '{}'::jsonb end`,
          },
        }).returning({ id: games.id, steamAppId: games.steamAppId });
      for (const row of saved) {
        if (!previous.has(row.steamAppId)) addedIds.push(row.id);
      }
    }
    const addedCount = addedIds.length;
    const updatedCount = rows.length - addedCount;
    const missingCount = input.library.skippedCount === 0
      ? await markMissingFromLatestSteamSync(tx, input.user.id, input.library.account.steamid64, input.library.games, now)
      : 0;
    const queuedCount = decision === "queue" && addedCount > 0
      ? await insertImportedGamesIntoQueue(tx, input.user.id, addedIds)
      : 0;

    await tx
      .update(steamAccounts)
      .set({ lastLibrarySyncAt: now, updatedAt: now })
      .where(and(eq(steamAccounts.userId, input.user.id), eq(steamAccounts.id, steamAccount.id)));

    const [syncRun] = await tx
      .insert(syncRuns)
      .values({
        userId: input.user.id,
        steamAccountId: steamAccount.id,
        syncType: "library",
        completedAt: now,
        status: "success",
        addedCount,
        updatedCount,
        missingCount,
        notes: `Decision: ${decision}; source: Steam Web API library sync; metadata enriched: ${input.library.metadataEnrichedCount}; metadata failed: ${input.library.metadataFailedCount}; deck enriched: ${input.library.deckPlayabilityEnrichedCount}; deck failed: ${input.library.deckPlayabilityFailedCount}`,
      })
      .returning();

    return {
      batchId: null,
      syncRunId: syncRun.id,
      steamid64: input.library.account.steamid64,
      displayName: input.library.account.displayName,
      profileUrl: input.library.account.profileUrl,
      addedCount,
      updatedCount,
      missingCount,
      queuedCount,
      skippedCount: input.library.skippedCount,
      rowCount: input.library.rowCount,
      metadataEnrichedCount: input.library.metadataEnrichedCount,
      metadataFailedCount: input.library.metadataFailedCount,
      deckPlayabilityEnrichedCount: input.library.deckPlayabilityEnrichedCount,
      deckPlayabilityFailedCount: input.library.deckPlayabilityFailedCount,
    };
  });
}

export async function getSteamSyncStatus(user: AppUser, settings: AppSettings) {
  if (!isDatabaseConfigured()) return null;
  return withUserDb(user, async (tx) => {
    const accounts = await tx.selectDistinctOn([steamAccounts.id], {
      syncEnabled: steamAccounts.syncEnabled,
      lastLibrarySyncAt: steamAccounts.lastLibrarySyncAt,
      status: syncRuns.status,
      completedAt: syncRuns.completedAt,
      addedCount: syncRuns.addedCount,
    }).from(steamAccounts)
      .leftJoin(syncRuns, and(
        eq(syncRuns.steamAccountId, steamAccounts.id),
        eq(syncRuns.userId, user.id),
        eq(syncRuns.syncType, "library"),
      ))
      .where(and(eq(steamAccounts.userId, user.id), sql`${steamAccounts.steamid64} is not null`))
      .orderBy(asc(steamAccounts.id), desc(syncRuns.completedAt));
    if (accounts.length === 0) return null;
    const saved = accounts.filter((account) => account.syncEnabled);
    const intervalMs = getSteamSyncIntervalHours(settings) * 3_600_000;
    const latest = Math.max(...accounts.map((row) => row.lastLibrarySyncAt?.getTime() ?? 0));
    const nextDue = saved.map((row) => Math.max(
      row.lastLibrarySyncAt ? row.lastLibrarySyncAt.getTime() + intervalMs : 0,
      row.status === "failed" && row.completedAt ? row.completedAt.getTime() + 3_600_000 : 0,
    ));
    return {
      enabled: settings.steamAutoSyncEnabled && saved.length > 0,
      canRefresh: saved.length > 0,
      lastSync: latest ? new Date(latest).toISOString() : null,
      addedCount: accounts.reduce((sum, row) => sum + (row.addedCount ?? 0), 0),
      failed: saved.some((row) => row.status === "failed"),
      nextDue: nextDue.length ? Math.min(...nextDue) : null,
    };
  });
}

export async function getDueSteamAutoRefreshAccounts({
  now = new Date(),
  limit = 5,
  user,
  manual = false,
}: {
  now?: Date;
  limit?: number;
  user?: AppUser;
  manual?: boolean;
} = {}): Promise<DueSteamAutoRefreshAccountsResult> {
  if (!isDatabaseConfigured()) return { checkedCount: 0, dueAccounts: [] };

  async function findAccounts(tx: Tx) {
    const rows = await tx
      .select({
        steamAccountId: steamAccounts.id,
        userId: steamAccounts.userId,
        displayName: steamAccounts.displayName,
        steamid64: steamAccounts.steamid64,
        lastLibrarySyncAt: steamAccounts.lastLibrarySyncAt,
        autoQueueNewImports: appSettings.autoQueueNewImports,
        steamAutoSyncEnabled: appSettings.steamAutoSyncEnabled,
        steamSyncIntervalDays: appSettings.steamSyncIntervalDays,
        steamSyncIntervalHours: appSettings.steamSyncIntervalHours,
      })
      .from(steamAccounts)
      .innerJoin(appSettings, eq(steamAccounts.userId, appSettings.userId))
      .where(and(eq(steamAccounts.syncEnabled, true), user ? eq(steamAccounts.userId, user.id) : undefined));

    const dueAccounts = rows
      .filter((row) => user && manual ? !!row.steamid64 : isSteamRefreshDue(row, now, !user))
      .sort((a, b) => {
        const aTime = a.lastLibrarySyncAt?.getTime() ?? 0;
        const bTime = b.lastLibrarySyncAt?.getTime() ?? 0;
        return aTime - bTime;
      })
      .slice(0, Math.max(1, limit))
      .map((row) => ({
        user: user ?? { id: row.userId, email: null },
        steamAccountId: row.steamAccountId,
        steamid64: row.steamid64 ?? "",
        displayName: row.displayName,
        lastLibrarySyncAt: row.lastLibrarySyncAt,
        intervalHours: row.steamSyncIntervalDays * 24 + row.steamSyncIntervalHours,
        autoQueueNewImports: row.autoQueueNewImports,
      }));

    return {
      checkedCount: rows.length,
      dueAccounts,
    };
  }
  return user ? withUserDb(user, findAccounts) : withSystemDb(findAccounts);
}

export async function recordSteamAutoRefreshFailure(input: {
  user: AppUser;
  steamAccountId: string;
  errorMessage: string;
}) {
  if (!isDatabaseConfigured()) return;

  await withUserDb(input.user, async (tx) => {
    await tx.insert(syncRuns).values({
      userId: input.user.id,
      steamAccountId: input.steamAccountId,
      syncType: "library",
      completedAt: new Date(),
      status: "failed",
      errorMessage: input.errorMessage,
      notes: "Source: scheduled Steam auto-refresh",
    });
  });
}

type ExpectedGameState = {
  expectedRank?: number | null;
  expectedStatus?: GameStatus;
  expectedActive?: boolean;
  expectedCoop?: boolean;
  expectedSkipUntil?: number | null;
  expectedDependency?: string | null;
  expectedBedtimeRank?: number;
  expectedSkipCount?: number;
};

function checkGameState(game: GameRow, input: ExpectedGameState) {
  if (
    (input.expectedRank !== undefined && input.expectedRank !== game.queueRank) ||
    (input.expectedStatus !== undefined && input.expectedStatus !== game.status) ||
    (input.expectedCoop !== undefined && input.expectedCoop !== game.coopRotation) ||
    (input.expectedSkipUntil !== undefined && input.expectedSkipUntil !== (game.rotationSkipUntil?.getTime() ?? null)) ||
    (input.expectedDependency !== undefined && input.expectedDependency !== game.deferUntilGameId) ||
    (input.expectedBedtimeRank !== undefined && (input.expectedBedtimeRank !== game.bedtimeRank || game.queueLocked)) ||
    (input.expectedSkipCount !== undefined && input.expectedSkipCount !== game.rotationSkipCount) ||
    (input.expectedActive !== undefined && input.expectedActive !== game.currentRotation)
  ) {
    throw new Error("This game changed elsewhere. Check its new position and try again.");
  }
}

export async function withBoardChange(user: AppUser, work: (tx: Tx) => Promise<void>, checkInId?: string) {
  return withUserDb(user, async (tx) => {
    await lockRotation(tx, user.id);
    return recordBoardChange(tx, user.id, () => work(tx), checkInId);
  });
}

async function reviewIfPending(tx: Tx, game: GameRow) {
  if (!game.inboxPending && !game.activityPending) return;
  await tx.update(games).set({ inboxPending: false, activityPending: false })
    .where(and(eq(games.userId, game.userId), eq(games.id, game.id)));
}

export async function applyQueueCommand(
  user: AppUser,
  input: ExpectedGameState & {
    gameId: string;
    command: QueueCommand;
    targetGameId?: string;
    expectedTargetRank?: number;
    availableOnly?: boolean;
  },
) {
  return withBoardChange(user, async (tx) => {
    const target = await tx.query.games.findFirst({
      where: and(eq(games.userId, user.id), eq(games.id, input.gameId)),
    });
    if (!target) throw new Error("Game not found.");
    checkGameState(target, input);
    if (target.coopRotation) throw new Error("Move this game out of co-op before queuing it.");
    await reviewIfPending(tx, target);

    if (input.command === "remove_from_queue") {
      await tx
        .update(games)
        .set({ queueRank: null, queueLocked: false, rotationSkipUntil: null, deferUntilGameId: null, updatedAt: new Date() })
        .where(and(eq(games.userId, user.id), eq(games.id, input.gameId)));
      return;
    }

    if (input.command === "add_to_queue") {
      if (target.queueRank != null) return;
      const candidate = mapQueueCandidate(target);
      if (!filterQueueEligibleCandidates([candidate]).length) {
        throw new Error("This game is not eligible for the queue.");
      }
      await insertImportedGamesIntoQueue(tx, user.id, [input.gameId]);
      return;
    }

    if (input.command === "force_next_in_queue") {
      if (target.currentRotation) {
        throw new Error("Remove this game from the active rotation before forcing it up next.");
      }
      const queueRows = await tx.query.games.findMany({
        where: and(eq(games.userId, user.id), sql`${games.queueRank} is not null`),
        orderBy: [asc(games.queueRank)],
      });
      const existingRanks = new Map(queueRows.map((game) => [game.id, game.queueRank]));
      if (target.syncState === "missing_from_latest_sync") throw new Error("Missing from latest Steam sync.");
      const reserved = new Set(queueRows.filter(row => isRotationSkipActive(row) ||
        row.syncState === "missing_from_latest_sync" || !isQueueEligible(row)).map(row => row.id));
      const queue = forceNextInQueue(queueRows.map(mapQueueCandidate), mapQueueCandidate(target), reserved);
      const nextStatus = target.status === "parked"
        ? buildReturnFromParkedPatch(await previousParkedStatus(tx, target), target.installed).status!
        : FORCE_NEXT_RESET_STATUSES.has(target.status) ? "not_started" : target.status;
      await tx
        .update(games)
        .set({
          status: nextStatus,
          syncState: target.syncState === "ignored" ? "imported" : target.syncState,
          currentRotation: false,
          rotationSkipCount: 0,
          rotationSkipUntil: null, deferUntilGameId: null,
          rotationLastSkippedAt: null,
          parkedForLater: false,
          reassessAfter: null,
          updatedAt: new Date(),
        })
        .where(and(eq(games.userId, user.id), eq(games.id, input.gameId)));
      await insertStatusHistoryIfChanged(tx, user.id, target, nextStatus, "Forced into Up Next queue");
      await persistQueueRanks(tx, user.id, queue, existingRanks);
      return;
    }

    if (target.queueRank == null) throw new Error("Only queued games can be moved.");
    if (target.queueLocked) throw new Error("Locked queue items cannot be moved.");

    const queueRows = await tx.query.games.findMany({
      where: and(eq(games.userId, user.id), sql`${games.queueRank} is not null`),
      orderBy: [asc(games.queueRank)],
      columns: {
        id: true, title: true, queueRank: true, queueLocked: true, rotationSkipUntil: true, deferUntilGameId: true,
        status: true, syncState: true, parkedForLater: true, currentRotation: true,
        backlogSlot: true, completionType: true, personalInterest: true, priorityScore: true, estimatedHours: true,
      },
    });
    const now = new Date();
    const visible = input.availableOnly ? queueRows.filter((row) =>
      isQueueEligible(row) && !isRotationSkipActive(row, now),
    ) : queueRows;
    if (!visible.some((row) => row.id === input.gameId)) throw new Error("This game is no longer available to move.");
    if ((input.command === "move_before" || input.command === "move_after") && !input.targetGameId) {
      throw new Error("Choose a target game first.");
    }
    if (input.targetGameId) {
      const moveTarget = visible.find((game) => game.id === input.targetGameId);
      if (!moveTarget) throw new Error("Target game is not queued.");
      if (moveTarget.queueLocked) throw new Error("Choose an unlocked target game.");
      if (input.expectedTargetRank !== undefined && input.expectedTargetRank !== moveTarget.queueRank) {
        throw new Error("The destination changed elsewhere. Check the queue and try again.");
      }
    }

    const queue = reorderQueueByCommand(visible, {
      gameId: input.gameId,
      command: input.command as QueueMoveCommand,
      targetGameId: input.targetGameId,
    });
    await persistQueueRanks(tx, user.id, queue, new Map(visible.map((row) => [row.id, row.queueRank])));
  });
}

// Recompute the exact preview under the board lock. Never accept client ranks.
async function planQueueSort(tx: Tx, user: AppUser, preset: QueueSortPreset, selected?: string[]) {
  const settings = await getSettingsForUser(tx, user.id);
  const rows = await tx.query.games.findMany({
    where: and(eq(games.userId, user.id), sql`${games.queueRank} is not null`),
    orderBy: [asc(games.queueRank)],
    columns: { rawImportMetadata: false, deckPlayabilityRaw: false },
  });
  const now = new Date();
  const reserved = new Set(rows.filter(row => isRotationSkipActive(row, now) ||
    row.syncState === "missing_from_latest_sync" || !isQueueEligible(row)).map(row => row.id));
  const queue = sortQueueByPreset(rows.map(mapQueueCandidate), preset, {
    selected: selected && new Set(selected), reserved, windowSize: settings.queueSlidingWindowSize,
  });
  const positions = new Map(rows.map((row, i) => [row.id, i + 1]));
  const moves = queue.flatMap((game, i) => game.id === rows[i].id ? [] :
    [{ id: game.id, title: game.title, from: positions.get(game.id)!, to: i + 1 }]);
  const fingerprint = createHash("sha256").update(JSON.stringify([
    user.id, preset, selected, rows.map(row => [row.id, row.queueRank, row.queueLocked, reserved.has(row.id)]), moves,
  ])).digest("hex");
  return { queue, ranks: new Map(rows.map(row => [row.id, row.queueRank])), preview: { moves, fingerprint, total: rows.length } };
}

export function previewQueueSort(user: AppUser, preset: QueueSortPreset, selected?: string[]) {
  return withUserDb(user, async tx => (await planQueueSort(tx, user, preset, selected)).preview);
}

export function sortUserQueue(user: AppUser, preset: QueueSortPreset, fingerprint: string, selected?: string[]) {
  return withBoardChange(user, async tx => {
    const plan = await planQueueSort(tx, user, preset, selected);
    if (!fingerprint || fingerprint !== plan.preview.fingerprint) {
      throw new Error("The queue changed. Preview it again before sorting.");
    }
    if (!plan.preview.moves.length) throw new Error("The queue is already in this order.");
    await persistQueueRanks(tx, user.id, plan.queue, plan.ranks);
  });
}

export async function fillRotationFromQueue(user: AppUser) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withBoardChange(user, async (tx) => {
    const settings = await getSettingsForUser(tx, user.id);
    const rows = await tx.query.games.findMany({
      where: eq(games.userId, user.id),
      orderBy: [asc(games.queueRank), asc(games.title)],
    });
    const candidates = getRotationFillCandidates(rows.map(mapGameSummary), settings);
    if (candidates.length === 0) return;
    const now = new Date();
    for (const candidate of candidates) {
      await tx
        .update(games)
          .set({ ...buildAddToRotationPatch(), inboxPending: false, activityPending: false, updatedAt: now })
        .where(and(eq(games.userId, user.id), eq(games.id, candidate.id)));
    }
  });
}

export async function addQueuedGameToRotation(user: AppUser, gameId: string) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withBoardChange(user, async (tx) => {
    const settings = await getSettingsForUser(tx, user.id);
    const activeCount = await getActiveCount(tx, user.id);
    if (activeCount >= settings.maxActiveRotationCount) {
      throw new Error("Rotation is already full.");
    }
    const target = await tx.query.games.findFirst({ where: and(eq(games.userId, user.id), eq(games.id, gameId)) });
    if (!target) throw new Error("Game not found.");
    if (!isRotationFillCandidate(mapGameSummary(target))) {
      throw new Error("This game is not eligible for rotation fill.");
    }
    await tx
      .update(games)
      .set({ ...buildAddToRotationPatch(), inboxPending: false, activityPending: false, updatedAt: new Date() })
      .where(and(eq(games.userId, user.id), eq(games.id, gameId)));
  });
}

export type RotationCommand = "play" | "pause" | "skip" | "snooze" | "unskip" | "park" | "return" | "finish" | "done_for_now"
  | "weekend" | "after_game" | "clear_skips"
  | "play_coop" | "leave_coop" | "reviewed";

export async function applyRotationCommand(
  user: AppUser,
  input: ExpectedGameState & {
    gameId: string; command: RotationCommand; replacementGameId?: string; days?: number;
    timeZone?: string; prerequisiteId?: string; fromPicker?: boolean;
    targetGameId?: string; expectedTargetRank?: number;
  },
) {
  return withBoardChange(user, async (tx) => {
    const where = and(eq(games.userId, user.id), eq(games.id, input.gameId));
    const target = await tx.query.games.findFirst({ where });
    if (!target) throw new Error("Game not found.");
    checkGameState(target, input);
    const { command } = input;
    if (input.fromPicker && (command !== "play" || target.queueLocked ||
        target.syncState === "missing_from_latest_sync" || !isQueueEligible(target) ||
        isRotationSkipActive(target, new Date()) || (target.queueRank == null && target.bedtimeRank == null))) {
      throw new Error("This pick is no longer available. Check the board and pick again.");
    }
    if (command === "clear_skips") {
      if (target.rotationSkipCount < 2 || target.queueRank == null) throw new Error("This game is no longer due for review.");
      await tx.update(games).set({ rotationSkipCount: 0, rotationLastSkippedAt: null }).where(where);
      return;
    }
    await reviewIfPending(tx, target);
    if (command === "reviewed") return;
    if (command === "leave_coop") {
      if (!target.coopRotation) throw new Error("This game is no longer in co-op.");
      await tx.update(games).set({ coopRotation: false, updatedAt: new Date() }).where(where);
      return;
    }
    if (command === "play_coop") {
      if (target.coopRotation || target.syncState === "ignored" || target.syncState === "missing_from_latest_sync" ||
          (target.status !== "parked" && !isQueueEligible({ ...target, currentRotation: false }))) {
        throw new Error("This game is unavailable for co-op.");
      }
      await tx.update(games).set({
        ...buildAddToRotationPatch(), currentRotation: false, coopRotation: true,
        status: "in_progress", dateStarted: target.dateStarted ?? new Date(), updatedAt: new Date(),
      }).where(where);
      await insertStatusHistoryIfChanged(tx, user.id, target, "in_progress", "Added to co-op");
      return;
    }
    if (command === "play") {
      await activateGame(tx, target, input.replacementGameId, true);
      return;
    }
    const now = new Date();
    if (command === "return") {
      if (target.status !== "parked" || target.currentRotation || target.syncState === "ignored") {
        throw new Error("Only a parked game can return to the queue.");
      }
      const previous = await previousParkedStatus(tx, target);
      const patch = buildReturnFromParkedPatch(previous, target.installed);
      await tx.update(games).set({ ...patch, updatedAt: now }).where(where);
      await insertStatusHistoryIfChanged(tx, user.id, target, patch.status!, "Returned to queue");
      await insertImportedGamesIntoQueue(tx, user.id, [target.id]);
      return;
    }
    if (!isQueueEligible({ ...target, currentRotation: false, coopRotation: false })) {
      throw new Error("This game is no longer available. Check its status and try again.");
    }
    if (command === "pause" || command === "snooze" || command === "weekend" || command === "after_game") {
      const playing = target.currentRotation || target.coopRotation;
      if (!playing && (command === "pause" || target.queueRank == null)) {
        throw new Error("This game is no longer active or queued.");
      }
      let patch: { rotationSkipUntil?: Date | null; deferUntilGameId?: string | null } = {};
      if (command === "snooze") patch = { ...buildSnoozePatch(input.days ?? 0, now), deferUntilGameId: null };
      if (command === "weekend") {
        if (!input.timeZone) throw new Error("Choose a time zone first.");
        patch = { rotationSkipUntil: nextSaturday(now, input.timeZone), deferUntilGameId: null };
      }
      if (command === "after_game") {
        const choices = await tx.query.games.findMany({
          where: eq(games.userId, user.id),
          columns: { id: true, deferUntilGameId: true, status: true, syncState: true },
        });
        const prerequisite = choices.find(row => row.id === input.prerequisiteId);
        if (!prerequisite || prerequisite.syncState === "ignored" ||
            !["not_started", "installed", "in_progress"].includes(prerequisite.status)) {
          throw new Error("Choose an unfinished game from your library.");
        }
        if (blockedPrerequisites(choices, target.id).has(prerequisite.id)) {
          throw new Error("Those games would be waiting on each other.");
        }
        patch = { rotationSkipUntil: null, deferUntilGameId: prerequisite.id };
      }
      await tx.update(games).set({ ...patch, currentRotation: false, coopRotation: false, updatedAt: now }).where(where);
      if (playing) await queueOutgoingGame(tx, target, null, input.targetGameId, input.expectedTargetRank);
      return;
    }
    if (command === "unskip") {
      if (target.currentRotation || target.queueRank == null || !isRotationSkipActive(target, now)) {
        throw new Error("This game is no longer deferred.");
      }
      await tx.update(games).set({ rotationSkipUntil: null, deferUntilGameId: null, updatedAt: now }).where(where);
      return;
    }

    const settings = await getSettingsForUser(tx, user.id);
    if (command === "skip") {
      if (!isRotationFillCandidate(target, now)) throw new Error("This game is not available to skip right now.");
      const patch = buildRotationSkipPatch(target, settings, now);
      await tx.update(games).set({ ...patch, updatedAt: now }).where(where);
      return;
    }
    if (command === "park") {
      await tx.update(games).set({
        ...buildParkForLaterPatch(settings, now),
        coopRotation: false,
        installed: settings.parkedSetsInstalledFalse ? false : target.installed,
        updatedAt: now,
      }).where(where);
      await insertStatusHistoryIfChanged(tx, user.id, target, "parked", "Parked for later reassessment");
      return;
    }
    if (command !== "finish" && command !== "done_for_now") throw new Error("Invalid rotation command.");
    if (!target.currentRotation && !target.coopRotation) throw new Error("This game is no longer active.");
    const newStatus = command === "finish" ? "completed" : "done_for_now";
    const patch = transitionGameStatus({ game: target, newStatus, settings, activeCount: await getActiveCount(tx, user.id), now });
    await tx.update(games).set({ ...patch, updatedAt: now }).where(where);
    await insertStatusHistoryIfChanged(tx, user.id, target, newStatus, "Finished from the rotation");
  });
}

export async function saveResumeNote(user: AppUser, gameId: string, note: string, previous: string | null) {
  return withUserDb(user, async (tx) => {
    const [saved] = await tx.update(games).set({ resumeNote: note.trim() || null, updatedAt: new Date() })
      .where(and(eq(games.userId, user.id), eq(games.id, gameId), sql`${games.resumeNote} is not distinct from ${previous}`))
      .returning({ id: games.id });
    if (!saved) throw new Error("This note changed elsewhere. Refresh to see the latest version.");
  });
}

export async function applyBoardBatch(user: AppUser, { command, selected, days }: BoardBatch) {
  return withBoardChange(user, async (tx) => {
    const ids = selected.map((item) => item.id);
    const where = and(eq(games.userId, user.id), inArray(games.id, ids));
    const rows = await tx.query.games.findMany({ where, columns: { rawImportMetadata: false, deckPlayabilityRaw: false } });
    const byId = new Map(selected.map((item) => [item.id, item]));
    const now = new Date();
    const stale = new Error("A selected game changed elsewhere. Check your selection and try again.");
    if (!ids.length || rows.length !== ids.length || ids.length > 100) throw stale;
    for (const row of rows) {
      const expected = byId.get(row.id);
      if (!expected || row.currentRotation || row.coopRotation || row.queueLocked || row.syncState === "ignored" ||
          row.syncState === "missing_from_latest_sync" || row.status !== expected.status || row.queueRank !== expected.rank || row.queueLocked !== expected.locked ||
          (row.rotationSkipUntil?.getTime() ?? null) !== expected.skipUntil ||
          row.deferUntilGameId !== (expected.deferUntilGameId ?? null)) throw stale;
      const queued = row.queueRank != null && isQueueEligible(row);
      const later = row.status === "parked" || (queued && isRotationSkipActive(row, now));
      if (command === "return" ? !later : !queued || (later && command !== "park")) throw stale;
    }

    const reviewed = { inboxPending: false, activityPending: false, updatedAt: now };
    if (command === "move_to_top" || command === "move_to_bottom") {
      const ordered = await tx.query.games.findMany({
        where: and(eq(games.userId, user.id), sql`${games.queueRank} is not null`),
        columns: { rawImportMetadata: false, deckPlayabilityRaw: false },
        orderBy: [asc(games.queueRank)],
      });
      const slots = ordered.filter((game) => !game.queueLocked && isRotationFillCandidate(game, now));
      const moved = slots.filter((game) => byId.has(game.id));
      if (moved.length !== ids.length) throw stale;
      const rest = slots.filter((game) => !byId.has(game.id));
      const next = command === "move_to_top" ? [...moved, ...rest] : [...rest, ...moved];
      await persistQueueRanks(tx, user.id, next.map((row, i) => ({ ...row, queueRank: slots[i].queueRank })),
        new Map(slots.map((row) => [row.id, row.queueRank])));
      if (rows.some((row) => row.inboxPending || row.activityPending)) await tx.update(games).set(reviewed).where(where);
      return;
    }
    if (command === "snooze") {
      await tx.update(games).set({ ...reviewed, ...buildSnoozePatch(days ?? 0, now) }).where(where);
      return;
    }
    if (command === "park") {
      const settings = await getSettingsForUser(tx, user.id);
      await tx.update(games).set({
        ...reviewed, ...buildParkForLaterPatch(settings, now),
        installed: settings.parkedSetsInstalledFalse ? false : undefined,
      }).where(where);
      await tx.insert(statusHistory).values(rows.map((row) => ({
        userId: user.id, gameId: row.id, previousStatus: row.status, newStatus: "parked" as const, notes: "Parked from queue",
      })));
      return;
    }
    if (command !== "return") throw new Error("Unknown group action.");
    const parked = rows.filter((row) => row.status === "parked");
    await tx.update(games).set({ ...reviewed, rotationSkipUntil: null, deferUntilGameId: null }).where(where);
    if (!parked.length) return;
    const previous = await tx.selectDistinctOn([statusHistory.gameId], {
      id: statusHistory.gameId, status: statusHistory.previousStatus,
    }).from(statusHistory).where(and(eq(statusHistory.userId, user.id),
      inArray(statusHistory.gameId, parked.map((row) => row.id)), eq(statusHistory.newStatus, "parked")))
      .orderBy(statusHistory.gameId, desc(statusHistory.changedAt));
    const prior = new Map(previous.map((row) => [row.id, row.status]));
    const groups = new Map<GameStatus, string[]>();
    for (const row of parked) {
      const status = buildReturnFromParkedPatch(prior.get(row.id) ?? (row.dateStarted ? "in_progress" : "not_started"), row.installed).status!;
      groups.set(status, [...(groups.get(status) ?? []), row.id]);
    }
    for (const [status, returning] of groups) {
      await tx.update(games).set({ ...buildReturnFromParkedPatch(status, status === "installed"), status })
        .where(and(eq(games.userId, user.id), inArray(games.id, returning)));
      await tx.insert(statusHistory).values(returning.map((gameId) => ({
        userId: user.id, gameId, previousStatus: "parked" as const, newStatus: status, notes: "Returned from Later",
      })));
    }
    await insertImportedGamesIntoQueue(tx, user.id, parked.map((row) => row.id));
  });
}

export async function skipRotationSuggestion(user: AppUser, gameId: string) {
  return applyRotationCommand(user, { gameId, command: "skip" });
}

export async function parkGameForLater(user: AppUser, gameId: string) {
  return applyRotationCommand(user, { gameId, command: "park" });
}

export async function returnParkedGameToQueue(user: AppUser, gameId: string) {
  return applyRotationCommand(user, { gameId, command: "return" });
}

export async function markGameWontCompleteFromSuggestion(user: AppUser, gameId: string) {
  if (!isDatabaseConfigured()) throw new Error("DATABASE_URL is not configured.");
  return withBoardChange(user, async (tx) => {
    const target = await tx.query.games.findFirst({ where: and(eq(games.userId, user.id), eq(games.id, gameId)) });
    if (!target) throw new Error("Game not found.");
    if (!isQueueEligible(target) && target.status !== "parked") throw new Error("This suggestion is no longer available.");
    await tx
      .update(games)
      .set({ ...buildWontCompletePatch(), updatedAt: new Date() })
      .where(and(eq(games.userId, user.id), eq(games.id, gameId)));
    await insertStatusHistoryIfChanged(tx, user.id, target, "wont_complete", "Marked from rotation suggestion");
  });
}

// All paths that can change queue membership, order or rotation capacity
// acquire this transaction lock before reading the user's current state.
async function lockRotation(tx: Tx, userId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"video_game_play_tracker_rotation_" + userId})::bigint)`);
}

async function removeActiveReplacement(tx: Tx, userId: string, replacementId: string) {
  const [removed] = await tx.update(games)
    .set({ currentRotation: false, updatedAt: new Date() })
    .where(and(eq(games.userId, userId), eq(games.id, replacementId), eq(games.currentRotation, true)))
    .returning();
  if (!removed) throw new Error("That replacement is no longer active. Choose an active game.");
  return removed;
}

async function previousParkedStatus(tx: Tx, target: GameRow) {
  const entry = await tx.query.statusHistory.findFirst({
    where: and(
      eq(statusHistory.userId, target.userId),
      eq(statusHistory.gameId, target.id),
      eq(statusHistory.newStatus, "parked"),
    ),
    orderBy: [desc(statusHistory.changedAt)],
    columns: { previousStatus: true },
  });
  return entry?.previousStatus ?? (target.dateStarted ? "in_progress" : "not_started");
}

async function activateGame(tx: Tx, target: GameRow, replacementId: string | undefined, start: boolean) {
  const { userId } = target;
  if (target.currentRotation) throw new Error("This game is already active.");
  if (target.syncState === "missing_from_latest_sync") {
    throw new Error("Missing from the latest Steam sync. Review the game before starting it.");
  }
  if (target.syncState === "ignored" || (target.status !== "parked" && !isQueueEligible({ ...target, coopRotation: false }))) {
    throw new Error("Change this game's status before adding it to the rotation.");
  }
  const settings = await getSettingsForUser(tx, userId);
  if (!replacementId && await getActiveCount(tx, userId) >= settings.maxActiveRotationCount) {
    throw new Error("Rotation is full. Choose a replacement first.");
  }

  // Free capacity first, then free the incoming game's queue rank before reusing
  // it. Both constraints are immediate, and the whole swap commits atomically.
  const replacement = replacementId ? await removeActiveReplacement(tx, userId, replacementId) : undefined;
  const now = new Date();
  const status = start ? "in_progress" : target.status === "parked"
    ? buildReturnFromParkedPatch(await previousParkedStatus(tx, target), target.installed).status!
    : target.status;
  await tx.update(games).set({
    ...buildAddToRotationPatch(),
    coopRotation: false, inboxPending: false, activityPending: false,
    status,
    dateStarted: start ? target.dateStarted ?? now : undefined,
    updatedAt: now,
  }).where(and(eq(games.userId, userId), eq(games.id, target.id)));
  if (replacement) await queueOutgoingGame(tx, replacement, isRotationSkipActive(target, now) ? null : target.queueRank);
  await insertStatusHistoryIfChanged(tx, userId, target, status, "Added to current rotation");
}

async function queueOutgoingGame(tx: Tx, outgoing: GameRow, vacatedRank: number | null, beforeId?: string, expectedRank?: number) {
  const { userId } = outgoing;
  const paused = { ...mapQueueCandidate(outgoing), currentRotation: false, coopRotation: false, queueLocked: false };
  if (!isQueueEligible(paused)) throw new Error("The outgoing game can no longer be queued.");
  if (vacatedRank != null) {
    await tx.update(games).set({
      queueRank: vacatedRank,
      queueLocked: false,
      updatedAt: new Date(),
    }).where(and(eq(games.userId, userId), eq(games.id, outgoing.id)));
    return;
  }
  const rows = await tx.query.games.findMany({
    where: and(eq(games.userId, userId), sql`${games.queueRank} is not null`),
    orderBy: [asc(games.queueRank)],
  });
  if (beforeId && (expectedRank == null || rows.find((game) => game.id === beforeId)?.queueRank !== expectedRank)) {
    throw new Error("The destination changed elsewhere. Check the queue and try again.");
  }
  const reserved = new Set(rows.filter((row) => isRotationSkipActive(row) || !isQueueEligible(row)).map((row) => row.id));
  const queue = queuePausedGame(rows.map(mapQueueCandidate), paused, beforeId, reserved);
  await persistQueueRanks(tx, userId, queue, new Map(rows.map((row) => [row.id, row.queueRank])));
}

async function getActiveCount(tx: Tx, userId: string) {
  const result = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(games)
    .where(and(eq(games.userId, userId), eq(games.currentRotation, true)));
  return result[0]?.count ?? 0;
}

export async function getSettingsForUser(tx: Tx, userId: string) {
  const settingsRow = await tx.query.appSettings.findFirst({ where: eq(appSettings.userId, userId) });
  return settingsRow ? mapSettings(settingsRow) : defaultSettings(userId);
}

export async function insertStatusHistoryIfChanged(
  tx: Tx,
  userId: string,
  game: GameRow,
  newStatus: GameStatus,
  notes: string,
) {
  if (game.status === newStatus) return;
  await tx.insert(statusHistory).values({
    userId,
    gameId: game.id,
    previousStatus: game.status,
    newStatus,
    notes,
  });
}

async function findExistingGame(
  tx: Tx,
  userId: string,
  game: ParsedCsvGame,
) {
  if (game.steamAppId != null) {
    const byAppId = await tx.query.games.findFirst({
      where: and(eq(games.userId, userId), eq(games.steamAppId, game.steamAppId)),
    });
    if (byAppId) return byAppId;
  }
  return tx.query.games.findFirst({
    where: and(eq(games.userId, userId), eq(games.normalizedTitle, normalizeTitle(game.title))),
  });
}

async function upsertSteamAccount(
  tx: Tx,
  userId: string,
  account: SteamLibrarySyncData["account"],
  now: Date,
) {
  const existing = await tx.query.steamAccounts.findFirst({
    where: and(eq(steamAccounts.userId, userId), eq(steamAccounts.steamid64, account.steamid64)),
  });
  const values = {
    displayName: account.displayName,
    customProfileId: account.customProfileId,
    steamid64: account.steamid64,
    profileUrl: account.profileUrl,
    apiKeyEncryptedOrEnvReference: "env:STEAM_API_KEY",
    syncEnabled: existing?.syncEnabled ?? true,
    updatedAt: now,
  };
  if (existing) {
    const [updated] = await tx
      .update(steamAccounts)
      .set(values)
      .where(and(eq(steamAccounts.userId, userId), eq(steamAccounts.id, existing.id)))
      .returning();
    return updated ?? existing;
  }
  const [created] = await tx
    .insert(steamAccounts)
    .values({
      userId,
      ...values,
    })
    .returning();
  if (!created) throw new Error("Steam account could not be saved.");
  return created;
}

async function markMissingFromLatestSteamSync(
  tx: Tx,
  userId: string,
  steamid64: string,
  syncedGames: SteamLibraryGame[],
  now: Date,
) {
  const syncedAppIds = syncedGames.map((game) => game.steamAppId);
  if (syncedAppIds.length === 0) return 0;
  const missingRows = await tx
    .update(games)
    .set({
      syncState: "missing_from_latest_sync",
      lastSyncedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(games.userId, userId),
        eq(games.steamid64Owner, steamid64),
        sql`${games.steamAppId} is not null`,
        notInArray(games.steamAppId, syncedAppIds),
        sql`${games.syncState} <> 'ignored'`,
      ),
    )
    .returning({ id: games.id });
  return missingRows.length;
}

async function insertImportedGamesIntoQueue(tx: Tx, userId: string, importedIds: string[]) {
  const uniqueImportedIds = [...new Set(importedIds.filter(Boolean))];
  if (uniqueImportedIds.length === 0) return 0;

  const settingsRow = await tx.query.appSettings.findFirst({ where: eq(appSettings.userId, userId) });
  const existingQueueRows = await tx.query.games.findMany({
    where: and(eq(games.userId, userId), sql`${games.queueRank} is not null`),
    orderBy: [asc(games.queueRank)],
  });
  const importedRows = await tx.query.games.findMany({
    where: and(eq(games.userId, userId), inArray(games.id, uniqueImportedIds)),
    orderBy: [asc(games.title)],
  });

  const existingQueue = existingQueueRows.map(mapQueueCandidate);
  const newCandidates = filterQueueEligibleCandidates(
    importedRows.filter((game) => game.queueRank == null).map(mapQueueCandidate),
  );
  if (newCandidates.length === 0) return 0;

  const { queue } = insertGamesWithCategoryBalance(existingQueue, newCandidates, {
    windowSize: settingsRow?.queueSlidingWindowSize ?? DEFAULT_QUEUE_WINDOW_SIZE,
    preserveExistingOrder: true,
  });
  await persistQueueRanks(tx, userId, queue, new Map(existingQueue.map((row) => [row.id, row.queueRank])));
  return newCandidates.length;
}

async function persistQueueRanks(
  tx: Tx,
  userId: string,
  queue: QueueCandidate[],
  existingRanks?: Map<string, number | null>,
) {
  const rankedQueue = queue.filter((item) => item.queueRank != null);
  if (new Set(rankedQueue.map((item) => item.queueRank)).size !== rankedQueue.length) {
    throw new Error("Queue rebalance produced duplicate ranks.");
  }
  const changed = rankedQueue
    .filter((item) => existingRanks?.get(item.id) !== item.queueRank)
    .map((item) => ({ id: item.id, rank: item.queueRank }));
  if (!changed.length) return;

  // Release only the affected ranks before reassigning them to satisfy the
  // partial unique index. Both statements run under the per-user transaction
  // lock. A bump writes just the two affected rows even in a large library.
  const changes = sql`jsonb_to_recordset(${JSON.stringify(changed)}::jsonb) as c(id uuid, rank integer)`;
  await tx.execute(sql`
    update games g set queue_rank = null from ${changes}
    where g.user_id = ${userId} and g.id = c.id and g.queue_rank is not null
  `);
  await tx.execute(sql`
    update games g set queue_rank = c.rank from ${changes}
    where g.user_id = ${userId} and g.id = c.id
  `);
}

export function statusForImportDecision(
  decision: ImportDecision,
  game: Pick<ParsedCsvGame | SteamLibraryGame, "completionType" | "backlogSlot">,
): GameStatus {
  if (decision === "park") return "parked";
  if (decision === "wont_complete") return "wont_complete";
  if (decision === "queue") return "not_started";
  if (OPEN_ENDED_COMPLETION_TYPES.includes(game.completionType) || game.backlogSlot === "parking_lot") {
    return "parked";
  }
  return "not_started";
}

export function buildReclassificationPatch(game: GameRow, metadata?: SteamStoreMetadata) {
  const genres = metadata?.raw.genreSource === "steam_tags" && game.genres?.length
    ? game.genres : metadata?.genres ?? game.genres;
  const tags = metadata?.tags ?? game.tags;
  const releaseYear = metadata?.releaseYear ?? game.releaseYear;
  const steamReviewScore = metadata?.steamReviewScore ?? game.steamReviewScore;
  const completionType = game.manualCompletionType ? game.completionType : inferCompletionType({ title: game.title, tags, genres });
  const backlogSlot = inferBacklogSlot({
    title: game.title,
    tags,
    genres,
    completionType,
    playtimeMinutes: game.playtimeMinutes,
  });
  const classification = resolveSyncedClassification(game, { backlogSlot, completionType });

  return {
    genres,
    tags,
    releaseYear,
    steamReviewScore,
    macSupported: metadata?.macSupported ?? game.macSupported,
    ...classification,
    priorityScore: calculatePriorityScore({
      personalInterest: game.personalInterest,
      playtimeMinutes: game.playtimeMinutes,
      steamReviewScore,
      estimatedHours: game.estimatedHours,
      completionType: classification.completionType,
      backlogSlot: classification.backlogSlot,
    }),
    rawImportMetadata: mergeStoreMetadata(game.rawImportMetadata, metadata),
  };
}

function mergeStoreMetadata(rawImportMetadata: Record<string, unknown> | null, metadata?: SteamStoreMetadata) {
  if (!metadata) return rawImportMetadata;
  return {
    ...(rawImportMetadata ?? {}),
    store: metadata.raw,
  };
}

export function resolveSyncedClassification(
  existing: {
    backlogSlot: BacklogSlot;
    completionType: CompletionType;
    manualBacklogSlot: boolean;
    manualCompletionType: boolean;
  },
  incoming: Pick<ParsedCsvGame | SteamLibraryGame, "backlogSlot" | "completionType">,
) {
  return {
    completionType: existing.manualCompletionType ? existing.completionType : incoming.completionType,
    backlogSlot: existing.manualBacklogSlot ? existing.backlogSlot : incoming.backlogSlot,
  };
}

function mapSettings(row: typeof appSettings.$inferSelect): AppSettings {
  return {
    id: row.id,
    userId: row.userId,
    maxActiveRotationCount: row.maxActiveRotationCount,
    maxInstalledCount: row.maxInstalledCount,
    checkinIntervalDays: row.checkinIntervalDays,
    checkinIntervalHoursPlayed: row.checkinIntervalHoursPlayed,
    completedSetsInstalledFalse: row.completedSetsInstalledFalse,
    dnfSetsInstalledFalse: row.dnfSetsInstalledFalse,
    parkedSetsInstalledFalse: row.parkedSetsInstalledFalse,
    inProgressSetsInstalledTrue: row.inProgressSetsInstalledTrue,
    inProgressAddsToRotationWhenSpace: row.inProgressAddsToRotationWhenSpace,
    autoQueueNewImports: row.autoQueueNewImports,
    protectManualFieldsFromSync: row.protectManualFieldsFromSync,
    steamAutoSyncEnabled: row.steamAutoSyncEnabled,
    steamSyncIntervalDays: row.steamSyncIntervalDays,
    steamSyncIntervalHours: row.steamSyncIntervalHours,
    queueSlidingWindowSize: row.queueSlidingWindowSize,
    rotationSkipCooldownDays: row.rotationSkipCooldownDays,
    rotationSkipLimit: row.rotationSkipLimit,
    parkedReassessmentDays: row.parkedReassessmentDays,
    slotWeights: row.slotWeights,
  };
}

function settingsToDb(settings: Partial<AppSettings>) {
  return {
    maxActiveRotationCount: settings.maxActiveRotationCount,
    maxInstalledCount: settings.maxInstalledCount,
    checkinIntervalDays: settings.checkinIntervalDays,
    checkinIntervalHoursPlayed: settings.checkinIntervalHoursPlayed,
    completedSetsInstalledFalse: settings.completedSetsInstalledFalse,
    dnfSetsInstalledFalse: settings.dnfSetsInstalledFalse,
    parkedSetsInstalledFalse: settings.parkedSetsInstalledFalse,
    inProgressSetsInstalledTrue: settings.inProgressSetsInstalledTrue,
    inProgressAddsToRotationWhenSpace: settings.inProgressAddsToRotationWhenSpace,
    autoQueueNewImports: settings.autoQueueNewImports,
    protectManualFieldsFromSync: settings.protectManualFieldsFromSync,
    steamAutoSyncEnabled: settings.steamAutoSyncEnabled,
    steamSyncIntervalDays: settings.steamSyncIntervalDays,
    steamSyncIntervalHours: settings.steamSyncIntervalHours,
    queueSlidingWindowSize: settings.queueSlidingWindowSize,
    rotationSkipCooldownDays: settings.rotationSkipCooldownDays,
    rotationSkipLimit: settings.rotationSkipLimit,
    parkedReassessmentDays: settings.parkedReassessmentDays,
    slotWeights: settings.slotWeights,
  };
}

function mapGame(row: GameRow): Game {
  return {
    id: row.id,
    userId: row.userId,
    steamAppId: row.steamAppId,
    steamid64Owner: row.steamid64Owner,
    title: row.title,
    normalizedTitle: row.normalizedTitle,
    source: row.source,
    playtimeMinutes: row.playtimeMinutes,
    playtimeWindowsMinutes: row.playtimeWindowsMinutes,
    playtimeMacMinutes: row.playtimeMacMinutes,
    playtimeLinuxMinutes: row.playtimeLinuxMinutes,
    lastPlayed: row.lastPlayed,
    achievementsUnlocked: row.achievementsUnlocked,
    achievementsTotal: row.achievementsTotal,
    achievementPercent: row.achievementPercent,
    steamReviewScore: row.steamReviewScore,
    steamReviewSummary: row.steamReviewSummary,
    releaseYear: row.releaseYear,
    genres: row.genres,
    tags: row.tags,
    steamDeckCompatibilityCategory: row.steamDeckCompatibilityCategory,
    steamDeckCompatibilityItems: row.steamDeckCompatibilityItems,
    protondbTier: row.protondbTier,
    protondbConfidence: row.protondbConfidence,
    protondbScore: row.protondbScore,
    protondbReportCount: row.protondbReportCount,
    deckPlayabilityUpdatedAt: row.deckPlayabilityUpdatedAt,
    steamDeckCheckedAt: typeof row.deckPlayabilityRaw?.steamDeckCheckedAt === "string" ? row.deckPlayabilityRaw.steamDeckCheckedAt : null,
    protondbCheckedAt: typeof row.deckPlayabilityRaw?.protondbCheckedAt === "string" ? row.deckPlayabilityRaw.protondbCheckedAt : null,
    deckPlayabilityRaw: row.deckPlayabilityRaw,
    estimatedHours: row.estimatedHours,
    mainStoryHours: row.mainStoryHours,
    deferUntilGameId: row.deferUntilGameId,
    bedtimeRank: row.bedtimeRank,
    bedtimeTried: row.bedtimeTried,
    bedtimeImpression: row.bedtimeImpression,
    macSupported: row.macSupported,
    playedOnMac: (row.playtimeMacMinutes ?? 0) > 0,
    mainStorySourceId: row.mainStorySourceId,
    completionType: row.completionType,
    backlogSlot: row.backlogSlot,
    priorityScore: row.priorityScore,
    queueRank: row.queueRank,
    queueLocked: row.queueLocked,
    rotationSkipCount: row.rotationSkipCount,
    rotationSkipUntil: row.rotationSkipUntil,
    rotationLastSkippedAt: row.rotationLastSkippedAt,
    parkedForLater: row.parkedForLater,
    reassessAfter: row.reassessAfter,
    status: row.status,
    installed: row.installed,
    currentRotation: row.currentRotation,
    coopRotation: row.coopRotation,
    inboxPending: row.inboxPending,
    activityPending: row.activityPending,
    resumeNote: row.resumeNote,
    dateAdded: row.dateAdded,
    dateStarted: row.dateStarted,
    dateCompleted: row.dateCompleted,
    dateDnf: row.dateDnf,
    dnfReason: row.dnfReason,
    personalInterest: row.personalInterest,
    syncState: row.syncState,
    firstSeenAt: row.firstSeenAt,
    lastSeenInSyncAt: row.lastSeenInSyncAt,
    lastSyncedAt: row.lastSyncedAt,
    notes: row.notes,
    manualBacklogSlot: row.manualBacklogSlot,
    manualCompletionType: row.manualCompletionType,
    rawImportMetadata: row.rawImportMetadata,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapGameSummary(game: Omit<GameRow, "rawImportMetadata" | "deckPlayabilityRaw">): GameSummary {
  return {
    supportsCoop: supportsCoop(game.tags),
    ...pickerSetup(game.tags),
    id: game.id,
    title: game.title,
    steamAppId: game.steamAppId,
    status: game.status,
    installed: game.installed,
    currentRotation: game.currentRotation,
    coopRotation: game.coopRotation,
    inboxPending: game.inboxPending,
    activityPending: game.activityPending,
    resumeNote: game.resumeNote,
    backlogSlot: game.backlogSlot,
    completionType: game.completionType,
    priorityScore: game.priorityScore,
    queueRank: game.queueRank,
    queueLocked: game.queueLocked,
    rotationSkipCount: game.rotationSkipCount,
    rotationSkipUntil: game.rotationSkipUntil,
    rotationLastSkippedAt: game.rotationLastSkippedAt,
    parkedForLater: game.parkedForLater,
    reassessAfter: game.reassessAfter,
    personalInterest: game.personalInterest,
    playtimeMinutes: game.playtimeMinutes,
    achievementPercent: game.achievementPercent,
    estimatedHours: game.estimatedHours,
    mainStoryHours: game.mainStoryHours,
    deferUntilGameId: game.deferUntilGameId,
    bedtimeRank: game.bedtimeRank,
    bedtimeTried: game.bedtimeTried,
    bedtimeImpression: game.bedtimeImpression,
    macSupported: game.macSupported,
    playedOnMac: (game.playtimeMacMinutes ?? 0) > 0,
    mainStorySourceId: game.mainStorySourceId,
    steamReviewScore: game.steamReviewScore,
    steamReviewSummary: game.steamReviewSummary,
    releaseYear: game.releaseYear,
    steamDeckCompatibilityCategory: game.steamDeckCompatibilityCategory,
    steamDeckCompatibilityItems: game.steamDeckCompatibilityItems,
    protondbTier: game.protondbTier,
    protondbConfidence: game.protondbConfidence,
    protondbScore: game.protondbScore,
    protondbReportCount: game.protondbReportCount,
    deckPlayabilityUpdatedAt: game.deckPlayabilityUpdatedAt,
    deckPlayabilityRaw: null,
    lastPlayed: game.lastPlayed,
    dateAdded: game.dateAdded,
    lastSyncedAt: game.lastSyncedAt,
    syncState: game.syncState,
    steamid64Owner: game.steamid64Owner,
    notes: game.notes,
    dnfReason: game.dnfReason,
  };
}

function mapStatusHistoryEntry(row: typeof statusHistory.$inferSelect): GameStatusHistoryEntry {
  return {
    id: row.id,
    previousStatus: row.previousStatus,
    newStatus: row.newStatus,
    changedAt: row.changedAt,
    notes: row.notes,
  };
}

function mapGameVisibilitySnapshot(row: GameRow): GameVisibilitySnapshot {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    currentRotation: row.currentRotation,
    queueRank: row.queueRank,
    backlogSlot: row.backlogSlot,
    completionType: row.completionType,
    syncState: row.syncState,
    playtimeMinutes: row.playtimeMinutes,
    detailHref: `/games/${row.id}`,
  };
}

function mapQueueCandidate(row: Omit<GameRow, "rawImportMetadata" | "deckPlayabilityRaw">): QueueCandidate {
  return {
    id: row.id,
    title: row.title,
    backlogSlot: row.backlogSlot,
    completionType: row.completionType,
    priorityScore: row.priorityScore,
    personalInterest: row.personalInterest,
    estimatedHours: getFinishHours(row),
    queueLocked: row.queueLocked,
    queueRank: row.queueRank,
    tags: row.tags,
    playtimeMinutes: row.playtimeMinutes,
    steamReviewScore: row.steamReviewScore,
    releaseYear: row.releaseYear,
    lastPlayed: row.lastPlayed,
    status: row.status,
    currentRotation: row.currentRotation,
    coopRotation: row.coopRotation,
    syncState: row.syncState,
    dateAdded: row.dateAdded,
    parkedForLater: row.parkedForLater,
  };
}
