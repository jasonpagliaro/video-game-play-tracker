type Dependency = { id: string; deferUntilGameId?: string | null };

// Keep this guard on the server as well as in the picker. The transaction
// serializes decisions across tabs, so two opposite requests cannot both win.
export function blockedPrerequisites(games: Dependency[], id: string) {
  const waiting = new Map<string, string[]>();
  for (const game of games) {
    const key = game.deferUntilGameId;
    if (!key) continue;
    const children = waiting.get(key) ?? [];
    children.push(game.id);
    waiting.set(key, children);
  }
  const blocked = new Set([id]);
  for (const key of blocked) {
    for (const child of waiting.get(key) ?? []) blocked.add(child);
  }
  return blocked;
}

export function nextSaturday(now: Date, timeZone: string) {
  // Use the player's calendar, including a possible DST change before Saturday.
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
  });
  function localTime(date: Date) {
    const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, Number(part.value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  }
  const date = new Date(localTime(now));
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + (6 - date.getUTCDay() || 7));
  let instant = date.getTime();
  for (let i = 0; i < 3; i++) instant += date.getTime() - localTime(new Date(instant));
  return new Date(instant);
}
