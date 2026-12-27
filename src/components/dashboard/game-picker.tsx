import { formatFinishHours } from "@/lib/backlog/playtime-metrics";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { readPicker, rememberPicker, type PickerView } from "@/lib/backlog/picker-context";
import { ArrowLeft, ArrowRight, ChevronRight, Dices, Gamepad2, Laptop, Monitor, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { EMPTY_FILTERS, matchesPlayFilters, type PlayFilters } from "@/lib/backlog/play-filters";
import { getPlayLists, type PlayGame } from "@/lib/backlog/play-library";
import { PICK_COUNT, PICK_INTENTS, suggestGames, type PickDevice, type PickIntent } from "@/lib/backlog/play-suggestions";
import { getSteamInstallUrl, getSteamLaunchUrl, getSteamLibraryUrl } from "@/lib/steam/assets";
import type { Controls } from "./game-controls";
import { ActionDialog } from "./game-dialog";
import { GameIdentityBanner } from "./game-identity-banner";
import { useMacListings } from "./use-mac-listings";

const intentLabels = {
  balanced: "Balanced", continue: "Continue", new: "Something new", surprise: "Surprise me",
} satisfies Record<PickIntent, string>;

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
  scope?: { label: string; remove: () => void }[];
  sessionKey?: string;
  returnId?: string;
  onReturned?: () => void;
  bedtime?: boolean;
  checking?: boolean;
};

export function GamePicker({ games, controls, active, busy, filters = EMPTY_FILTERS, scope = [], bedtime, checking,
  sessionKey = "board:local", returnId, onReturned }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [swap, setSwap] = useState<{ game: PlayGame; trigger: HTMLButtonElement } | null>(null);

  function start(game: PlayGame, replacementGameId?: string) {
    if (busy) return;
    setSwap(null);
    setOpen(false);
    controls.run(game, "play", { fromPicker: true, replacementGameId });
  }
  const key = sessionKey + (bedtime ? ":bedtime-picks" : ":picks");
  const scopeKey = JSON.stringify(scope.map(chip => chip.label));
  const content = useRef<HTMLDivElement>(null);
  const explicit = useRef(false);
  const [view, setView] = useState<PickerView>({
    device: bedtime ? "mac" : filters.deck !== "any" ? "deck" : "pc", minutes: 30, intent: "balanced", seed: 0, offset: 0, scope: scopeKey,
  });
  const [anchorId, setAnchorId] = useState<string>();
  const { device, minutes, intent, seed } = view;
  const [lookup, setLookup] = useState(false);
  const mac = useMacListings(games, lookup);
  const loading = device === "mac" && (checking || mac.checking);
  const { picks, total, offset } = open ? suggestGames(mac.items.filter(g => matchesPlayFilters(g, filters)), {
    device, minutes, intent, seed, offset: view.scope === scopeKey ? view.offset : 0,
    anchorId, coop: filters.coop, bedtime,
  }) : { picks: [], total: 0, offset: 0 };
  const remaining = total - offset - picks.length;

  function change(next: PickerView, preferenceChanged = false, anchor?: string) {
    if (next.device === "mac" && !bedtime && games.some(g => g.steamAppId != null && g.macSupported == null)) {
      setLookup(true);
    }
    if (preferenceChanged) explicit.current = true;
    setView(next);
    setAnchorId(anchor);
    rememberPicker(key, next, preferenceChanged);
  }

  function show(id?: string) {
    const fallback: PickerView = !explicit.current && view.scope !== scopeKey && !bedtime
      ? { ...view, device: filters.deck !== "any" ? "deck" : "pc" } : view;
    const next = readPicker(key, scopeKey, fallback);
    change({ ...next, device: bedtime ? "mac" : next.device }, false, id);
    setOpen(true);
  }

  const restore = useEffectEvent((id: string) => {
    show(id);
    onReturned?.();
  });
  useEffect(() => {
    if (!returnId) return;
    const frame = requestAnimationFrame(() => restore(returnId));
    return () => cancelAnimationFrame(frame);
  }, [returnId]);

  function choose(next: Partial<PickerView>) {
    change({ ...view, scope: scopeKey, offset: 0, ...next }, "device" in next || "minutes" in next);
    if (content.current) content.current.scrollTop = 0;
  }

  function handleIntentChange(value: PickIntent) {
    // Only an explicit request starts a new shuffle. Renders and Back reuse it.
    choose({ intent: value, seed: value === "surprise" ? window.crypto.getRandomValues(new Uint32Array(1))[0] : 0 });
  }

  return (
    <Dialog open={open} onOpenChange={next => {
      if (next) show();
      else {
        rememberPicker(key, { ...view, scope: scopeKey, offset });
        setSwap(null);
        setOpen(false);
      }
    }}>
      <DialogTrigger asChild>
        <Button type="button" disabled={busy} variant="outline" className="h-9 rounded-xl">
          <Dices className="text-primary" />Pick for me
        </Button>
      </DialogTrigger>
      <DialogContent ref={content} className="max-h-[92dvh] grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto rounded-2xl sm:max-w-xl sm:p-6"
        onOpenAutoFocus={event => {
          if (!anchorId) return;
          const target = Array.from(content.current?.querySelectorAll<HTMLElement>("[data-picker-game]") ?? [])
            .find(link => link.dataset.pickerGame === anchorId);
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}>
        <DialogHeader className="gap-1 pr-6 text-left">
          <DialogTitle>What should I play?</DialogTitle>
          <DialogDescription className="text-xs">
            {bedtime ? "Mac games in Bedtime" : device === "mac" ? "Now playing, Up next and Bedtime" : "Now playing and Up next"}
            {filters.coop && " \u00b7 Co-op only"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 gap-2">
          <fieldset className="min-w-0">
            <legend className="sr-only">What are you in the mood for?</legend>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-[1fr_1fr_1.45fr_1.2fr]">
              {PICK_INTENTS.map(value => (
                <label key={value} className="flex min-h-10 cursor-pointer items-center justify-center rounded-lg border px-1 text-center text-xs font-medium text-muted-foreground hover:text-foreground has-checked:border-primary/50 has-checked:bg-primary/10 has-checked:text-primary has-focus-visible:ring-2 has-focus-visible:ring-ring sm:text-sm">
                  <input className="sr-only" type="radio" name="pick-intent" checked={intent === value}
                    onChange={() => handleIntentChange(value)} />
                  {intentLabels[value]}
                </label>
              ))}
            </div>
          </fieldset>
          {!bedtime && (
            <fieldset>
              <legend className="sr-only">Device</legend>
              <div className="grid grid-cols-[1fr_1.45fr_1fr] rounded-xl bg-muted p-1">
                {devices.map(([value, label, Icon]) => (
                  <label className={choice} key={value}>
                    <input className="sr-only" type="radio" name="pick-device" checked={device === value}
                      onChange={() => choose({ device: value })} />
                    <Icon className="size-4 max-[370px]:hidden" />{label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset>
            <legend className="mb-1 text-xs font-medium text-muted-foreground">Time for this session</legend>
            <div className="grid grid-cols-5 rounded-xl bg-muted p-1">
              {times.map(([value, label]) => (
                <label className={choice} key={label}>
                  <input className="sr-only" type="radio" name="pick-time" checked={minutes === value}
                    onChange={() => choose({ minutes: value })} />{label}
                </label>
              ))}
            </div>
          </fieldset>
          {intent === "surprise" && total > (picks[0]?.forced ? 2 : 1) && (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              Shuffled picks
              <Button size="sm" variant="outline" onClick={() => handleIntentChange("surprise")} disabled={!!loading}>
                <Dices />Shuffle again
              </Button>
            </div>
          )}
          {!!scope.length && <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Board filters">
            {scope.map(({ label, remove }) => (
              <Button key={label} variant="secondary" size="sm" className="h-auto min-h-9 max-w-full rounded-full text-xs"
                aria-label={`Remove ${label} from board and picks`} onClick={() => {
                  setAnchorId(undefined);
                  remove();
                  if (content.current) content.current.scrollTop = 0;
                }}>
                <span className="truncate">{label}</span><X className="size-3.5" />
              </Button>
            ))}
          </div>}
        </div>
        <div aria-live="polite" aria-atomic="true" aria-busy={!!loading} className="min-w-0">
          {!!picks.length && (
            <ol aria-label="Suggested games" className="divide-y border-y">
              {picks.map(({ game, forced, reason, label }) => (
                <li key={game.id}>
                  <Link href={`/games/${game.id}`} prefetch={false} data-picker-game={game.id}
                    className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-muted/60 sm:gap-4">
                    <GameIdentityBanner steamAppId={game.steamAppId} title={game.title} className="w-24 rounded-md max-sm:hidden" />
                    <div className="grid min-w-0 flex-1 gap-1">
                      <h3 className="font-semibold leading-snug wrap-anywhere group-hover:text-primary">{game.title}</h3>
                      <p className="text-xs font-medium text-primary">{pickDetails(game, device, forced, filters.coop)}</p>
                      <p className="text-[13px] leading-snug text-muted-foreground">
                        {label && <span className="font-medium text-foreground">{label}{" \u00b7 "}</span>}{reason}
                      </p>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                  </Link>
                  <div className="flex flex-wrap items-center gap-2 empty:hidden pb-3 sm:pl-28">
                    <SteamShortcut game={game} device={device} />
                    {game.queueLocked ? (
                      <span className="text-xs text-muted-foreground">Queue spot locked</span>
                    ) : game.playable && !game.currentRotation && !game.coopRotation && (
                      <Button type="button" size="sm" className="max-sm:h-10 max-sm:px-4" disabled={busy}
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
              No matching games. {intent === "continue" ? "No return point matches these choices. Try Balanced or change your filters."
                : intent === "new" ? "No unplayed games match these choices. Try Balanced or change your filters."
                : bedtime ? "Only available Bedtime games with a Mac listing qualify."
                : scope.length ? "Remove a filter above or try another device."
                : device === "deck" ? "Only Verified or Playable games qualify."
                : device === "mac" ? "Only games with a Mac listing qualify. Unknown titles stay out."
                : "Add a game to Up next or Now playing."}
            </p>
          )}
          {!loading && total > 0 && total < PICK_COUNT && (
            <p className="mt-2 text-sm text-muted-foreground">Only {total === 1 ? "one game matches" : "two games match"} your choices.</p>
          )}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {device === "mac" && "A Mac listing doesn't guarantee Apple silicon support. "}
          Steam shortcuts leave your lists alone. Only {controls.full ? "Swap" : "Start"} changes Now playing.
        </p>
        {(offset > 0 || remaining > 0) && (
          <div className="sticky -bottom-4 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t bg-popover py-2 sm:-bottom-6">
            <span aria-live="polite" className="text-xs text-muted-foreground tabular-nums">
              {picks.length === 1 ? offset + 1 : `${offset + 1}\u2013${offset + picks.length}`} of {total} matches
            </span>
            <div className="ml-auto flex gap-1">
              {offset > 0 && (
                <Button variant="outline" size="icon-lg" aria-label="Previous picks" onClick={() => choose({ offset: offset - PICK_COUNT })}>
                  <ArrowLeft />
                </Button>
              )}
              {remaining > 0 && (
                <Button className="h-10 px-3" disabled={!!loading} onClick={() => choose({ offset: offset + PICK_COUNT })}>
                  {remaining >= PICK_COUNT ? "Next three" : remaining === 2 ? "Last two" : "Last one"}<ArrowRight />
                </Button>
              )}
            </div>
          </div>
        )}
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
    <Button asChild variant="outline" size="sm" className="max-sm:h-10 max-sm:px-4">
      <a href={href} aria-label={`${label} ${game.title}`}>{label}</a>
    </Button>
  );
}

function pickDetails(game: PlayGame, device: PickDevice, forced: boolean, coop: boolean) {
  const place = device === "mac" && game.bedtimeRank != null ? (game.bedtimeTried ? "Bedtime" : "Untried in Bedtime")
    : forced ? "You picked this next" : game.queuePosition != null ? `Queue #${game.queuePosition}` : game.state;
  const support = device === "deck" ? [game.deck === "verified" ? "Deck Verified" : "Deck Playable", game.deckNote].filter(Boolean).join(" · ")
    : device === "mac" ? game.playedOnMac ? "Played on Mac" : "Mac listed"
    : game.installed ? "Installed on PC" : game.manualInstall || game.detectedInstalled === false ? "Needs install" : "Install unknown";
  const access = !coop ? null : game.coopAccess === "online" ? "Online co-op listed" :
    game.coopAccess === "local" ? "Local co-op listed" : "Co-op type unknown";
  const hours = game.finishHours;
  const estimate = hours == null ? null : `~${formatFinishHours(hours)} total`;
  return [place, game.personalInterest === "high" && "High interest", support, game.vrOnly && "VR required", access, estimate].filter(Boolean).join(" · ");
}
