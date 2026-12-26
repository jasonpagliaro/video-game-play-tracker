import type { GameSummary } from "./types";

export const reviewLabels = {
  missing: "Missing from latest Steam sync",
  rotation: "Active with Not Started status",
  install: "Manual install differs from PC scan",
  played: "Steam playtime with Not Started status",
};

export type ReviewReason = keyof typeof reviewLabels;

// These are observations. A player may have deliberately restarted a game,
// kept an override or left a game in the queue while it is unavailable.
export function reviewReasons(game: GameSummary): ReviewReason[] {
  const reasons: ReviewReason[] = [];
  if (game.syncState === "missing_from_latest_sync") reasons.push("missing");
  if ((game.currentRotation || game.coopRotation) && game.status === "not_started") reasons.push("rotation");
  if (game.installOverride != null && game.detectedInstalled != null &&
      game.installOverride !== game.detectedInstalled) reasons.push("install");
  if (game.steamAppId && game.playtimeMinutes > 0 && game.status === "not_started") reasons.push("played");
  return reasons;
}
