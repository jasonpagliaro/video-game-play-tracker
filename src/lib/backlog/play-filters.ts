import type { PlayGame } from "./play-library";

export type PlayFilters = {
  installed: boolean;
  coop: boolean;
  deck: "any" | "verified" | "playable";
  hours: number | null;
};

export const EMPTY_FILTERS: PlayFilters = {
  installed: false,
  coop: false,
  deck: "any",
  hours: null,
};

// Match explicit co-op labels. Multiplayer, split screen and Remote Play
// Together can all describe purely competitive games.
const COOP_TAG = /^(?:(?:online|local|lan|couch|(?:shared\/)?split screen) )?co ?op(?:erative| campaign)?$/i;

export function supportsCoop(tags?: string[] | null): boolean {
  return tags?.some((tag) => COOP_TAG.test(tag.trim().replace(/[\s-]+/g, " "))) ?? false;
}

export function matchesPlayFilters(game: PlayGame, filters: PlayFilters): boolean {
  if (filters.installed && !game.installed) return false;
  if (filters.coop && !game.supportsCoop) return false;
  if (filters.deck === "verified" && game.deck !== "verified") return false;
  if (filters.deck === "playable" && game.deck !== "verified" && game.deck !== "playable") return false;
  return filters.hours === null || (game.finishHours !== null && game.finishHours <= filters.hours);
}
