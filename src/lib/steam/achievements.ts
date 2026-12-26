import { getSteamApiKey } from "@/lib/env";
import { isRecord } from "./metadata";

export const ACHIEVEMENT_BATCH_SIZE = 12;
const CONCURRENCY = 3;
const BATCH_MS = 6000;
const REQUEST_MS = 2500;

export type AchievementResult =
  | { state: "ok"; unlocked: number; total: number }
  | { state: "private" | "unavailable" | "retry" };

const retry: AchievementResult = { state: "retry" };

function readResult(body: unknown, status: number, steamid64: string, appId: number): AchievementResult {
  if (!isRecord(body) || !isRecord(body.playerstats)) return retry;
  const stats = body.playerstats;
  if (stats.steamID !== undefined && stats.steamID !== steamid64) return retry;
  if (stats.appid !== undefined && String(stats.appid) !== String(appId)) return retry;

  // Steam can return an error payload without a player ID. Never interpret
  // a generic 403 (for example a revoked key) as evidence of profile privacy.
  if (stats.success === false && typeof stats.error === "string") {
    if (/profile is (?:not public|private)|game details are private/i.test(stats.error)) return { state: "private" };
    if (/has no (?:stats|achievements)/i.test(stats.error)) return { state: "unavailable" };
  }
  const rows = stats.achievements;
  if (status !== 200 || stats.success !== true || stats.error || stats.steamID !== steamid64 ||
      !Array.isArray(rows) || (stats.achievement_count !== undefined && stats.achievement_count !== rows.length)) return retry;
  if (!rows.length) return { state: "unavailable" };

  // Reject the whole list if even one entry is ambiguous. Only aggregate
  // counts leave this function, never achievement names or Steam error text.
  const names = new Set<string>();
  let unlocked = 0;
  for (const row of rows) {
    if (!isRecord(row) || typeof row.apiname !== "string" || !row.apiname.trim() ||
        names.has(row.apiname.trim()) || (row.achieved !== 0 && row.achieved !== 1)) return retry;
    names.add(row.apiname.trim());
    unlocked += row.achieved;
  }
  return { state: "ok", unlocked, total: rows.length };
}

export async function fetchAchievements(steamid64: string, appIds: number[]): Promise<Map<number, AchievementResult>> {
  const results = new Map<number, AchievementResult>();
  const key = getSteamApiKey();
  if (!key || !/^\d{17}$/.test(steamid64)) return results;
  const ids = [...new Set(appIds.filter(id => Number.isInteger(id) && id > 0 && id <= 0xffffffff))]
    .slice(0, ACHIEVEMENT_BATCH_SIZE);
  const deadline = Date.now() + BATCH_MS;

  // Start only one wave at a time. Stop on account-wide or service errors.
  // Omitted IDs did not consume a request and should stay eligible next time.
  for (let i = 0; i < ids.length; i += CONCURRENCY) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    let stop = false;
    const wave = ids.slice(i, i + CONCURRENCY);
    await Promise.all(wave.map(async appId => {
      const url = new URL("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/");
      url.search = new URLSearchParams({ key, steamid: steamid64, appid: String(appId), format: "json" }).toString();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(REQUEST_MS, remaining));
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal, redirect: "error" });
        if ([401, 403, 429].includes(response.status) || response.status >= 500) stop = true;
        const result = response.status === 429 || response.status >= 500 ? retry :
          readResult(await response.json(), response.status, steamid64, appId);
        if (result.state === "private") stop = true;
        results.set(appId, result);
      } catch {
        results.set(appId, retry);
      } finally {
        clearTimeout(timer);
      }
    }));
    if (stop || wave.every(id => results.get(id)?.state === "retry")) break;
  }
  return results;
}
