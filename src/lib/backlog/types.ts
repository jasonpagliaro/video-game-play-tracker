import type {
  BacklogSlot,
  CompletionType,
  GameStatus,
  PersonalInterest,
  SyncState,
} from "./constants";
import type { SteamDeckCompatibilityCategory, SteamDeckCompatibilityItem } from "@/lib/steam/deck-playability";
import type { CheckInSummary } from "./check-ins";

export type AppSettings = {
  id?: string;
  userId?: string;
  maxActiveRotationCount: number;
  maxInstalledCount: number | null;
  checkinIntervalDays: number;
  checkinIntervalHoursPlayed: number;
  completedSetsInstalledFalse: boolean;
  dnfSetsInstalledFalse: boolean;
  parkedSetsInstalledFalse: boolean;
  inProgressSetsInstalledTrue: boolean;
  inProgressAddsToRotationWhenSpace: boolean;
  autoQueueNewImports: boolean;
  protectManualFieldsFromSync: boolean;
  steamAutoSyncEnabled: boolean;
  steamSyncIntervalDays: number;
  steamSyncIntervalHours: number;
  queueSlidingWindowSize: number;
  rotationSkipCooldownDays: number;
  rotationSkipLimit: number;
  parkedReassessmentDays: number;
  slotWeights: Record<string, number>;
};

export type Game = {
  checkIn?: CheckInSummary | null;
  id: string;
  userId: string;
  steamAppId: number | null;
  steamid64Owner: string | null;
  title: string;
  normalizedTitle: string;
  source: string;
  playtimeMinutes: number;
  playtimeWindowsMinutes: number | null;
  playtimeMacMinutes: number | null;
  playtimeLinuxMinutes: number | null;
  lastPlayed: Date | null;
  achievementsUnlocked: number | null;
  achievementsTotal: number | null;
  achievementPercent: number | null;
  achievementState?: "ok" | "incomplete" | "private" | "unavailable" | "retry" | null;
  achievementSyncedAt?: Date | null;
  achievementAttemptedAt?: Date | null;
  steamReviewScore: number | null;
  steamReviewSummary: string | null;
  releaseYear: number | null;
  genres: string[] | null;
  tags: string[] | null;
  steamDeckCompatibilityCategory: SteamDeckCompatibilityCategory | null;
  steamDeckCompatibilityItems: SteamDeckCompatibilityItem[] | null;
  protondbTier: string | null;
  protondbConfidence: string | null;
  protondbScore: number | null;
  protondbReportCount: number | null;
  steamDeckCheckedAt?: string | null;
  protondbCheckedAt?: string | null;
  deckPlayabilityUpdatedAt: Date | null;
  deckPlayabilityRaw: Record<string, unknown> | null;
  estimatedHours: number | null;
  mainStoryHours?: number | null;
  mainStorySourceId?: number | null;
  completionType: CompletionType;
  backlogSlot: BacklogSlot;
  priorityScore: number;
  queueRank: number | null;
  bedtimeRank?: number | null;
  bedtimeTried?: boolean;
  bedtimeImpression?: string | null;
  macSupported?: boolean | null;
  playedOnMac?: boolean;
  deferUntilGameId?: string | null;
  queueLocked: boolean;
  rotationSkipCount: number;
  rotationSkipUntil: Date | null;
  rotationLastSkippedAt: Date | null;
  parkedForLater: boolean;
  reassessAfter: Date | null;
  status: GameStatus;
  installed: boolean;
  installOverride?: boolean | null;
  detectedInstalled?: boolean | null;
  installScannedAt?: Date | null;
  currentRotation: boolean;
  coopRotation?: boolean;
  inboxPending?: boolean;
  activityPending?: boolean;
  resumeNote?: string | null;
  dateAdded: Date | null;
  dateStarted: Date | null;
  dateCompleted: Date | null;
  dateDnf: Date | null;
  dnfReason: string | null;
  personalInterest: PersonalInterest;
  syncState: SyncState;
  firstSeenAt: Date | null;
  lastSeenInSyncAt: Date | null;
  lastSyncedAt: Date | null;
  notes: string | null;
  manualBacklogSlot: boolean;
  manualCompletionType: boolean;
  rawImportMetadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
};

export type GameSummary = Pick<
  Game,
  | "id"
  | "title"
  | "steamAppId"
  | "status"
  | "installed"
  | "installOverride"
  | "detectedInstalled"
  | "installScannedAt"
  | "currentRotation"
  | "coopRotation"
  | "inboxPending"
  | "activityPending"
  | "resumeNote"
  | "backlogSlot"
  | "completionType"
  | "priorityScore"
  | "queueRank"
  | "bedtimeRank"
  | "bedtimeTried"
  | "bedtimeImpression"
  | "macSupported"
  | "playedOnMac"
  | "deferUntilGameId"
  | "queueLocked"
  | "rotationSkipCount"
  | "rotationSkipUntil"
  | "rotationLastSkippedAt"
  | "parkedForLater"
  | "reassessAfter"
  | "personalInterest"
  | "playtimeMinutes"
  | "achievementPercent"
  | "estimatedHours"
  | "mainStoryHours"
  | "mainStorySourceId"
  | "steamReviewScore"
  | "steamReviewSummary"
  | "releaseYear"
  | "steamDeckCompatibilityCategory"
  | "steamDeckCompatibilityItems"
  | "protondbTier"
  | "protondbConfidence"
  | "protondbScore"
  | "protondbReportCount"
  | "steamDeckCheckedAt"
  | "protondbCheckedAt"
  | "deckPlayabilityUpdatedAt"
  | "deckPlayabilityRaw"
  | "lastPlayed"
  | "dateAdded"
  | "lastSyncedAt"
  | "syncState"
  | "steamid64Owner"
  | "notes"
  | "dnfReason"
> & {
  supportsCoop?: boolean;
  vrOnly?: boolean;
  saveAnytime?: boolean;
  idler?: boolean;
  coopAccess?: "online" | "local" | null;
  dateStarted?: Date | null;
  checkIn?: CheckInSummary | null;
};

export type GameStatusHistoryEntry = {
  id: string;
  previousStatus: GameStatus | null;
  newStatus: GameStatus;
  changedAt: Date;
  notes: string | null;
};

export type CsvMapping = Record<string, string | null>;

export type CsvPreviewRow = {
  rowNumber: number;
  valid: boolean;
  reason?: string;
  raw: Record<string, string>;
  normalized?: ParsedCsvGame;
};

export type ParsedCsvGame = {
  title: string;
  steamAppId: number | null;
  playtimeMinutes: number;
  lastPlayed: Date | null;
  steamReviewScore: number | null;
  steamReviewSummary: string | null;
  releaseYear: number | null;
  genres: string[] | null;
  tags: string[] | null;
  steamDeckCompatibilityCategory: SteamDeckCompatibilityCategory | null;
  steamDeckCompatibilityItems: SteamDeckCompatibilityItem[] | null;
  protondbTier: string | null;
  protondbConfidence: string | null;
  protondbScore: number | null;
  protondbReportCount: number | null;
  deckPlayabilityUpdatedAt: Date | null;
  deckPlayabilityRaw: Record<string, unknown> | null;
  achievementsUnlocked: number | null;
  achievementsTotal: number | null;
  achievementPercent: number | null;
  completionType: CompletionType;
  backlogSlot: BacklogSlot;
  priorityScore: number;
  rawImportMetadata: Record<string, unknown>;
};

export type CsvPreview = {
  filename: string;
  rowCount: number;
  validCount: number;
  skippedCount: number;
  headers: string[];
  mapping: CsvMapping;
  unknownColumns: string[];
  rows: CsvPreviewRow[];
};

export type QueueCandidate = Pick<
  GameSummary,
  | "id"
  | "title"
  | "backlogSlot"
  | "completionType"
  | "priorityScore"
  | "personalInterest"
  | "estimatedHours"
  | "queueLocked"
  | "queueRank"
> & {
  tags?: string[] | null;
  playtimeMinutes?: number;
  steamReviewScore?: number | null;
  releaseYear?: number | null;
  lastPlayed?: Date | string | null;
  status?: GameStatus;
  currentRotation?: boolean;
  coopRotation?: boolean;
  syncState?: SyncState;
  dateAdded?: Date | string | null;
  parkedForLater?: boolean;
};

export type QueueExplanation = {
  gameId: string;
  rank: number;
  reason: string;
  score: number;
};

export type Warning = {
  code: string;
  title: string;
  detail: string;
  severity: "info" | "warning" | "critical";
};
