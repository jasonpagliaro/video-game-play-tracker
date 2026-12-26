import Link from "next/link";
import {
  ArrowDown, ArrowUp, ArrowUpDown, ArrowUpToLine, ArrowDownToLine, Archive, Bookmark,
  CheckCheck, ClipboardCheck, Clock3, Ellipsis, ExternalLink, Info, ListMinus, ListPlus, Lock, Monitor,
  Pause, Play, RotateCcw, SkipForward, Trophy, Users, NotebookPen, Check, Moon, CalendarDays,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { PlayGame } from "@/lib/backlog/play-library";
import type { BoardBatch } from "@/lib/backlog/board-batch";
import type { QueueCommand } from "@/lib/backlog/queue";
import { getSteamStoreUrl } from "@/lib/steam/assets";

type PlayCommand = "play" | "pause" | "snooze" | "skip" | "unskip" | "park" | "return" | "finish" | "done_for_now"
  | "after_game" | "weekend" | "clear_skips"
  | "play_coop" | "leave_coop" | "reviewed";

export type GameDialog =
  | { kind: "pick"; outgoing?: PlayGame; coop?: boolean }
  | { kind: "check-in" | "defer" | "replace" | "move" | "note" | "resume" | "finish" | "done_for_now"; game: PlayGame };

export type Controls = {
  filtered?: boolean;
  addBedtime?: (game: PlayGame) => void;
  busy: boolean;
  full: boolean;
  skipDays: number;
  first?: string;
  last?: string;
  show: (dialog: GameDialog) => void;
  bulk: (games: PlayGame[], command: BoardBatch["command"], days?: number) => void;
  run: (game: PlayGame, command: QueueCommand | PlayCommand | "installed" | "detect", options?: {
    days?: number;
    prerequisiteId?: string;
    replacementGameId?: string;
    fromPicker?: boolean;
    nextStatus?: "not_started" | "in_progress";
    targetGameId?: string;
  }) => void;
};

type Props = { game: PlayGame; controls: Controls };

export function MoreActions({ game, controls }: Props) {
  const { busy, run, show, first, last } = controls;
  const store = getSteamStoreUrl(game.steamAppId);
  const queued = game.queuePosition != null;
  const active = game.currentRotation || game.coopRotation;
  const later = game.parked || game.snoozed;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={`More actions for ${game.title}`} variant="ghost" size="icon-lg" disabled={busy} className="text-muted-foreground">
          <Ellipsis className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 [&_[role=menuitem]]:min-h-9">
        {active && (
          <>
            <DropdownMenuItem onSelect={() => show({ kind: "check-in", game })}
              aria-description={game.checkInDue ? "Check-in due" : undefined}>
              <ClipboardCheck />Check in
              {game.checkInDue && <span aria-hidden="true" title="Check-in due" className="ml-auto size-2 rounded-full bg-primary" />}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => show({ kind: "resume", game })}><NotebookPen />Where I left off</DropdownMenuItem>
            {game.coopRotation && (
              <>
                <DropdownMenuItem disabled={game.missingFromSteam} onSelect={() => controls.full ? show({ kind: "replace", game }) : run(game, "play")}>
                  <Play />Move to solo
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => run(game, "leave_coop")}><Users />Remove from co-op</DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem onSelect={() => run(game, "pause")}><Pause />Pause and queue first</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => show({ kind: "finish", game })}><Trophy />Mark completed</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => show({ kind: "done_for_now", game })}><CheckCheck />Done for now</DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {!game.missingFromSteam && (game.playable || game.currentRotation) && (
          <DropdownMenuItem onSelect={() => run(game, "play_coop")}><Users />{active ? "Move to co-op" : "Play in co-op"}</DropdownMenuItem>
        )}
        {!active && <DropdownMenuItem onSelect={() => show({ kind: "resume", game })}><NotebookPen />Where I left off</DropdownMenuItem>}
        {queued && !game.queueLocked && (
          <>
            {!controls.filtered && <>
              <DropdownMenuItem disabled={first === game.id} onSelect={() => run(game, "move_to_top")}><ArrowUpToLine />Move to top</DropdownMenuItem>
              <DropdownMenuItem disabled={last === game.id} onSelect={() => run(game, "move_to_bottom")}><ArrowDownToLine />Move to bottom</DropdownMenuItem>
              <DropdownMenuItem disabled={first === last} onSelect={() => show({ kind: "move", game })}><ArrowUpDown />Move to position…</DropdownMenuItem>
            </>}
            <DropdownMenuItem onSelect={() => run(game, "remove_from_queue")}><ListMinus />Remove from queue</DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {game.playable && !later && !queued && (
          <DropdownMenuItem onSelect={() => run(game, "add_to_queue")}><ListPlus />Add to queue</DropdownMenuItem>
        )}
        {(active || game.snoozed) && <DropdownMenuItem onSelect={() => show({ kind: "defer", game })}>
          <CalendarDays />{game.snoozed ? "Change deferral" : "Defer…"}
        </DropdownMenuItem>}
        {(active || game.playable) && !game.parked && (
          <DropdownMenuItem onSelect={() => run(game, "park")}><Archive />Park for later</DropdownMenuItem>
        )}
        {game.bedtimeRank != null ? (
          <DropdownMenuItem asChild><Link href="/queue?view=bedtime"><Moon />View in Bedtime</Link></DropdownMenuItem>
        ) : controls.addBedtime && (
          <DropdownMenuItem onSelect={() => controls.addBedtime?.(game)}><Moon />Add to Bedtime</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => show({ kind: "note", game })}><Bookmark />{game.note ? "Edit" : "Add"} note</DropdownMenuItem>
        {game.installed && game.status === "installed" ? <>
          <DropdownMenuItem onSelect={() => run(game, "installed", { nextStatus: "not_started" })}>Mark uninstalled · Not Started</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run(game, "installed", { nextStatus: "in_progress" })}>Mark uninstalled · In Progress</DropdownMenuItem>
        </> : <DropdownMenuItem onSelect={() => run(game, "installed")}><Monitor />Mark {game.installed ? "uninstalled" : "installed"}</DropdownMenuItem>}
        {game.manualInstall && game.detectedInstalled != null &&
          <DropdownMenuItem onSelect={() => run(game, "detect")}><Monitor />Use PC detection ({game.detectedInstalled ? "installed" : "uninstalled"})</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link prefetch={false} href={`/games/${game.id}`}><Info />Game details</Link></DropdownMenuItem>
        {store && <DropdownMenuItem asChild><a href={store} target="_blank" rel="noreferrer"><ExternalLink />Steam store</a></DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RowActions({ game, controls, inbox = false }: Props & { inbox?: boolean }) {
  const { full, run, busy, skipDays, show, first, last } = controls;
  const queued = game.queuePosition != null;
  const later = game.parked || game.snoozed;
  const resume = game.status === "in_progress";
  if (game.missingFromSteam && !game.currentRotation && !game.coopRotation) return (
    <div className="flex items-center gap-1">
      <Button asChild variant="outline"><Link href={`/games/${game.id}`}>Review</Link></Button>
      <MoreActions game={game} controls={controls} />
    </div>
  );
  if (inbox) return (
    <div className="flex flex-wrap items-center gap-1 max-[400px]:[&_button]:px-1.5 max-[375px]:gap-0">
      <Button variant="ghost" disabled={busy} title={queued ? "Keep in queue" : game.parked ? "Keep parked" : "Keep in library"} onClick={() => run(game, "reviewed")}>
        <Check className="max-[375px]:hidden" />{game.activityPending ? "Dismiss" : game.parked ? "Keep parked" : "Keep"}
      </Button>
      {!game.parked && <Button variant="ghost" disabled={busy} onClick={() => run(game, "park")}>Later</Button>}
      {!queued && <Button variant="secondary" disabled={busy} onClick={() => run(game, game.parked ? "return" : "add_to_queue")}>Queue</Button>}
      <Button variant="outline" disabled={busy} onClick={() => full ? show({ kind: "replace", game }) : run(game, "play")}>
        {full ? "Swap in" : "Play"}
      </Button>
      <MoreActions game={game} controls={controls} />
    </div>
  );
  return (
    <div className="flex items-center gap-1 sm:gap-2 max-[375px]:gap-0 max-[375px]:[&_button]:px-1.5">
      {queued && !controls.filtered && (game.queueLocked ? (
        <span aria-label="Position locked" title="Position locked"><Lock className="mx-3 size-4 text-muted-foreground" /></span>
      ) : (
        <div className="mr-auto flex sm:mr-2">
          <Button variant="ghost" size="icon-lg" aria-label={`Move ${game.title} up`} title="Move up"
            disabled={busy || game.id === first} onClick={() => run(game, "promote")}><ArrowUp /></Button>
          <Button variant="ghost" size="icon-lg" aria-label={`Move ${game.title} down`} title="Move down"
            disabled={busy || game.id === last} onClick={() => run(game, "demote")}><ArrowDown /></Button>
        </div>
      ))}
      {queued && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" disabled={busy} className="h-9 text-muted-foreground" aria-label={`Skip ${game.title}`}>
              <SkipForward />Skip
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52 [&_[role=menuitem]]:min-h-10">
            {[1, 7, 30].map((days) => (
              <DropdownMenuItem key={days} onSelect={() => run(game, "snooze", { days })}>
                <Clock3 />Defer {days} {days === 1 ? "day" : "days"}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => run(game, "weekend")}><CalendarDays />Next weekend</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => show({ kind: "defer", game })}><Clock3 />After I finish…</DropdownMenuItem>
            {game.canSkip && <DropdownMenuItem onSelect={() => run(game, "skip")}><SkipForward />Skip {skipDays} {skipDays === 1 ? "day" : "days"}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            {!controls.filtered && !game.queueLocked && game.id !== last && (
              <DropdownMenuItem onSelect={() => run(game, "move_to_bottom")}><ArrowDownToLine />Move to bottom</DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => run(game, "park")}><Archive />Park for later</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {later && (
        <Button variant="ghost" disabled={busy} className="h-9" onClick={() => run(game, game.parked ? "return" : "unskip")}>
          <RotateCcw />Back to queue
        </Button>
      )}
      {!later && !queued && game.playable && (
        <Button variant="ghost" disabled={busy} className="h-9" onClick={() => run(game, "add_to_queue")}><ListPlus />Queue</Button>
      )}
      {game.playable && (
        <Button variant="outline" disabled={busy} className="h-9 min-w-20 sm:min-w-24"
          title={full ? "Choose which game to swap out" : "Add to Now playing"}
          onClick={() => full ? show({ kind: "replace", game }) : run(game, "play")}>
          <Play className="size-3.5" />{full ? "Swap in" : resume ? "Resume" : "Start"}
        </Button>
      )}
      {(game.currentRotation || game.coopRotation) && (
        <Button variant="outline" disabled={busy} className="h-9" onClick={() => run(game, "pause")}><Pause />Pause</Button>
      )}
      <MoreActions game={game} controls={controls} />
    </div>
  );
}
