"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, ArrowRight, Bookmark, Download, LoaderCircle, Play, Plus, Table2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { searchDashboardGames } from "@/lib/backlog/dashboard-search";
import { getPlayLists, previewMove, type PlayGame, type PlayLibrary } from "@/lib/backlog/play-library";
import { isQueueCommand } from "@/lib/backlog/queue";
import { getSteamInstallUrl, getSteamLaunchUrl } from "@/lib/steam/assets";
import { cn } from "@/lib/utils";
import {
  autoSaveGameFieldAction, queueCommandFeedbackAction, rotationCommandFeedbackAction,
} from "@/server/actions/game-actions";
import { DashboardGameSearch } from "./dashboard-game-search";
import { MoreActions, RowActions, type Controls, type GameDialog } from "./game-controls";
import { ActionDialog } from "./game-dialog";
import { GameIdentityBanner } from "./game-identity-banner";
import { QueueDragHandle } from "./queue-drag-handle";

const tabs = { queue: "Up next", later: "Later", recent: "Recently added" } as const;
type Tab = keyof typeof tabs;

export function PlayBoard({ library, sync, queuePage = false }: {
  library: PlayLibrary;
  sync?: ReactNode;
  queuePage?: boolean;
}) {
  const [items, move] = useOptimistic(library.items, previewMove);
  const [busy, startTransition] = useTransition();
  const [tab, setTab] = useState<Tab>("queue");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<GameDialog | null>(null);
  const pageSize = queuePage ? 25 : library.windowSize;
  const [limit, setLimit] = useState(pageSize);
  const lists = getPlayLists(items);
  const { active, movable } = lists;
  const full = active.length >= library.cap;
  const searching = !!query.trim();
  const results = searching ? searchDashboardGames(items, query, { limit: items.length }) : lists[tab];
  const visible = results.slice(0, limit);
  const reorderable = !searching && tab === "queue" && visible.filter((game) => !game.queueLocked).length > 1;

  const controls: Controls = {
    busy, full, skipDays: library.skipDays, show: setDialog,
    first: movable[0]?.id, last: movable.at(-1)?.id,
    run(game, command, options = {}) {
      if (busy) return;
      setDialog(null);
      startTransition(async () => {
        try {
          if (command === "installed") {
            const result = await autoSaveGameFieldAction({ gameId: game.id, field: "installed", value: !game.installed });
            if (!result.ok) toast.error(result.message);
            else toast.success(game.installed ? "Marked uninstalled" : "Marked installed");
            return;
          }
          const form = new FormData();
          form.set("gameId", game.id);
          form.set("command", command);
          form.set("expectedRank", game.queueRank?.toString() ?? "");
          form.set("expectedStatus", game.status);
          form.set("expectedActive", String(game.currentRotation));
          for (const [key, value] of Object.entries(options)) {
            if (value != null) form.set(key, String(value));
          }
          if (isQueueCommand(command)) {
            if (command === "move_before" || command === "move_after") {
              const target = movable.find((item) => item.id === options.targetGameId);
              if (!target || target.queueRank == null) return;
              form.set("expectedTargetRank", String(target.queueRank));
              move({ gameId: game.id, command, targetGameId: target.id });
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

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-6 px-4 py-4 sm:gap-8 sm:px-7 sm:py-6 xl:px-10 xl:py-8">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {items.length > 0 && <DashboardGameSearch count={items.length} query={query}
          onSearch={(value) => { setQuery(value); setLimit(value.trim() ? 25 : pageSize); }} />}
        {sync}
        {queuePage && <Button asChild variant="outline"><Link href="/queue?view=table"><Table2 />Sort &amp; bulk edit</Link></Button>}
      </header>

      {queuePage && <h1 className="sr-only">Queue</h1>}
      {(!searching || !items.length) && !queuePage && (
        <section aria-labelledby="playing">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h1 id="playing" className="flex items-center gap-3 text-2xl font-semibold tracking-tight whitespace-nowrap max-[375px]:gap-2 max-[375px]:text-xl sm:text-3xl">
              Now playing
              <span className="text-base font-normal tracking-normal text-muted-foreground tabular-nums max-[375px]:text-xs">{active.length} / {library.cap}</span>
            </h1>
            {!full && !!items.length && (
              <Button variant="outline" className="h-9" disabled={busy} onClick={() => setDialog({ kind: "pick" })}>
                <Plus /><span>Add<span className="max-[375px]:sr-only"> game</span></span>
              </Button>
            )}
          </div>
          {active.length ? (
            <div className={cn("grid gap-3 sm:grid-cols-2 xl:gap-4",
              active.length < 3 ? "sm:max-w-3xl" : "md:grid-cols-3",
              active.length === 4 && "xl:grid-cols-4", active.length >= 5 && "xl:grid-cols-5")}>
              {active.map((game) => <PlayingCard key={game.id} game={game} controls={controls} />)}
            </div>
          ) : (
            <div className="flex min-h-28 flex-wrap items-center justify-center gap-3 rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
              {items.length ? "Start a game below or pick one from your library." :
                <Button asChild><Link href="/import">Connect Steam or import games<ArrowRight /></Link></Button>}
            </div>
          )}
        </section>
      )}

      {(items.length > 0 || queuePage) && (
        <section aria-label="Games" aria-busy={busy}>
          <div className="mb-3 flex items-center justify-between gap-2">
            {searching ? (
              <h2 className="text-lg font-semibold" aria-live="polite">{results.length} {results.length === 1 ? "result" : "results"}</h2>
            ) : (
              <div className="flex items-center gap-4 sm:gap-6" role="group" aria-label="Choose list">
                {(Object.keys(tabs) as Tab[]).map((key) => (
                  <button key={key} type="button" aria-pressed={tab === key}
                    onClick={() => { setTab(key); setLimit(pageSize); }}
                    className={cn("flex items-center gap-1.5 border-b-2 py-2 text-sm transition-colors sm:gap-2 sm:text-base",
                      tab === key ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}>
                    <span className={key === "recent" ? "hidden sm:block" : ""}>{tabs[key]}</span>
                    {key === "recent" && <span className="sm:hidden">New</span>}
                    <span className={cn("text-xs font-medium tabular-nums", tab === key ? "text-primary" : "text-muted-foreground")}>{lists[key].length}</span>
                  </button>
                ))}
              </div>
            )}
            {busy && <LoaderCircle className="size-4 animate-spin text-primary" aria-label="Saving" />}
            {!queuePage && !searching && tab === "queue" && (
              <Link className="hidden items-center gap-1.5 text-sm text-muted-foreground hover:text-primary sm:flex" href="/queue">
                Full queue <ArrowRight className="size-4" />
              </Link>
            )}
          </div>
          {!searching && tab === "recent" && (
            <p className="mb-3 text-sm text-muted-foreground">Games added to your library in the last 30 days.</p>
          )}
          {visible.length ? (
            <ol className="divide-y divide-border overflow-hidden rounded-2xl border bg-card">
              {visible.map((game) => (
                <li key={game.id} value={game.queuePosition ?? undefined}
                  className="relative flex flex-col gap-1 px-3 py-2.5 hover:bg-muted/35 has-[[data-dragging]]:opacity-50 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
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
                            !searching && tab === "recent" ? game.addedLabel : null,
                            game.queuePosition == null ? game.state : null,
                            game.category, game.playtimeMinutes ? game.played : null,
                            game.note,
                          ].filter(Boolean).join(" · ") || game.played}
                        </span>
                      </span>
                    </Link>
                  </div>
                  <RowActions game={game} controls={controls} />
                </li>
              ))}
            </ol>
          ) : (
            <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              {!items.length ? <Link href="/import" className="text-primary">Connect Steam or import games</Link> :
                searching ? "No matching games. Try another title or Steam ID." :
                tab === "queue" ? "Nothing queued. Search the library above to add a game." :
                tab === "later" ? "Games you skip, defer or park will show up here." : "No recent additions."}
            </div>
          )}
          {results.length > limit && (
            <div className="mt-3 flex justify-center gap-2">
              <Button variant="ghost" onClick={() => setLimit(limit + 25)}>Show {Math.min(25, results.length - limit)} more</Button>
              {!queuePage && !searching && tab === "queue" && <Button asChild variant="ghost" className="sm:hidden"><Link href="/queue">Full queue <ArrowRight /></Link></Button>}
            </div>
          )}
        </section>
      )}
      {dialog && <ActionDialog dialog={dialog} close={() => setDialog(null)} controls={controls} items={items} lists={lists} />}
    </div>
  );
}

function PlayingCard({ game, controls }: { game: PlayGame; controls: Controls }) {
  const steam = game.installed ? getSteamLaunchUrl(game.steamAppId) : getSteamInstallUrl(game.steamAppId);
  const href = `/games/${game.id}`;
  return (
    <article className="@container flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card">
      <Link href={href} prefetch={false} className="group flex min-w-0 items-center gap-3 p-2.5 sm:block sm:p-0">
        <GameIdentityBanner steamAppId={game.steamAppId} title={game.title} priority
          className="w-24 rounded-lg sm:w-full sm:rounded-none" />
        <div className="min-w-0 sm:px-4 sm:pt-3">
          <h2 className="line-clamp-2 text-sm font-semibold tracking-tight group-hover:text-primary sm:text-base">{game.title}</h2>
          <p className="mt-1 truncate text-xs text-muted-foreground sm:text-[13px]">
            {game.played}{game.lastSession && " · " + game.lastSession}
          </p>
        </div>
      </Link>
      {game.note && (
        <button className="mx-3 mb-2 flex items-center gap-1.5 text-left text-xs text-muted-foreground hover:text-foreground sm:mx-4 sm:mt-2 sm:mb-0"
          onClick={() => controls.show({ kind: "note", game })}>
          <Bookmark className="size-3.5 shrink-0" /><span className="truncate">{game.note}</span>
        </button>
      )}
      <div className="mt-auto flex items-center gap-1.5 px-2.5 pb-2.5 sm:px-3 sm:py-3 @max-[244px]:gap-1 @max-[244px]:px-2">
        <Button asChild className="h-9 flex-1 @max-[244px]:px-1">
          {steam ? <a href={steam} aria-label={`${game.installed ? "Launch" : "Install"} ${game.title}`}>
            {game.installed ? <><Play className="size-3.5 fill-current" />Launch</> : <><Download />Install</>}
          </a> : <Link href={href}>Details</Link>}
        </Button>
        <Button variant="secondary" className="h-9 flex-1 @max-[244px]:px-1" disabled={controls.busy}
          onClick={() => controls.show({ kind: "pick", outgoing: game })} aria-label={`Swap out ${game.title}`}>
          <ArrowLeftRight className="size-3.5 @max-[224px]:hidden" />Swap
        </Button>
        <MoreActions game={game} controls={controls} />
      </div>
    </article>
  );
}
