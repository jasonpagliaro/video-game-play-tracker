import type { Game } from "@/lib/backlog/types";
import { ACHIEVEMENT_BATCH_SIZE } from "./achievements";

type Candidate = {
  appId: number;
  current: boolean;
  minutes: number;
  lastPlayed: Date | null;
  rank: number | null;
  previousMinutes: number | null;
  previousPlayed: Date | null;
  attemptedAt: Date | null;
  state: Game["achievementState"];
};

const hour = 3600000;
const day = 24 * hour;

export function planAchievements<T extends Candidate>(games: T[], now: Date) {
  const active: T[] = [];
  const unchecked: T[] = [];
  const due: T[] = [];
  for (const game of games) {
    const changed = game.attemptedAt && (game.minutes > (game.previousMinutes ?? 0) ||
      (game.lastPlayed?.getTime() ?? 0) > (game.previousPlayed?.getTime() ?? 0));
    const wait = changed ? 0 : game.state === "unavailable" ? 90 * day :
      game.current || game.state !== "ok" ? 20 * hour : 30 * day;
    if (game.attemptedAt && now.getTime() - game.attemptedAt.getTime() < wait) continue;
    if (game.current || changed) active.push(game);
    else if (game.attemptedAt) due.push(game);
    else unchecked.push(game);
  }

  const recency = (a: T, b: T) => (b.lastPlayed?.getTime() ?? 0) - (a.lastPlayed?.getTime() ?? 0) ||
    (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.appId - b.appId;
  const oldest = (a: T, b: T) => (a.attemptedAt?.getTime() ?? 0) - (b.attemptedAt?.getTime() ?? 0);
  active.sort((a, b) => Number(b.current) - Number(a.current) || oldest(a, b) || recency(a, b));
  unchecked.sort((a, b) => Number(b.minutes > 0) - Number(a.minutes > 0) || recency(a, b));
  due.sort((a, b) => oldest(a, b) || recency(a, b));
  // Reserve half the slots for backfill even when many games are active.
  const top = active.splice(0, ACHIEVEMENT_BATCH_SIZE / 2);
  // Give retries a turn before the first pass through a large library finishes.
  const revisits = due.splice(0, 2);
  return [...top, ...revisits, ...unchecked, ...due, ...active].slice(0, ACHIEVEMENT_BATCH_SIZE);
}

type Imported = Pick<Game, "achievementsUnlocked" | "achievementsTotal" | "achievementPercent">;

export function coversImport(game: Imported, unlocked: number, total: number) {
  if (game.achievementsUnlocked != null && unlocked < game.achievementsUnlocked) return false;
  if (game.achievementsTotal != null && total < game.achievementsTotal) return false;
  // New achievements can legitimately lower a percentage even with more unlocks.
  return game.achievementsUnlocked != null || Math.round(unlocked * 100 / total) >= (game.achievementPercent ?? 0);
}
