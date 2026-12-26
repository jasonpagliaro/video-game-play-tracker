import { formatMinutes } from "./format";
import type { PlayGame } from "./play-library";
import { FORCED_NEXT_RANK } from "./queue";

export type PickDevice = "pc" | "deck" | "mac";
export type SessionMinutes = 15 | 30 | 60 | 120 | null;
type Options = {
  device: PickDevice;
  minutes: SessionMinutes;
  coop?: boolean;
  bedtime?: boolean;
  discovery?: boolean;
  offset?: number;
  anchorId?: string;
};

const interest = { high: 36, medium: 8, unknown: 0, low: -45 };
export const PICK_COUNT = 3;

function eligible(game: PlayGame, { device, coop, bedtime, discovery }: Options) {
  if (!game.suggestible || (game.coopRotation && !coop)) return false;
  if (device === "deck" && game.deck !== "verified" && game.deck !== "playable") return false;
  if (device === "mac" && game.macSupported !== true) return false;
  const onBedtime = device === "mac" && game.bedtimeRank != null;
  if (discovery) return device === "mac" && !onBedtime && game.playable && !game.currentRotation && !game.coopRotation;
  if (bedtime) return onBedtime;
  return game.queuePosition != null || game.currentRotation || game.coopRotation || onBedtime;
}

function hasPlayed(game: PlayGame) {
  return game.playtimeMinutes > 0 || game.lastPlayed > 0 || game.bedtimeTried || game.playedOnMac;
}

// Total length is a hint about starting a game. Steam's lifetime playtime
// can't tell us how long a session lasts or how much story is left.
function sessionFit(game: PlayGame, { minutes, device }: Options) {
  const continuing = game.currentRotation || game.coopRotation || game.status === "in_progress";
  const played = hasPlayed(game);
  const brief = minutes != null && minutes <= 30;
  const total = game.finishHours != null ? Math.ceil(game.finishHours * 60) : null;
  if (game.resumeNote?.trim()) {
    return { points: brief ? 36 : 16, why: "Your resume note gives you a place to pick up." };
  }
  if (game.playedRecently && brief) {
    return { points: 30, why: "You played this in the last month, so it may be easy to jump back in." };
  }
  if (continuing) {
    return { points: brief ? 30 : 14, why: played
      ? game.playtimeMinutes ? `You’ve put in ${formatMinutes(game.playtimeMinutes)}. Continue from there.` : "Continue a game you’ve already started."
      : "You already chose this one and haven’t logged any time yet." };
  }
  if (minutes && total && total <= minutes) {
    return { points: 36, why: "The estimated total fits your time budget." };
  }
  if (brief && played) {
    return { points: 16, why: game.playtimeMinutes
      ? `You’ve logged ${formatMinutes(game.playtimeMinutes)} here. A familiar game could suit a short break.`
      : "You’ve tried this before, so a short return may be easier." };
  }
  if (minutes && total && total <= minutes * 4) {
    return { points: 13, why: "A shorter game you could try over a few sessions." };
  }
  if (!played && minutes && minutes >= 60) {
    return { points: minutes === 120 ? 24 : 12, why: "A longer session gives you room to learn a new game." };
  }
  if (device === "pc" && game.installed && brief) return { points: 0, why: "Already installed, so you can spend your break playing." };
  if (played) return { points: 0, why: "You’ve played this before and kept it on your list." };
  if (game.personalInterest === "high") return { points: 0, why: "You marked this as high interest and haven’t tried it yet." };
  return {
    points: brief ? -10 : 0,
    why: game.queuePosition && game.queuePosition <= 10 ? "It’s near the front of your queue and still unplayed."
      : brief ? "Try the opening. There’s no reliable session estimate yet." : "You haven’t tried this one yet.",
  };
}

function rank(game: PlayGame, options: Options) {
  const { device, minutes, bedtime } = options;
  const fit = sessionFit(game, options);
  const forced = !bedtime && game.queuePosition === 1 && game.queueRank === FORCED_NEXT_RANK;
  const onBedtime = device === "mac" && game.bedtimeRank != null;
  const position = onBedtime ? game.bedtimeRank : game.queuePosition;
  // A bounded boost keeps the front of the list important without making
  // a great match deep in a long queue impossible to find.
  const nearFront = position == null ? 0 : 30 / (1 + (position - 1) / 10);
  let score = nearFront + interest[game.personalInterest] + fit.points - Math.min(3, game.skipCount) * 10;
  if (game.currentRotation || game.coopRotation) score += 16;
  if (device === "pc" && game.installed) score += minutes === 15 ? 45 : minutes === 30 ? 32 : 18;
  if (device === "deck" && game.deck === "verified") score += 12;
  if (onBedtime) score += game.bedtimeTried ? 15 : 36;
  if (device === "mac" && game.playedOnMac) score += 6;
  return { game, forced, score, position, reason: fit.why };
}

// The caller passes the entire filtered view before pagination. Sort only
// newly allocated candidates, never the board or its saved ranks.
export function suggestGames(items: PlayGame[], options: Options) {
  const matches = items.filter(game => eligible(game, options)).map(game => rank(game, options))
    .sort((a, b) => Number(b.forced) - Number(a.forced) || b.score - a.score ||
      (a.position ?? Infinity) - (b.position ?? Infinity) ||
      b.game.lastPlayed - a.game.lastPlayed || a.game.id.localeCompare(b.game.id));
  // Give a new game a chance alongside familiar ones. For short sessions
  // require a short estimate. Do this before slicing so
  // the same game never appears twice when paging through the list.
  const fresh = matches.findIndex(({ game }) =>
    !hasPlayed(game) && !game.resumeNote && game.status !== "in_progress" &&
    !game.skipCount && game.personalInterest !== "low" &&
    (!options.minutes || options.minutes >= 60 ||
      (game.finishHours != null && game.finishHours * 60 <= options.minutes)));
  if (fresh >= PICK_COUNT) matches.splice(PICK_COUNT - 1, 0, ...matches.splice(fresh, 1));
  // Resolve the visitor's place against today's eligible list, never cached games.
  const anchor = options.anchorId ? matches.findIndex(({ game }) => game.id === options.anchorId) : -1;
  const index = anchor >= 0 ? anchor : Math.min(options.offset ?? 0, matches.length - 1);
  const offset = Math.max(0, Math.floor(index / PICK_COUNT) * PICK_COUNT);
  return { picks: matches.slice(offset, offset + PICK_COUNT), total: matches.length, offset };
}
