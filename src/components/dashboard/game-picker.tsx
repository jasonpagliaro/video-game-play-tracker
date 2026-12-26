import { formatFinishHours } from "@/lib/backlog/playtime-metrics";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Dices, Gamepad2, Laptop, Monitor } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { EMPTY_FILTERS, matchesPlayFilters, type PlayFilters } from "@/lib/backlog/play-filters";
import { getPlayLists, type PlayGame } from "@/lib/backlog/play-library";
import { PICK_COUNT, suggestGames, type PickDevice, type SessionMinutes } from "@/lib/backlog/play-suggestions";
import { getSteamInstallUrl, getSteamLaunchUrl, getSteamLibraryUrl } from "@/lib/steam/assets";
import type { Controls } from "./game-controls";
import { ActionDialog } from "./game-dialog";
import { GameIdentityBanner } from "./game-identity-banner";
import { useMacListings } from "./use-mac-listings";

const devices = [
  ["pc", "PC", Monitor], ["deck", "Steam Deck", Gamepad2], ["mac", "Mac", Laptop],
] as const;
const times = [[15, "15m"], [30, "30m"], [60, "1h"], [120, "2h+"], [null, "Any"]] as const;
const choice = "flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-sm font-medium text-muted-foreground hover:text-foreground has-checked:bg-card has-checked:text-primary has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring";

type PickerProps = {
  games: PlayGame[];
  controls: Controls;
  active: PlayGame[];
  busy: boolean;
  filters?: PlayFilters;
  scope?: string[];
  bedtime?: boolean;
  checking?: boolean;
};

export function GamePicker({ games, controls, active, busy, filters = EMPTY_FILTERS, scope = [], bedtime, checking }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [swap, setSwap] = useState<{ game: PlayGame; trigger: HTMLButtonElement } | null>(null);

  function start(game: PlayGame, replacementGameId?: string) {
    if (busy) return;
    setSwap(null);
    setOpen(false);
    controls.run(game, "play", { fromPicker: true, replacementGameId });
  }
  const [device, setDevice] = useState<PickDevice>(bedtime ? "mac" : filters.deck !== "any" ? "deck" : "pc");
  const [minutes, setMinutes] = useState<SessionMinutes>(30);
  const [offset, setOffset] = useState(0);
  // Let the first Mac lookup finish once per board. Keep its results when
  // switching devices or closing the dialog. Bedtime already runs this check.
  const [lookup, setLookup] = useState(false);
  const mac = useMacListings(games, lookup);
  const loading = device === "mac" && (checking || mac.checking);
  const { picks, total } = open ? suggestGames(mac.items.filter(g => matchesPlayFilters(g, filters)), {
    device, minutes, offset, coop: filters.coop, bedtime,
  }) : { picks: [], total: 0 };
  const remaining = total - offset - picks.length;
  function chooseDevice(next: PickDevice) {
    setDevice(next);
    setOffset(0);
    if (next === "mac" && !bedtime && games.some(g => g.steamAppId != null && g.macSupported == null)) {
      setLookup(true);
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => {
      if (next) chooseDevice(filters.deck !== "any" ? "deck" : device);
      if (!next) setSwap(null);
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <Button type="button" disabled={busy} variant="outline" className="h-9 rounded-xl">
          <Dices className="text-primary" />Pick for me
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto rounded-2xl sm:max-w-xl sm:p-6">
        <DialogHeader className="gap-1 pr-6">
          <DialogTitle>What should I play?</DialogTitle>
          <DialogDescription>
            {bedtime ? "Mac picks from Bedtime." : device === "mac" ? "Includes your Bedtime list." : "From Now playing and Up next."}
            {" "}Steam links leave your lists alone. {controls.full ? "Swap" : "Start"} moves a pick to Now playing{device === "mac" && " and keeps any Bedtime entry"}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {!bedtime && (
            <fieldset>
              <legend className="sr-only">Device</legend>
              <div className="grid grid-cols-[1fr_1.45fr_1fr] rounded-xl bg-muted p-1">
                {devices.map(([value, label, Icon]) => (
                  <label className={choice} key={value}>
                    <input className="sr-only" type="radio" name="pick-device" checked={device === value}
                      onChange={() => chooseDevice(value)} />
                    <Icon className="size-4 max-[370px]:hidden" />{label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-muted-foreground">Time to play</legend>
            <div className="grid grid-cols-5 rounded-xl bg-muted p-1">
              {times.map(([value, label]) => (
                <label className={choice} key={label}>
                  <input className="sr-only" type="radio" name="pick-time" checked={minutes === value}
                    onChange={() => { setMinutes(value); setOffset(0); }} />{label}
                </label>
              ))}
            </div>
          </fieldset>
          {!!scope.length && <p className="text-xs text-muted-foreground">Using {scope.join(" · ")}</p>}
        </div>
        <div aria-live="polite" aria-atomic="true" aria-busy={!!loading} className="min-w-0">
          {!!picks.length && (
            <ol aria-label="Suggested games" className="divide-y border-y">
              {picks.map(({ game, forced, reason }) => (
                <li key={game.id}>
                  <Link href={`/games/${game.id}`} prefetch={false}
                    className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-muted/60 sm:gap-4">
                    <GameIdentityBanner steamAppId={game.steamAppId} title={game.title} className="w-24 rounded-md max-sm:hidden" />
                    <div className="grid min-w-0 flex-1 gap-1">
                      <h3 className="font-semibold leading-snug wrap-anywhere group-hover:text-primary">{game.title}</h3>
                      <p className="text-xs font-medium text-primary">{pickDetails(game, device, forced)}</p>
                      <p className="text-[13px] leading-snug text-muted-foreground">{reason}</p>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 empty:hidden pb-3 sm:pl-28">
                    <SteamShortcut game={game} device={device} />
                    {game.queueLocked ? (
                      <span className="text-xs text-muted-foreground">Queue spot locked</span>
                    ) : game.playable && !game.currentRotation && !game.coopRotation && (
                      <Button type="button" size="sm" disabled={busy}
                        aria-label={controls.full ? `Swap in ${game.title}` : `Start ${game.title} in Now playing`}
                        onClick={event => controls.full ? setSwap({ game, trigger: event.currentTarget }) : start(game)}>
                        {controls.full ? "Swap in…" : "Start"}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
          {loading && <p role="status" className="mt-2 text-sm text-muted-foreground">Checking Mac listings on Steam…</p>}
          {!loading && !picks.length && (
            <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
              No matching games. {bedtime ? "Only available Bedtime games with a Mac listing qualify."
                : scope.length ? "Try another device or clear your search and filters on the board."
                : device === "deck" ? "Only Verified or Playable games qualify."
                : device === "mac" ? "Only games with a Mac listing qualify. Unknown titles stay out."
                : "Add a game to Up next or Now playing."}
            </p>
          )}
          {!loading && total > 0 && total < PICK_COUNT && (
            <p className="mt-2 text-sm text-muted-foreground">Only {total === 1 ? "one game matches" : "two games match"} your choices.</p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-xs flex-[1_1_12rem] text-xs leading-relaxed text-muted-foreground">
            {device === "mac" && "A Mac listing doesn’t guarantee Apple silicon support. "}
            Time is a guide. Estimates cover the whole game.
          </p>
          {(offset > 0 || remaining > 0) && (
            <div className="ml-auto flex gap-2">
              {offset > 0 && (
                <Button variant="outline" size="icon-lg" aria-label="Previous picks" onClick={() => setOffset(offset - PICK_COUNT)}>
                  <ArrowLeft />
                </Button>
              )}
              {remaining > 0 && (
                <Button size="lg" disabled={!!loading} onClick={() => setOffset(offset + PICK_COUNT)}>
                  {remaining >= PICK_COUNT ? "Next three" : remaining === 2 ? "Last two" : "Last one"}<ArrowRight />
                </Button>
              )}
            </div>
          )}
        </div>
        {swap && (
          <ActionDialog dialog={{ kind: "replace", game: swap.game }} items={active} lists={getPlayLists(active)}
            returnToPicks={swap.trigger} close={() => setSwap(null)}
            controls={{ ...controls, run: (game, _, options) => start(game, options?.replacementGameId) }} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SteamShortcut({ game, device }: { game: PlayGame; device: PickDevice }) {
  const id = game.steamAppId;
  const [label, href] = device === "pc" && game.installed ? ["Launch", getSteamLaunchUrl(id)]
    : device === "pc" && (game.manualInstall || game.detectedInstalled === false) ? ["Install", getSteamInstallUrl(id)]
    : ["Open in Steam", getSteamLibraryUrl(id)];
  if (!href) return null;
  return (
    <Button asChild variant="outline" size="sm">
      <a href={href} aria-label={`${label} ${game.title}`}>{label}</a>
    </Button>
  );
}

function pickDetails(game: PlayGame, device: PickDevice, forced: boolean) {
  const place = device === "mac" && game.bedtimeRank != null ? (game.bedtimeTried ? "Bedtime" : "Untried in Bedtime")
    : forced ? "You picked this next" : game.queuePosition != null ? `Queue #${game.queuePosition}` : game.state;
  const support = device === "deck" ? [game.deck === "verified" ? "Deck Verified" : "Deck Playable", game.deckNote].filter(Boolean).join(" · ")
    : device === "mac" ? game.playedOnMac ? "Played on Mac" : "Mac listed"
    : game.installed ? "Installed on PC" : game.manualInstall || game.detectedInstalled === false ? "Needs install" : "Install unknown";
  const hours = game.finishHours;
  const estimate = hours == null ? null : `~${formatFinishHours(hours)} total`;
  return [place, game.personalInterest === "high" && "High interest", support, estimate].filter(Boolean).join(" · ");
}
