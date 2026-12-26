"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { formatFinishHours } from "@/lib/backlog/playtime-metrics";
import { ArrowLeftRight, ArrowRight, Bookmark, Download, LoaderCircle, Play, Plus, Table2, Users, ChevronDown, Moon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { BedtimeEdit } from "@/lib/backlog/bedtime";
import { searchDashboardGames } from "@/lib/backlog/dashboard-search";
import { getPlayLists, previewMove, type PlayGame, type PlayLibrary } from "@/lib/backlog/play-library";
import { EMPTY_FILTERS, matchesPlayFilters, type PlayFilters } from "@/lib/backlog/play-filters";
import { isQueueCommand } from "@/lib/backlog/queue";
import { getSteamInstallUrl, getSteamLaunchUrl } from "@/lib/steam/assets";
import { cn } from "@/lib/utils";
import {
  autoSaveGameFieldAction, bedtimeAction, boardBatchAction, queueCommandFeedbackAction, rotationCommandFeedbackAction,
} from "@/server/actions/game-actions";
import { DashboardGameSearch } from "./dashboard-game-search";
import { QueueJump, tabs, useBoardNavigation, type Tab } from "./board-navigation";
import { AppliedFilters, FilterMenu, usePlayFilters } from "./play-filters";
import { MoreActions, RowActions, type Controls, type GameDialog } from "./game-controls";
import { ActionDialog } from "./game-dialog";
import { GameIdentityBanner } from "./game-identity-banner";
import { GamePicker } from "./game-picker";
import { QueueDragHandle } from "./queue-drag-handle";
import { QueueCheck, QueueToolbar, useQueueSelection } from "./queue-selection";

const BedtimeQueue = dynamic(() => import("./bedtime-queue").then(mod => mod.BedtimeView));

export function PlayBoard({ library, sync, queuePage = false, bedtime = false, sessionKey = "board:local" }: {
  library: PlayLibrary;
  sessionKey?: string;
  sync?: ReactNode;
  queuePage?: boolean;
  bedtime?: boolean;
}) {
  const [items, move] = useOptimistic(library.items, previewMove);
  const [busy, startTransition] = useTransition();
  const [tab, setTab] = useState<Tab>("queue");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<GameDialog | null>(null);
  const pageSize = queuePage ? 25 : library.windowSize;
  const [limit, setLimit] = useState(pageSize);
  const [returnId, setReturnId] = useState<string>();
  const { filters, chips, update, queueHref, homeHref, tableHref, bedtimeHref, rotationHref } = usePlayFilters();
  const filtered = chips.length > 0;
  const lists = getPlayLists(items);
  const { active, movable } = lists;
  const full = active.length >= library.cap;
  const searching = !!query.trim();
  // Resolve positions and the rotation from the full board. Only narrow what
  // is shown, before pagination, including matches deep in the queue.
  const narrow = (games: PlayGame[]) => filtered ? games.filter(game => matchesPlayFilters(game, filters)) : games;
  const matches = searching ? searchDashboardGames(items, query, { limit: items.length }) : items;
  const results = narrow(searching ? matches : lists[tab]);
  const visible = results.slice(0, limit);
  const { ref, onClickCapture, jump } = useBoardNavigation({
    sessionKey, href: bedtime ? bedtimeHref : queuePage ? queueHref : homeHref,
    tab, query, limit, results, expand: setLimit,
    restore(view) {
      setTab(view.tab);
      setReturnId(view.pickerId);
      setQuery(view.query);
      setLimit(Math.min(view.limit, Math.max(items.length, pageSize)));
    },
  });
  const reorderable = !filtered && !searching && tab === "queue" &&
    (!queuePage || visible.filter((game) => !game.queueLocked).length > 1);

  function onBedtime(edit: BedtimeEdit): Promise<boolean> {
    const game = items.find(g => g.id === edit.gameId);
    if (busy || !game) return Promise.resolve(false);
    const target = edit.targetGameId && items.find(g => g.id === edit.targetGameId);
    return new Promise(resolve => startTransition(async () => {
      try {
        const result = await bedtimeAction({
          ...edit, expectedRank: game.bedtimeRank,
          ...(target && { expectedTargetRank: target.bedtimeRank }),
          ...(edit.command === "tried" && { previousTried: game.bedtimeTried }),
          ...(edit.command === "impression" && { previousImpression: game.bedtimeImpression }),
        });
        if (!result.ok) toast.error(result.message);
        resolve(result.ok);
      } catch {
        toast.error("Couldn't confirm the Bedtime change. Refresh and try again.");
        resolve(false);
      }
    }));
  }

  const controls: Controls = {
    busy, full, filtered: filtered || tab === "review", skipDays: library.skipDays, show: setDialog,
    addBedtime: game => void onBedtime({ gameId: game.id, command: "add" }),
    first: movable[0]?.id, last: movable.at(-1)?.id,
    bulk(games, command, days) {
      if (busy) return;
      startTransition(async () => {
        try {
          await boardBatchAction({
            command, days, selected: games.map((g) => ({
              id: g.id, rank: g.queueRank, status: g.status, locked: g.queueLocked, skipUntil: g.skipUntil,
              ...(g.deferUntilGameId && { deferUntilGameId: g.deferUntilGameId }),
            })),
          });
        } catch {
          toast.error("Couldn't confirm the group change. Refresh to check your queue.");
        }
      });
    },
    run(game, command, options = {}) {
      if (busy) return;
      setDialog(null);
      startTransition(async () => {
        try {
          if (command === "installed" || command === "detect") {
            const result = await autoSaveGameFieldAction({ gameId: game.id, field: "installed", value: command === "detect" ? null : !game.installed, nextStatus: options.nextStatus });
            if (!result.ok) toast.error(result.message);
            else if (command === "detect") toast.success("Using PC detection");
            else toast.success(game.installed ? "Marked uninstalled" : "Marked installed");
            return;
          }
          const form = new FormData();
          form.set("gameId", game.id);
          form.set("command", command);
          form.set("expectedRank", game.queueRank?.toString() ?? "");
          form.set("expectedStatus", game.status);
          form.set("expectedActive", String(game.currentRotation));
          form.set("expectedCoop", String(game.coopRotation));
          form.set("expectedSkipUntil", game.skipUntil?.toString() ?? "");
          form.set("expectedDependency", game.deferUntilGameId ?? "");
          form.set("expectedSkipCount", String(game.skipCount));
          if (bedtime || (options.fromPicker && game.bedtimeRank != null)) {
            form.set("expectedBedtimeRank", String(game.bedtimeRank));
          }
          if (command === "weekend") form.set("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone);
          for (const [key, value] of Object.entries(options)) {
            if (value != null) form.set(key, String(value));
          }
          if (options.targetGameId) {
            const target = movable.find((item) => item.id === options.targetGameId);
            if (!target || target.queueRank == null) return;
            form.set("expectedTargetRank", String(target.queueRank));
          }
          if (isQueueCommand(command)) {
            if (command === "move_before" || command === "move_after") {
              move({ gameId: game.id, command, targetGameId: options.targetGameId });
            } else if (command === "promote" || command === "demote" || command === "move_to_top" || command === "move_to_bottom") {
              move({ gameId: game.id, command });
            }
            form.set("availableOnly", "true");
            await queueCommandFeedbackAction(form);
          } else {
            await rotationCommandFeedbackAction(form);
          }
        } catch {
          toast.error("Couldn’t confirm that change. Refresh to check your library.");
        }
      });
    },
  };

  const selection = useQueueSelection(!bedtime && !searching && (tab === "queue" || tab === "later") ? tab : null, visible, controls);
  function changeFilters(next: PlayFilters) {
    selection.close();
    setLimit(searching ? 25 : pageSize);
    update(next);
  }
  function search(value: string) {
    setQuery(value);
    setLimit(value.trim() ? 25 : pageSize);
  }
  const pickerContext = { sessionKey, returnId, onReturned: () => setReturnId(undefined) };
  const actionDialog = dialog && <ActionDialog dialog={dialog} close={() => setDialog(null)} controls={controls} items={items} lists={lists} />;
  if (bedtime) return (
    <div className="contents" ref={ref} onClickCapture={onClickCapture}>
      <BedtimeQueue {...pickerContext} queueHref={queueHref} library={library} controls={controls} onBedtime={onBedtime} />
      {actionDialog}
    </div>
  );
  return (
    <div data-play-board ref={ref} onClickCapture={onClickCapture}
      className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-4 sm:gap-8 sm:px-7 sm:py-6 xl:px-10 xl:py-8">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {items.length > 0 && <DashboardGameSearch count={items.length} query={query}
          onSearch={search} />}
        <div className="flex flex-wrap items-center justify-between gap-1 max-sm:w-full sm:gap-3">
          {!!items.length && (
            <GamePicker key={sessionKey} {...pickerContext} games={matches} busy={busy || selection.active} filters={filters} controls={controls} active={active}
              scope={[
                ...(searching ? [{ label: `Search “${query.trim()}”`, remove: () => search("") }] : []),
                ...chips.map(({ key, label }) => ({
                  label: key === "installed" ? "Installed on PC" : key === "hours" ? label + " total" : label,
                  remove: () => changeFilters({ ...filters, [key]: EMPTY_FILTERS[key] }),
                })),
              ]} />
          )}
          {sync && <div>{sync}</div>}
          {queuePage && <>
            <Button asChild variant="outline" className="h-9 max-sm:px-2"><Link href={bedtimeHref}><Moon />Bedtime</Link></Button>
            <Button asChild variant="ghost" className="h-9 max-sm:px-2">
              <Link href={tableHref} aria-label="Sort & bulk edit"><Table2 className="max-[375px]:hidden" />Sort<span className="max-sm:hidden">&amp; bulk edit</span></Link>
            </Button>
          </>}
        </div>
      </header>

      {queuePage && <h1 className="sr-only">Queue</h1>}
      {(!searching || !items.length) && !queuePage && (
        <section aria-labelledby="playing">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <h1 id="playing" className="flex items-center gap-3 text-2xl font-semibold tracking-tight whitespace-nowrap max-[375px]:gap-2 max-[375px]:text-xl sm:text-3xl">
              Now playing
              <Link href={rotationHref} aria-label={`Manage rotation, ${active.length} of ${library.cap} active`}
                className="inline-flex min-h-9 items-center gap-1 text-sm font-normal tracking-normal text-muted-foreground tabular-nums hover:text-primary">
                {active.length} / {library.cap} <span className="ml-1 underline underline-offset-4">Manage</span>
              </Link>
            </h1>
            <div className="ml-auto flex items-center gap-2">
              {!!items.length && <CoopPicker controls={controls} count={lists.coop.length} />}
              {!full && !!items.length && (
                <Button variant="outline" data-start-game aria-label="Start a game" title="Start playing a game from your library" className="relative h-9" disabled={busy} onClick={() => setDialog({ kind: "pick" })}>
                  <Plus /><span>Start a game</span>
                </Button>
              )}
            </div>
          </div>
          {active.length ? (
            <div className={cn("grid gap-3 sm:grid-cols-2 xl:gap-4",
              active.length < 3 ? "sm:max-w-3xl" : "md:grid-cols-3",
              active.length === 4 && "xl:grid-cols-4", active.length >= 5 && "xl:grid-cols-5")}>
              {active.map((game) => <PlayingCard key={game.id} game={game} controls={controls}
                queue={reorderable && !selection.active ? lists.queue : undefined} />)}
            </div>
          ) : (
            <div data-start-game className="relative flex min-h-28 flex-wrap items-center justify-center gap-3 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
              {items.length ? "Start a game below or pick one from your library." :
                <Button asChild><Link href="/import">Connect Steam or import games<ArrowRight /></Link></Button>}
            </div>
          )}
        </section>
      )}

      {!searching && !queuePage && !!lists.coop.length && (
        <details id="coop" className="group min-w-0">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm">
            <Users className="size-4 shrink-0 text-primary" />
            <span className="shrink-0 font-semibold">Co-op ({lists.coop.length})</span>
            {lists.coop.some(g => g.checkInDue || g.firstCheckIn) && (
              <span className="shrink-0 text-primary">{lists.coop.some(g => g.checkInDue) ? "Check-in due" : "First check-in"}</span>
            )}
            <span className="truncate text-muted-foreground group-open:hidden">{lists.coop.map((g) => g.title).join(", ")}</span>
            <ChevronDown className="ml-auto size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
            {lists.coop.map((game) => <PlayingCard key={game.id} game={game} controls={controls} />)}
          </div>
        </details>
      )}
      {(items.length > 0 || queuePage) && (
        <section aria-label="Games" aria-busy={busy}>
          <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
            {searching ? (
              <h2 className="text-lg font-semibold" aria-live="polite">{results.length} {results.length === 1 ? "result" : "results"}</h2>
            ) : (
              <div className="mr-auto flex flex-wrap items-center gap-x-3 sm:gap-x-6" role="group" aria-label="Choose list">
                {(Object.keys(tabs) as Tab[]).filter(key => key === "review" ? queuePage && (lists.review.length || tab === key)
                  : key !== "inbox" || lists.inbox.length || tab === "inbox").map((key) => (
                  <button key={key} type="button" aria-pressed={tab === key}
                    onClick={() => { setTab(key); setLimit(pageSize); }}
                    className={cn("flex items-center gap-1.5 border-b-2 py-2 text-sm transition-colors sm:gap-2 sm:text-base",
                      tab === key ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}>
                    <span className={key === "recent" ? "hidden sm:block" : ""}>{tabs[key]}</span>
                    {key === "recent" && <span className="sm:hidden">New</span>}
                    <span className={cn("text-xs font-medium tabular-nums", tab === key || key === "inbox" ? "text-primary" : "text-muted-foreground")}>{narrow(lists[key]).length}</span>
                  </button>
                ))}
              </div>
            )}
            {busy && <LoaderCircle className="size-4 animate-spin text-primary" aria-label="Saving" />}
            <div className="ml-auto flex flex-wrap items-center gap-1 sm:gap-2">
              {queuePage && !filtered && !searching && tab === "queue" && !selection.active && results.length > pageSize &&
                <QueueJump count={results.length} jump={jump} />}
              {!!items.length && <FilterMenu filters={filters} chips={chips} onChange={changeFilters}
                count={results.length} busy={busy} />}
              {!selection.active && !searching && <QueueToolbar selection={selection} />}
              {!queuePage && !searching && tab === "queue" && (
                <Link className="flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground hover:text-primary" href={queueHref} prefetch={false}>
                  Full queue <ArrowRight className="size-4" />
                </Link>
              )}
            </div>
          </div>
          {filtered && <AppliedFilters filters={filters} chips={chips} onChange={changeFilters} />}
          {selection.active && <QueueToolbar selection={selection} />}
          {!searching && tab === "review" && lists.review.length > 0 && (
            <p className="mb-3 text-sm text-muted-foreground">Skipped at least twice. Clearing the count leaves the queue order and any deferral in place.</p>
          )}
          {!searching && tab === "inbox" && lists.inbox.length > 0 && (
            <p className="mb-3 text-sm text-muted-foreground">New games and recent Steam activity. Keep or dismiss to leave a game where it is.</p>
          )}
          {!searching && tab === "recent" && (
            <p className="mb-3 text-sm text-muted-foreground">Games added to your library in the last 30 days.</p>
          )}
          {visible.length ? (
            <ol className="divide-y divide-border overflow-hidden rounded-2xl border bg-card">
              {visible.map((game) => (
                <li key={game.id} value={game.queuePosition ?? undefined} data-list-game={game.id}
                  className="relative flex scroll-mt-28 flex-col gap-1 px-3 py-2.5 hover:bg-muted/35 has-[[data-dragging]]:opacity-50 has-[[aria-checked=true]]:bg-primary/10 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
                  {selection.active ? <QueueCheck game={game} selection={selection} /> : (
                    <>
                      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
                        {reorderable && (game.queueLocked
                          ? <span aria-hidden="true" className="-ml-2 -mr-1 w-8 shrink-0 sm:-mr-3" />
                          : <QueueDragHandle game={game} queue={lists.queue} controls={controls} />)}
                        {game.queuePosition != null && (
                          <span aria-label={`Position ${game.queuePosition}`} className="w-6 shrink-0 text-center text-sm text-muted-foreground tabular-nums">
                            {game.queuePosition}
                          </span>
                        )}
                        <Link href={`/games/${game.id}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                          <GameIdentityBanner title={game.title} steamAppId={game.steamAppId} className="w-16 rounded-md sm:w-20" />
                          <span className="min-w-0">
                            <span className="line-clamp-2 text-sm font-semibold hover:underline sm:line-clamp-1 sm:text-[15px]">{game.title}</span>
                            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                              {[
                                game.missingFromSteam ? "Missing from latest Steam sync" : null,
                                !searching && tab === "recent" ? game.addedLabel : null,
                                !searching && tab === "inbox" ? game.activityPending ? "Played on Steam" : "New game" : null,
                                !searching && tab === "review" ? game.skipCount + " skips" : null,
                                game.queuePosition == null ? game.state : null,
                                game.installed && !filters.installed ? "Installed" : null,
                                filters.hours && game.finishHours ? `~${formatFinishHours(game.finishHours)} total` : null,
                                filters.deck === "playable" ? (game.deck === "verified" ? "Verified" : "Playable") : null,
                                game.category, game.playtimeMinutes ? (game.steamAppId ? "Steam · " : "") + game.played : null,
                                game.resumeNote || game.note,
                              ].filter(Boolean).join(" · ") || game.played}
                            </span>
                          </span>
                        </Link>
                      </div>
                      {!searching && tab === "review" && (
                        <Button disabled={busy} variant="ghost" size="sm" onClick={() => controls.run(game, "clear_skips")}>Clear skip count</Button>
                      )}
                      <RowActions game={game} controls={controls} inbox={!searching && tab === "inbox"} />
                    </>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <div data-pause-first={!filtered && !searching && tab === "queue" ? "" : undefined}
              className="relative rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              {!items.length ? <Link href="/import" className="text-primary">Connect Steam or import games</Link> :
                filtered ? (searching ? "No games match both your search and filters." : "No games in this list match your filters.") :
                searching ? "No matching games. Try another title or Steam ID." :
                tab === "queue" ? "Nothing queued. Search the library above to add a game." :
                tab === "inbox" || tab === "review" ? "You're all caught up." :
                tab === "later" ? "Games you skip, defer or park will show up here." : "No recent additions."}
            </div>
          )}
          {results.length > limit && (
            <div className="mt-3 flex justify-center gap-2">
              <Button variant="ghost" onClick={() => setLimit(limit + 25)}>Show {Math.min(25, results.length - limit)} more</Button>
            </div>
          )}
        </section>
      )}
      {actionDialog}
    </div>
  );
}

function CoopPicker({ controls, count }: { controls: Controls; count: number }) {
  return <Button variant="ghost" className="h-9 px-2" disabled={controls.busy}
    onClick={() => controls.show({ kind: "pick", coop: true })} aria-label="Add a co-op game" title="Add a co-op game">
    <Users /><span className="max-sm:sr-only">{count ? "Add co-op" : "Co-op"}</span>
  </Button>;
}

function PlayingCard({ game, controls, queue }: { game: PlayGame; controls: Controls; queue?: PlayGame[] }) {
  const steam = game.missingFromSteam ? null : game.installed ? getSteamLaunchUrl(game.steamAppId) : getSteamInstallUrl(game.steamAppId);
  const href = `/games/${game.id}`;
  return (
    <article data-swap-game={queue && !game.coopRotation ? game.id : undefined}
      className="@container relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card has-[[data-dragging]]:opacity-50">
      {queue && !game.coopRotation && <QueueDragHandle game={game} queue={queue} controls={controls} />}
      <Link href={href} prefetch={false} className="group flex min-w-0 items-center gap-3 p-2.5 sm:block sm:p-0">
        <GameIdentityBanner steamAppId={game.steamAppId} title={game.title} priority
          className="w-24 rounded-lg sm:w-full sm:rounded-none" />
        <div className="min-w-0 sm:px-4 sm:pt-3">
          <h2 className="line-clamp-2 text-sm font-semibold tracking-tight group-hover:text-primary sm:text-base">{game.title}</h2>
          <p className="mt-1 truncate text-xs text-muted-foreground sm:text-[13px]">
            {game.steamAppId && "Steam · "}{game.played}{game.lastSession && " · " + game.lastSession}
          </p>
        </div>
      </Link>
      {game.status === "not_started" && <span className="mx-3 text-xs text-muted-foreground sm:mx-4">My status · Not Started</span>}
      {game.missingFromSteam && <span className="mx-3 text-xs text-amber-600 sm:mx-4">Missing from latest Steam sync</span>}
      {(game.checkInDue || game.firstCheckIn) && (
        <button type="button" disabled={controls.busy}
          className="mx-3 min-h-8 self-start text-sm font-medium text-primary hover:underline sm:mx-4"
          onClick={() => controls.show({ kind: "check-in", game })}>
          {game.checkInDue ? "Check-in due" : "First check-in"}
        </button>
      )}
      {(game.resumeNote || game.note) && (
        <button className="mx-3 mb-2 flex items-center gap-1.5 text-left text-xs text-muted-foreground hover:text-foreground sm:mx-4 sm:mt-2 sm:mb-0"
          onClick={() => controls.show({ kind: game.resumeNote ? "resume" : "note", game })}>
          <Bookmark className="size-3.5 shrink-0" /><span className="line-clamp-2 break-words">{game.resumeNote || game.note}</span>
        </button>
      )}
      <div className="mt-auto flex items-center gap-1.5 px-2.5 pb-2.5 sm:px-3 sm:py-3 @max-[244px]:gap-1 @max-[244px]:px-2">
        <Button asChild className="h-9 flex-1 @max-[244px]:px-1">
          {steam ? <a href={steam} aria-label={`${game.installed ? "Launch" : "Install"} ${game.title}`}>
            {game.installed ? <><Play className="size-3.5 fill-current" />Launch</> : <><Download />Install</>}
          </a> : <Link href={href}>Details</Link>}
        </Button>
        {!game.coopRotation && <Button variant="secondary" className="h-9 flex-1 @max-[244px]:px-1" disabled={controls.busy}
          onClick={() => controls.show({ kind: "pick", outgoing: game })} aria-label={`Swap out ${game.title}`}>
          <ArrowLeftRight className="size-3.5 @max-[224px]:hidden" />Swap
        </Button>}
        <MoreActions game={game} controls={controls} />
      </div>
    </article>
  );
}
