import type { GameStatus, SyncState } from "@/lib/backlog/constants";
import type { SteamLibraryGame } from "@/lib/steam/library";

const RECENT_WINDOW_MS = 7 * 86_400_000;
const MIN_EXTRA_MINUTES = 10;

type PreviousSteamGame = {
  steamid64Owner: string | null;
  syncState: SyncState;
  lastSeenInSyncAt: Date | null;
  lastPlayed: Date | null;
  playtimeMinutes: number;
  status: GameStatus;
  currentRotation: boolean;
  coopRotation: boolean;
  parkedForLater: boolean;
  rotationSkipUntil: Date | null;
  deferUntilGameId?: string | null;
};

// Compare consecutive Steam observations. A CSV, a different account, or a first
// sync establishes the baseline and must never turn historic hours into prompts.
export function hasFreshSteamActivity(
  previous: PreviousSteamGame | undefined,
  incoming: Pick<SteamLibraryGame, "steamid64Owner" | "lastPlayed" | "playtimeMinutes">,
  now: Date,
) {
  if (!previous?.lastSeenInSyncAt || previous.syncState !== "synced" ||
    previous.steamid64Owner !== incoming.steamid64Owner ||
    previous.currentRotation || previous.coopRotation || previous.parkedForLater || previous.deferUntilGameId ||
    (previous.rotationSkipUntil && previous.rotationSkipUntil > now) ||
    !["installed", "not_started", "in_progress"].includes(previous.status)) return false;

  const cutoff = now.getTime() - RECENT_WINDOW_MS;
  if (incoming.lastPlayed) {
    const played = incoming.lastPlayed.getTime();
    if (played < cutoff || played > now.getTime()) return false;
    if (played > (previous.lastPlayed?.getTime() ?? 0) && played >= previous.lastSeenInSyncAt.getTime()) {
      return true;
    }
  }
  // Steam may report minutes before the session timestamp or omit it entirely.
  return previous.lastSeenInSyncAt.getTime() >= cutoff &&
    incoming.playtimeMinutes - previous.playtimeMinutes >= MIN_EXTRA_MINUTES;
}
