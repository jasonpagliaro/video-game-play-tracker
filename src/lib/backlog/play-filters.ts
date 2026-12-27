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

// Keep the narrowest explicit setup evidence. Optional VR is not a requirement,
// and a local tag alone doesn't prove that online play is impossible.
export function pickerSetup(tags?: string[] | null) {
  const listed = tags?.map(tag => tag.trim().replace(/[\s-]+/g, " ").toLowerCase()) ?? [];
  const coopAccess: "online" | "local" | null = listed.some(tag => /^online co ?op$/.test(tag)) ? "online" :
    listed.some(tag => /^(local|couch|shared\/split screen|split screen) co ?op$/.test(tag)) ? "local" : null;
  return {
    vrOnly: listed.includes("vr only"),
    saveAnytime: listed.includes("save anytime"),
    idler: listed.includes("idler") || listed.includes("idle"),
    coopAccess,
  };
}

export function matchesPlayFilters(game: PlayGame, filters: PlayFilters): boolean {
  if (filters.installed && !game.installed) return false;
  if (filters.coop && !game.supportsCoop) return false;
  if (filters.deck === "verified" && game.deck !== "verified") return false;
  if (filters.deck === "playable" && game.deck !== "verified" && game.deck !== "playable") return false;
  return filters.hours === null || (game.finishHours !== null && game.finishHours <= filters.hours);
}
