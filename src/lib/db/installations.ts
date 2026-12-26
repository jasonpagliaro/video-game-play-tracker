import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";

import { games, steamAccounts, steamAchievements, steamInstallations } from "@/db/schema";
import { isDatabaseConfigured } from "@/lib/env";
import { type AppUser, withSystemDb, withUserDb } from "./client";

type Tx = Parameters<Parameters<typeof withUserDb>[1]>[0];

export function installationDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function parseInstallationSnapshot(body: unknown) {
  if (!body || typeof body !== "object" || !("appIds" in body) || Object.keys(body).length !== 1) return null;
  const ids = body.appIds;
  if (!Array.isArray(ids) || ids.length > 5000 ||
    !ids.every(id => Number.isSafeInteger(id) && id > 0 && id <= 2147483647)) return null;
  return [...new Set<number>(ids)];
}

// Never accept an owner or account ID from the device. A digest grants exactly
// one operation, replacing this account's observation with matched library IDs.
export async function reportInstallations(token: string, ids: number[]) {
  const digest = installationDigest(token);
  return withSystemDb(async tx => {
    const [account] = await tx.select({
      id: steamAccounts.id, userId: steamAccounts.userId, owner: steamAccounts.steamid64,
    }).from(steamInstallations)
      .innerJoin(steamAccounts, eq(steamInstallations.steamAccountId, steamAccounts.id))
      .where(eq(steamInstallations.tokenHash, digest)).for("update", { of: steamInstallations });
    if (!account?.owner) return false;
    const matches = ids.length ? await tx.select({ id: games.steamAppId }).from(games).where(and(
      eq(games.userId, account.userId), eq(games.steamid64Owner, account.owner), inArray(games.steamAppId, ids),
    )) : [];
    await tx.update(steamInstallations).set({
      appIds: matches.map(row => row.id!), scannedAt: new Date(),
    }).where(and(eq(steamInstallations.steamAccountId, account.id), eq(steamInstallations.tokenHash, digest)));
    return true;
  });
}

export async function pairInstallationDevice(user: AppUser, accountId: string, enable: boolean) {
  const token = enable ? randomBytes(32).toString("hex") : null;
  const tokenHash = token && installationDigest(token);
  await withSystemDb(async tx => {
    const [account] = await tx.select({ owner: steamAccounts.steamid64 }).from(steamAccounts)
      .where(and(eq(steamAccounts.id, accountId), eq(steamAccounts.userId, user.id))).for("update");
    if (!account?.owner) throw new Error("Link a Steam account first.");
    if (!enable) {
      await tx.delete(steamInstallations).where(eq(steamInstallations.steamAccountId, accountId));
      return;
    }
    await tx.insert(steamInstallations).values({ steamAccountId: accountId, tokenHash })
      .onConflictDoUpdate({ target: steamInstallations.steamAccountId, set: { tokenHash } });
  });
  return token;
}

function deviceQuery(tx: Tx, userId: string) {
  return tx.select({
    id: steamAccounts.id, owner: steamAccounts.steamid64, name: steamAccounts.displayName,
    scannedAt: steamInstallations.scannedAt, appIds: steamInstallations.appIds, paired: steamInstallations.paired,
  }).from(steamAccounts)
    .leftJoin(steamInstallations, eq(steamAccounts.id, steamInstallations.steamAccountId))
    .where(eq(steamAccounts.userId, userId));
}

export async function installationLookup(tx: Tx, userId: string) {
  const snapshots = new Map<string, { time: Date; apps: Set<number> }>();
  for (const row of await deviceQuery(tx, userId)) {
    if (row.owner && row.scannedAt && row.appIds) {
      snapshots.set(row.owner, { time: row.scannedAt, apps: new Set(row.appIds) });
    }
  }
  return (game: Pick<typeof games.$inferSelect, "steamid64Owner" | "steamAppId" | "installed" | "installOverride">) => {
    const snapshot = game.steamid64Owner ? snapshots.get(game.steamid64Owner) : null;
    const detectedInstalled = snapshot && game.steamAppId ? snapshot.apps.has(game.steamAppId) : null;
    return {
      installed: game.installOverride ?? detectedInstalled ?? game.installed,
      installOverride: game.installOverride,
      detectedInstalled,
      installScannedAt: snapshot?.time ?? null,
    };
  };
}

export async function getSteamCoverage(user: AppUser) {
  if (!isDatabaseConfigured()) return null;
  return withUserDb(user, async tx => {
    const devices = (await deviceQuery(tx, user.id)).filter(row => row.owner).map(row => ({
      id: row.id, name: row.name || "Steam", paired: !!row.paired, scannedAt: row.scannedAt,
      count: row.appIds?.length ?? 0,
    }));
    const [stats] = await tx.select({
      total: sql<number>`count(*)::int`,
      tagged: sql<number>`count(*) filter (where jsonb_array_length(${games.tags}) > 0)::int`,
      reviews: sql<number>`count(${games.steamReviewScore})::int`,
      deck: sql<number>`count(nullif(${games.steamDeckCompatibilityCategory}, 'unknown'))::int`,
      durations: sql<number>`count(${games.mainStoryHours})::int`,
      checked: sql<number>`count(${games.storeAttemptedAt})::int`,
      lastAttempt: sql<string | null>`max(${games.storeAttemptedAt})::text`,
      lastSuccess: sql<string | null>`max(${games.storeEnrichedAt})::text`,
    }).from(games).where(and(eq(games.userId, user.id), sql`${games.steamAppId} is not null`));
    const [progress] = await tx.select({
      achievementChecked: sql<number>`count(*)::int`,
      achievementSynced: sql<number>`count(${steamAchievements.syncedAt})::int`,
      achievementLastSuccess: sql<string | null>`max(${steamAchievements.syncedAt})::text`,
    }).from(steamAchievements).innerJoin(steamAccounts, eq(steamAccounts.id, steamAchievements.steamAccountId))
      .innerJoin(games, and(eq(games.steamAppId, steamAchievements.steamAppId),
        eq(games.steamid64Owner, steamAccounts.steamid64), eq(games.userId, steamAccounts.userId)))
      .where(eq(steamAccounts.userId, user.id));
    return { devices, stats: { ...stats, ...progress } };
  });
}
