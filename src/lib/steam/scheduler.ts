import {
  applySteamLibraryImport,
  getDueSteamAutoRefreshAccounts,
  getSteamEnrichmentPlan,
  recordSteamAutoRefreshFailure,
  SteamRefreshSuperseded,
  type DueSteamAutoRefreshAccount,
} from "@/lib/db/repository";
import type { AppUser } from "@/lib/db/client";
import { refreshLibraryAchievements } from "@/lib/db/achievements";
import { isDatabaseConfigured, getSteamApiKey } from "@/lib/env";
import { fetchSteamLibraryPreview } from "@/lib/steam/client";

export type ScheduledSteamRefreshItem = {
  steamAccountId: string;
  steamid64: string;
  displayName: string | null;
  ok: boolean;
  addedCount?: number;
  updatedCount?: number;
  missingCount?: number;
  queuedCount?: number;
  achievements?: { checked: number; synced: number };
  error?: string;
};

export type ScheduledSteamRefreshResult = {
  ok: boolean;
  checkedCount: number;
  dueCount: number;
  refreshedCount: number;
  failedCount: number;
  skippedReason: string | null;
  results: ScheduledSteamRefreshItem[];
};

export async function runScheduledSteamRefresh({
  now = new Date(),
  limit = 5,
  user,
  manual = false,
}: {
  now?: Date;
  limit?: number;
  user?: AppUser;
  manual?: boolean;
} = {}): Promise<ScheduledSteamRefreshResult> {
  if (!isDatabaseConfigured()) return emptyResult("DATABASE_URL is not configured.");
  if (!getSteamApiKey()) return emptyResult("STEAM_API_KEY is not configured.");

  const { checkedCount, dueAccounts } = await getDueSteamAutoRefreshAccounts({ now, limit, user, manual });
  const results: ScheduledSteamRefreshItem[] = [];

  for (const account of dueAccounts) {
    const result = await refreshOneAccount(account, !!user && manual);
    if (result) results.push(result);
  }

  const failedCount = results.filter((result) => !result.ok).length;
  return {
    ok: failedCount === 0,
    checkedCount,
    dueCount: dueAccounts.length,
    refreshedCount: results.length - failedCount,
    failedCount,
    skippedReason: null,
    results,
  };
}

async function refreshOneAccount(account: DueSteamAutoRefreshAccount, manual: boolean): Promise<ScheduledSteamRefreshItem | null> {
  try {
    const library = await fetchSteamLibraryPreview(account.steamid64, {
      sampleLimit: 0,
      ...await getSteamEnrichmentPlan(account.user),
    });
    const result = await applySteamLibraryImport({
      user: account.user,
      library,
      decision: account.autoQueueNewImports ? "queue" : "review",
      refresh: { account, manual },
    });

    return {
      steamAccountId: account.steamAccountId,
      steamid64: account.steamid64,
      displayName: account.displayName,
      ok: true,
      addedCount: result.addedCount,
      updatedCount: result.updatedCount,
      missingCount: result.missingCount,
      queuedCount: result.queuedCount,
      achievements: await refreshLibraryAchievements(account.user, result.syncRunId),
    };
  } catch (error) {
    if (error instanceof SteamRefreshSuperseded) return null;
    const message = error instanceof Error ? error.message : "Steam refresh failed.";
    await recordSteamAutoRefreshFailure({
      user: account.user,
      steamAccountId: account.steamAccountId,
      errorMessage: message,
    });

    return {
      steamAccountId: account.steamAccountId,
      steamid64: account.steamid64,
      displayName: account.displayName,
      ok: false,
      error: message,
    };
  }
}

function emptyResult(skippedReason: string): ScheduledSteamRefreshResult {
  return {
    ok: false,
    checkedCount: 0,
    dueCount: 0,
    refreshedCount: 0,
    failedCount: 0,
    skippedReason,
    results: [],
  };
}
