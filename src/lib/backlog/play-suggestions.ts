import { formatMinutes } from "./format";
import type { PlayGame } from "./play-library";
import { FORCED_NEXT_RANK } from "./queue";

export type PickDevice = "pc" | "deck" | "mac";
export type SessionMinutes = 15 | 30 | 60 | 120 | null;
export const PICK_INTENTS = ["balanced", "continue", "new", "surprise"] as const;
export type PickIntent = typeof PICK_INTENTS[number];

type Options = {
  intent?: PickIntent;
  seed?: number;
  device: PickDevice;
  minutes: SessionMinutes;
  coop?: boolean;
  bedtime?: boolean;
  discovery?: boolean;
  offset?: number;
  anchorId?: string;
};

const interest = { high: 18, medium: 6, unknown: 0, low: -45 };
export const PICK_COUNT = 3;

function eligible(game: PlayGame, { device, coop, bedtime, discovery, intent }: Options) {
  if (!game.suggestible || (game.coopRotation && !coop)) return false;
  if (device === "deck" && game.deck !== "verified" && game.deck !== "playable") return false;
  if (device === "mac" && game.macSupported !== true) return false;
  if (intent === "new" && !isNew(game)) return false;
  if (intent === "continue" && !canContinue(game)) return false;
  const onBedtime = device === "mac" && game.bedtimeRank != null;
  if (discovery) return device === "mac" && !onBedtime && game.playable && !game.currentRotation && !game.coopRotation;
  if (bedtime) return onBedtime;
  return game.queuePosition != null || game.currentRotation || game.coopRotation || onBedtime;
}

function hasPlayed(game: PlayGame) {
  return game.playtimeMinutes > 0 || game.lastPlayed > 0 || game.bedtimeTried || game.playedOnMac;
}

function isNew(game: PlayGame) {
  return !hasPlayed(game) && !game.resumeNote?.trim() && game.status !== "in_progress";
}

// One launch isn't a save point. A short trial can still appear in Balanced.
function recentPlay(game: PlayGame) {
  return game.playedRecently && game.playtimeMinutes >= 10;
}

function canContinue(game: PlayGame) {
  return game.status === "in_progress" || !!game.resumeNote?.trim() || game.bedtimeTried ||
    recentPlay(game) || ((game.currentRotation || game.coopRotation) && game.playtimeMinutes >= 10);
}

function sessionFit(game: PlayGame, { minutes }: Options) {
  const brief = minutes === 15 || minutes === 30;
  const fresh = isNew(game);
  // An idle game can register time without an active session. Keep it in
  // Continue when eligible, but don't assume the player was recently engaged.
  const recent = recentPlay(game) && !game.idler;
  const note = !!game.resumeNote?.trim();
  // A short *total* is evidence of a possible finish, never a required session
  // length. A longer or unknown total has no effect on the new-start bonus.
  const shortTotal = minutes != null && game.finishHours != null && Math.ceil(game.finishHours * 60) <= minutes;
  const start = fresh && minutes && minutes >= 60 ? (minutes === 120 ? 22 : 16) : 0;
  const finish = shortTotal ? (minutes === 120 ? 8 : 20) : 0;
  const resume = note ? (brief ? 32 : 18) : recent ? (brief ? 28 : 12) : 0;
  // Convenient saving helps, but says nothing about how fast a player can
  // get back into a game. Treat it as a tie-breaker, not proof of a short loop.
  const save = game.saveAnytime && brief ? (minutes === 15 ? 6 : 4) : 0;
  // Count the strongest reason once. A short, unplayed game should not earn
  // two bonuses for both starting and finishing during a longer session.
  const points = Math.max(start, finish, resume, save);
  return { points, fresh, recent, note, shortTotal: shortTotal && finish === points, quickSave: save > 0 && save === points };
}

function rank(game: PlayGame, options: Options) {
  const { device, minutes, bedtime } = options;
  const fit = sessionFit(game, options);
  const forced = !bedtime && game.queuePosition === 1 && game.queueRank === FORCED_NEXT_RANK;
  const onBedtime = device === "mac" && game.bedtimeRank != null;
  const position = onBedtime ? game.bedtimeRank : game.queuePosition;
  const nearFront = position == null ? 0 : 30 / (1 + (position - 1) / 10);
  const active = game.currentRotation || game.coopRotation;
  // A PC install by itself doesn't mean a headset is ready.
  const ready = device === "pc" && game.installed && !game.vrOnly;
  let score = nearFront + interest[game.personalInterest] + fit.points - Math.min(3, game.skipCount) * 10;
  // Keep old rotations available, but don't award a quick-resume bonus after
  // six months away without a resume note. Personal interest still counts.
  const coldStart = game.longBreak && !fit.note && minutes != null && minutes <= 30;
  if (!coldStart) {
    if (active) score += game.longBreak ? 4 : 8;
    if (game.status === "in_progress") score += 4;
  }
  if (ready) score += minutes === 15 ? 25 : minutes === 30 ? 16 : 10;
  if (device === "deck" && game.deck === "verified") score += 8;
  if (onBedtime) score += game.bedtimeTried ? 10 : 20;
  if (device === "mac" && game.playedOnMac) score += 14;
  return { game, forced, score, position, fit };
}

type Match = ReturnType<typeof rank>;

function explain({ game, forced, fit, position }: Match, { device, minutes }: Options) {
  if (forced) return "You put this first with Play next.";
  if (fit.note) return "Your resume note gives you a place to pick up.";
  if (fit.quickSave) return game.longBreak && game.lastSession
    ? `Save Anytime listed. Last played ${game.lastSession}.` : "Steam lists Save Anytime for easier stopping.";
  if (fit.recent) return `Played in the last month. ${formatMinutes(game.playtimeMinutes)} total.`;
  if (game.bedtimeTried) return "You’ve tried this before in Bedtime.";
  if (game.idler && recentPlay(game)) return "Idle game. Recent activity may include background time.";
  if (fit.shortTotal) return "The estimated total is within your time budget.";
  if (fit.fresh) {
    if (minutes && minutes >= 60) return "No recorded play. A longer session leaves room to get started.";
    if (device === "pc" && game.installed && !game.vrOnly) return "Already installed for a first try.";
    return position && position <= 10 ? "Near the front of your list and still unplayed." : "No recorded play yet.";
  }
  const last = game.lastSession ? `Last played ${game.lastSession}.` :
    game.playtimeMinutes ? `${formatMinutes(game.playtimeMinutes)} logged.` : "No play date recorded.";
  if (game.currentRotation || game.coopRotation) return `In your rotation. ${last}`;
  if (game.status === "in_progress") return `Marked In Progress. ${last}`;
  if (game.playtimeMinutes > 0 && game.playtimeMinutes < 10) return `Only ${formatMinutes(game.playtimeMinutes)} recorded. ${game.lastSession ? last : ""}`.trim();
  if (position && position <= 10) return `Near the front of your list. ${last}`;
  return last;
}

// Offer a different kind of pick only among close contenders. Keep the winner
// and never trade away the sole return or unplayed title for another one.
function balance(matches: Match[]) {
  const top = matches.slice(0, PICK_COUNT);
  const third = top[2];
  if (!third) return;
  for (const test of [canContinue, isNew]) {
    if (top.some(m => test(m.game))) continue;
    const other = test === isNew ? canContinue : isNew;
    if (other(third.game) && !top.slice(0, 2).some(m => other(m.game))) continue;
    const alternative = matches.slice(PICK_COUNT, 2 * PICK_COUNT).find(m =>
      m.score >= third.score - 5 && !m.game.skipCount && m.game.personalInterest !== "low" && test(m.game));
    if (alternative) {
      matches.splice(2, 0, ...matches.splice(matches.indexOf(alternative), 1));
      return;
    }
  }
}

// Shuffle within four pages of similarly ranked results. A tab-local seed
// keeps paging and Back to picks stable. An eligible pin always stays first.
function shuffle(matches: Match[], seed: number) {
  let state = seed >>> 0;
  const size = 4 * PICK_COUNT;
  for (let start = matches[0]?.forced ? 1 : 0; start < matches.length; start += size) {
    for (let i = Math.min(matches.length, start + size) - 1; i > start; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = start + Math.floor((state / 2 ** 32) * (i - start + 1));
      [matches[i], matches[j]] = [matches[j], matches[i]];
    }
  }
}

export function suggestGames(items: PlayGame[], options: Options) {
  const matches = items.filter(game => eligible(game, options)).map(game => rank(game, options))
    .sort((a, b) => Number(b.forced) - Number(a.forced) || b.score - a.score ||
      (a.position ?? Infinity) - (b.position ?? Infinity) ||
      b.game.lastPlayed - a.game.lastPlayed || a.game.id.localeCompare(b.game.id));
  const intent = options.intent ?? "balanced";
  if (intent === "balanced") balance(matches);
  if (intent === "surprise") shuffle(matches, options.seed ?? 0);
  // Resolve the visitor's place against today's eligible list, never cached games.
  const anchor = options.anchorId ? matches.findIndex(({ game }) => game.id === options.anchorId) : -1;
  const index = anchor >= 0 ? anchor : Math.min(options.offset ?? 0, matches.length - 1);
  const offset = Math.max(0, Math.floor(index / PICK_COUNT) * PICK_COUNT);
  const picks = matches.slice(offset, offset + PICK_COUNT).map((match, i) => {
    const label = intent !== "balanced" || offset ? null : i === 0 ? "Best match" :
      match.fit.fresh ? "Something new" : canContinue(match.game) ? "Continue" : null;
    const { game, forced, score, position } = match;
    return { game, forced, score, position, label, reason: explain(match, options) };
  });
  return { picks, total: matches.length, offset };
}
