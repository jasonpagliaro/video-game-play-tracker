"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowDown, ArrowLeft, ArrowUp, Check, Circle, CircleCheck, Clock3, Dices, Ellipsis, ExternalLink,
  Laptop, ListMinus, ListPlus, LoaderCircle, Moon, NotebookPen, Play, Plus, RotateCcw, Search, X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { BEDTIME_BATCH_LIMIT, type BedtimeEdit } from "@/lib/backlog/bedtime";
import { searchDashboardGames } from "@/lib/backlog/dashboard-search";
import type { PlayGame, PlayLibrary } from "@/lib/backlog/play-library";
import { PICK_COUNT, suggestGames } from "@/lib/backlog/play-suggestions";
import { getSteamLaunchUrl, getSteamStoreUrl } from "@/lib/steam/assets";
import type { Controls } from "./game-controls";
import { GameIdentityBanner } from "./game-identity-banner";
import { QueueDragHandle } from "./queue-drag-handle";
import { GamePicker } from "./game-picker";
import { useMacListings } from "./use-mac-listings";

type Save = (edit: BedtimeEdit) => Promise<boolean>;
type Editor = { kind: "add"; suggestions?: boolean } | { kind: "move" | "impression"; game: PlayGame };

function gameContext(game: PlayGame) {
  const mac = game.macSupported ? "Mac listed" : game.macSupported === false ? "Mac not listed" : "Mac unknown";
  const state = game.queuePosition != null ? `Main\u00a0#${game.queuePosition}${game.queueLocked ? " (locked)" : ""}` : game.state;
  return [mac, game.playedOnMac && "Played on Mac", state].filter(Boolean).join(" · ");
}

function move(game: PlayGame, target: PlayGame, save: Save) {
  if (game.id === target.id || game.bedtimeRank == null || target.bedtimeRank == null) return;
  return save({
    gameId: game.id, targetGameId: target.id,
    command: target.bedtimeRank < game.bedtimeRank ? "move_before" : "move_after",
  });
}

type BedtimeProps = {
  sessionKey?: string;
  returnId?: string;
  onReturned?: () => void;
  queueHref?: string;
  library: PlayLibrary;
  controls: Controls;
  onBedtime: Save;
};

export function BedtimeView(props: BedtimeProps) {
  const missing = props.library.items.some(game => game.steamAppId != null && game.macSupported == null);
  const { items, checking } = useMacListings(props.library.items, missing);
  return <BedtimeQueue {...props} library={{ ...props.library, items }} checking={checking} />;
}

export function BedtimeQueue({ library, controls, onBedtime, checking, sessionKey, returnId, onReturned, queueHref = "/queue" }: BedtimeProps & { checking?: boolean }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const { busy } = controls;
  const queue = library.items.filter(g => g.bedtimeRank != null).sort((a, b) => a.bedtimeRank! - b.bedtimeRank!);
  const add = library.items.length ? (
    <Button className="h-10" disabled={busy} onClick={() => setEditor({ kind: "add" })}><Plus />Add game</Button>
  ) : <Button asChild><Link href="/import">Connect Steam or import games</Link></Button>;

  return (
    <section data-bedtime-board aria-labelledby="bedtime-title" aria-busy={busy}
      className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-5 px-4 py-4 sm:px-7 sm:py-6 xl:px-10 xl:py-8">
      <Link href={queueHref} className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-primary">
        <ArrowLeft className="size-4" />Main queue
      </Link>
      <header>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 id="bedtime-title" className="flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            <Moon className="size-5 text-primary sm:size-6" />Bedtime
            {!!queue.length && <span className="text-base font-normal text-muted-foreground">{queue.length}</span>}
            {busy && <LoaderCircle aria-label="Saving" className="size-4 animate-spin text-primary" />}
          </h1>
          {!!queue.length && (
            <div className="flex items-center gap-2">
              <GamePicker key={sessionKey} games={queue} busy={busy} bedtime checking={checking} sessionKey={sessionKey} returnId={returnId} onReturned={onReturned}
                controls={controls} active={library.items.filter(game => game.currentRotation)} />
              {add}
            </div>
          )}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Try games on your MacBook. Your main queue stays put unless you choose a main queue action.
        </p>
      </header>
      {queue.length ? (
        <ol aria-label="Bedtime games" className="divide-y divide-border overflow-hidden rounded-2xl border bg-card">
          {queue.map((game, index) => {
            const launch = game.missingFromSteam ? null : getSteamLaunchUrl(game.steamAppId);
            return (
              <li key={game.id} value={index + 1} data-bedtime-game={game.id}
                className="relative flex flex-col gap-2 px-3 py-3 hover:bg-muted/35 has-[[data-dragging]]:opacity-50 md:flex-row md:items-center md:gap-4 md:px-4">
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
                  {queue.length > 1 && (
                    <QueueDragHandle game={game} queue={queue} bedtime={{
                      busy, position: index + 1, onMove: target => move(game, target, onBedtime),
                      onPick: () => setEditor({ kind: "move", game }),
                    }} />
                  )}
                  <span className="min-w-4 text-center text-sm text-muted-foreground tabular-nums">{index + 1}</span>
                  <GameIdentityBanner title={game.title} steamAppId={game.steamAppId} className="w-16 rounded-md sm:w-20" />
                  <div className="min-w-0">
                    <Link href={`/games/${game.id}`} prefetch={false} className="line-clamp-2 text-sm font-semibold wrap-anywhere hover:underline sm:text-[15px]">
                      {game.title}
                    </Link>
                    <p className="mt-0.5 text-xs wrap-anywhere text-muted-foreground">{game.missingFromSteam ? "Missing from latest Steam sync" : gameContext(game)}</p>
                    {game.bedtimeImpression && (
                      <button disabled={busy} className="mt-1 line-clamp-2 text-left text-sm wrap-anywhere hover:text-primary"
                        onClick={() => setEditor({ kind: "impression", game })}>
                        {game.bedtimeImpression}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1 max-[375px]:gap-0">
                  {queue.length > 1 && (
                    <div className="mr-auto flex md:mr-2">
                      <Button variant="ghost" size="icon-lg" aria-label={`Move ${game.title} up in Bedtime`} title="Move up in Bedtime"
                        disabled={busy || index === 0} onClick={() => move(game, queue[index - 1], onBedtime)}><ArrowUp /></Button>
                      <Button variant="ghost" size="icon-lg" aria-label={`Move ${game.title} down in Bedtime`} title="Move down in Bedtime"
                        disabled={busy || index === queue.length - 1} onClick={() => move(game, queue[index + 1], onBedtime)}><ArrowDown /></Button>
                    </div>
                  )}
                  <Button variant="ghost" disabled={busy} aria-label={`Tried ${game.title}`} aria-pressed={game.bedtimeTried}
                    title={game.bedtimeTried ? "Mark untried in Bedtime" : "Mark tried in Bedtime"}
                    className="h-9 text-muted-foreground aria-pressed:bg-primary/10 aria-pressed:text-primary"
                    onClick={() => onBedtime({ gameId: game.id, command: "tried", tried: !game.bedtimeTried })}>
                    {game.bedtimeTried ? <CircleCheck /> : <Circle />}Tried
                  </Button>
                  <Button variant="ghost" size="icon-lg" disabled={busy} aria-label={`Impression of ${game.title}`} title="Write a Bedtime impression"
                    onClick={() => setEditor({ kind: "impression", game })}><NotebookPen /></Button>
                  {launch && (
                    <Button asChild size="lg" variant="outline">
                      <a href={launch} aria-label={`Launch ${game.title} in Steam`} title="Launch in Steam without changing Now playing">
                        <Play /><span className="max-[400px]:sr-only">Launch</span>
                      </a>
                    </Button>
                  )}
                  <BedtimeMenu game={game} controls={controls} onBedtime={onBedtime} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="grid justify-items-center gap-3 rounded-2xl border border-dashed py-12 text-center">
          <Laptop className="size-8 text-muted-foreground" />
          <h2 className="font-medium">What do you want to try tonight?</h2>
          <div className="flex flex-wrap justify-center gap-2">
            {!!library.items.length && <Button className="h-10" variant="outline" disabled={busy}
              onClick={() => setEditor({ kind: "add", suggestions: true })}><Dices />Suggest three</Button>}
            {add}
          </div>
        </div>
      )}
      {editor && (
        <BedtimeDialog editor={editor} items={library.items} checking={checking} queue={queue} busy={busy}
          save={onBedtime} close={() => setEditor(null)} />
      )}
    </section>
  );
}

function BedtimeMenu({ game, controls, onBedtime }: { game: PlayGame; controls: Controls; onBedtime: Save }) {
  const { busy, show, run, full } = controls;
  const store = getSteamStoreUrl(game.steamAppId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-lg" disabled={busy} aria-label={`More actions for ${game.title}`}><Ellipsis /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 [&_[role=menuitem]]:min-h-10">
        {store && <DropdownMenuItem asChild><a href={store} target="_blank" rel="noreferrer"><ExternalLink />Steam store</a></DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => onBedtime({ gameId: game.id, command: "remove" })}>
          <ListMinus />Remove from Bedtime
        </DropdownMenuItem>
        {!game.missingFromSteam && game.playable && !game.queueLocked && !game.currentRotation && !game.coopRotation && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Main queue</DropdownMenuLabel>
            {game.snoozed || game.parked ? (
              <DropdownMenuItem onSelect={() => run(game, game.parked ? "return" : "unskip")}>
                <RotateCcw />Return to main queue
              </DropdownMenuItem>
            ) : (
              <>
                {game.queuePosition != null ? (
                  <>
                    <DropdownMenuItem disabled={game.id === controls.first} onSelect={() => run(game, "promote")}>
                      <ArrowUp />Move up in main queue
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => show({ kind: "defer", game })}>
                      <Clock3 />Defer in main queue…
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem onSelect={() => run(game, "add_to_queue")}><ListPlus />Add to main queue</DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => full ? show({ kind: "replace", game }) : run(game, "play")}>
                  <Play />{full ? "Swap into Now playing…" : "Start in Now playing"}
                </DropdownMenuItem>
              </>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BedtimeDialog({ editor, items, queue, busy, save, close, checking }: {
  checking?: boolean;
  editor: Editor; items: PlayGame[]; queue: PlayGame[]; busy: boolean; save: Save; close: () => void;
}) {
  const [error, setError] = useState(false);
  const [note, setNote] = useState(editor.kind === "impression" ? editor.game.bedtimeImpression ?? "" : "");
  const [position, setPosition] = useState(editor.kind === "move" ? String(queue.indexOf(editor.game) + 1) : "");
  // Revalidation may replace the library while a draft is open. Do not
  // submit the old draft against a newer saved value from another device.
  const current = editor.kind === "add" ? null : queue.find(item => item.id === editor.game.id);
  const stale = editor.kind === "move" ? current?.bedtimeRank !== editor.game.bedtimeRank :
    editor.kind === "impression" && current?.bedtimeImpression !== editor.game.bedtimeImpression;
  let title: string;
  let description: string;
  let content: React.ReactNode;

  async function commit(task: Promise<boolean> | undefined) {
    if (!task) return;
    setError(false);
    try {
      if (await task) close();
      else setError(true);
    } catch {
      setError(true);
    }
  }

  if (editor.kind === "add") {
    title = "Add to Bedtime";
    description = "Your main queue stays put. A Mac listing on Steam doesn't guarantee Apple silicon support.";
    content = <BedtimePicker items={items} busy={busy} checking={checking} suggestions={editor.suggestions}
      add={([gameId, ...alsoAdd], suggested) => commit(save({
        gameId, command: "add", ...(alsoAdd.length > 0 && { alsoAdd }), ...(suggested && { suggested }),
      }))} />;
  } else if (editor.kind === "move") {
    const target = queue[Number(position) - 1];
    const valid = !stale && target && target.id !== editor.game.id;
    title = "Move " + editor.game.title;
    description = `Choose a Bedtime position from 1 to ${queue.length}. Your main queue stays the same.`;
    content = (
      <form className="grid gap-3" onSubmit={event => {
        event.preventDefault();
        if (valid && !busy) commit(move(editor.game, target, save));
      }}>
        <Input aria-label="Bedtime position" type="number" required min={1} max={queue.length}
          value={position} onFocus={event => event.target.select()} onChange={event => setPosition(event.target.value)} />
        <Button disabled={busy || !valid} size="lg">Move in Bedtime</Button>
      </form>
    );
  } else {
    const game = editor.game;
    const unchanged = note.trim() === (game.bedtimeImpression ?? "");
    title = "Impression of " + game.title;
    description = "Keep a short note for Bedtime. It stays separate from your game notes.";
    content = (
      <form className="grid gap-3" onSubmit={event => {
        event.preventDefault();
        if (!busy && !unchanged && !stale) commit(save({ gameId: game.id, command: "impression", impression: note.trim() }));
      }}>
        <Textarea aria-label="Bedtime impression" placeholder="Worth another night?" maxLength={280} className="min-h-28"
          disabled={busy} value={note} onChange={event => setNote(event.target.value)} />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{note.length} / 280</span>
          <Button disabled={busy || unchanged || stale} size="lg"><Check />{note.trim() ? "Save impression" : "Clear impression"}</Button>
        </div>
      </form>
    );
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent className="max-h-[85dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto p-5 sm:max-w-lg">
        <DialogHeader className="pr-6">
          <DialogTitle className="text-lg leading-tight wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {content}
        {(stale || error) && <p role="alert" className="text-destructive">
          {stale ? editor.kind === "impression" ? "Bedtime changed elsewhere. Copy your draft and reopen the impression." :
            "Bedtime changed elsewhere. Reopen the position picker." : "Couldn’t save to Bedtime. Check for changes and try again."}
        </p>}
      </DialogContent>
    </Dialog>
  );
}

function BedtimePicker({ items, busy, checking, suggestions, add }: {
  items: PlayGame[]; busy: boolean; checking?: boolean; suggestions?: boolean;
  add: (ids: string[], suggested: boolean) => void;
}) {
  const [discover, setDiscover] = useState(!!suggestions);
  const [multiple, setMultiple] = useState(false);
  const [selected, setSelected] = useState<PlayGame[]>([]);
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [macOnly, setMacOnly] = useState(false);
  const [limit, setLimit] = useState(20);
  const choosing = discover || multiple;
  const { picks, total } = discover ? suggestGames(items, { device: "mac", minutes: 30, discovery: true, offset })
    : { picks: [], total: 0 };
  const available = discover ? picks.map(pick => pick.game)
    : items.filter(game => game.bedtimeRank == null && (!macOnly || game.macSupported));
  const matches = !discover && query.trim() ? searchDashboardGames(available, query, { limit: available.length }) : available;
  const remove = (id: string) => setSelected(selected.filter(item => item.id !== id));

  return (
    <>
      {!discover && <div className="flex flex-wrap gap-2">
        <div className="relative min-w-36 flex-1">
          <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
          <Input type="search" aria-label="Search your library" placeholder="Title or Steam ID" className="h-10 pl-9"
            value={query} onChange={e => { setQuery(e.target.value); setLimit(20); }} />
        </div>
        <Button className="h-10" variant={macOnly ? "default" : "outline"} aria-pressed={macOnly}
          onClick={() => { setMacOnly(!macOnly); setLimit(20); }}>
          <Laptop />Mac listed
        </Button>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" disabled={busy || !!selected.length} onClick={() => setDiscover(!discover)}>
          {discover ? <><Search />Search library</> : <><Dices />Suggest three</>}
        </Button>
        {discover ? <span className="text-sm text-muted-foreground">Mac picks for 30 min</span> :
          <Button variant="ghost" aria-pressed={multiple} disabled={busy || !!selected.length}
            onClick={() => setMultiple(!multiple)}>
            {multiple ? <CircleCheck /> : <Circle />}Select several
          </Button>}
      </div>
      {checking && <p role="status" className="text-sm text-muted-foreground">Checking Mac listings on Steam.</p>}
      <div className="max-h-[46dvh] min-h-0 overflow-y-auto">
        {matches.slice(0, limit).map((game, index) => {
          const checked = selected.some(item => item.id === game.id);
          return (
            <button key={game.id} type="button" disabled={busy || (!checked && selected.length >= BEDTIME_BATCH_LIMIT)}
              aria-label={choosing ? `Select ${game.title}` : `Add ${game.title} to Bedtime`}
              aria-pressed={choosing ? checked : undefined} aria-describedby={`bedtime-info-${game.id}`}
              onClick={() => !choosing ? add([game.id], false) : checked ? remove(game.id) : setSelected([...selected, game])}
              className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-accent focus-visible:bg-accent aria-pressed:bg-primary/10 disabled:opacity-50">
              <GameIdentityBanner title={game.title} steamAppId={game.steamAppId} className="w-16 rounded-md" />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="line-clamp-2 font-medium wrap-anywhere">{game.title}</span>
                <span id={`bedtime-info-${game.id}`} className="grid gap-0.5">
                  <span className="text-xs wrap-anywhere text-muted-foreground">{gameContext(game)}</span>
                  {discover && <span className="text-sm leading-snug">{picks[index].reason}</span>}
                </span>
              </span>
              {!choosing ? <Plus className="size-4 shrink-0 text-primary" /> : checked ?
                <CircleCheck className="size-5 shrink-0 text-primary" /> : <Circle className="size-5 shrink-0 text-muted-foreground" />}
            </button>
          );
        })}
        {!matches.length && !(discover && checking) && <p role="status" className="py-2 text-muted-foreground">
          {discover ? "No more eligible Mac listings. Search your library to add any game." :
            macOnly ? "No matches. Turn off Mac listed to include other games." : "No other games match. Games already in Bedtime are hidden."}
        </p>}
        {matches.length > limit && (
          <Button variant="ghost" className="h-10 w-full" onClick={() => setLimit(limit + 20)}>Show more</Button>
        )}
      </div>
      {discover && (offset > 0 || total > PICK_COUNT) && (
        <div className="flex justify-between">
          <Button variant="ghost" disabled={busy || offset === 0} onClick={() => setOffset(offset - PICK_COUNT)}>Previous</Button>
          <Button variant="ghost" disabled={busy || offset + PICK_COUNT >= total} onClick={() => setOffset(offset + PICK_COUNT)}>More picks</Button>
        </div>
      )}
      {choosing && <>
        {!!selected.length && <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
          {selected.map(game => (
            <Button key={game.id} variant="secondary" size="sm" className="max-w-full" disabled={busy}
              aria-label={`Deselect ${game.title}`} onClick={() => remove(game.id)}>
              <span className="truncate">{game.title}</span><X />
            </Button>
          ))}
        </div>}
        {selected.length === BEDTIME_BATCH_LIMIT && <p role="status">Add up to {BEDTIME_BATCH_LIMIT} at once.</p>}
        <Button size="lg" disabled={busy || !selected.length} onClick={() => add(selected.map(game => game.id), discover)}>
          {selected.length ? `Add ${selected.length} to Bedtime` : "Select games to add"}
        </Button>
      </>}
    </>
  );
}
