import { useState } from "react";
import { ArrowRight, Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { searchDashboardGames } from "@/lib/backlog/dashboard-search";
import { blockedPrerequisites } from "@/lib/backlog/deferrals";
import type { PlayGame, getPlayLists } from "@/lib/backlog/play-library";
import { autoSaveGameFieldAction, saveResumeNoteAction } from "@/server/actions/game-actions";
import { CheckInDialog } from "./check-in-dialog";
import { GameIdentityBanner } from "./game-identity-banner";
import type { Controls, GameDialog } from "./game-controls";

type Lists = ReturnType<typeof getPlayLists>;

export function ActionDialog({ dialog, close, controls, items, lists, returnToPicks }: {
  dialog: GameDialog;
  close: () => void;
  controls: Controls;
  items: PlayGame[];
  lists: Lists;
  returnToPicks?: HTMLButtonElement;
}) {
  const { run, busy } = controls;
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [position, setPosition] = useState(dialog.kind === "move" ? String(dialog.game.queuePosition) : "");
  const [note, setNote] = useState(dialog.kind === "resume" ? dialog.game.resumeNote ?? "" : dialog.kind === "note" ? dialog.game.note ?? "" : "");
  let title: string;
  let description: string;
  let content: React.ReactNode;

  if (dialog.kind === "check-in") return <CheckInDialog game={dialog.game} close={close} />;
  if (dialog.kind === "pick" || dialog.kind === "replace") {
    const incoming = dialog.kind === "replace" ? dialog.game : undefined;
    const outgoing = dialog.kind === "pick" ? dialog.outgoing : undefined;
    const coop = dialog.kind === "pick" && dialog.coop;
    const eligible = items.filter((g) => !g.missingFromSteam && (g.playable || (coop && g.currentRotation)));
    const queue = lists.queue.filter(g => !g.missingFromSteam);
    const candidates = incoming ? lists.active : filter.trim()
      ? searchDashboardGames(eligible, filter, { limit: 25 })
      : coop ? [...lists.active.filter(g => !g.missingFromSteam), ...queue, ...eligible.filter((g) => !g.currentRotation && g.queuePosition == null)].slice(0, 12)
      : queue.length ? queue.slice(0, 8) : eligible.filter((g) => g.playable && !g.later).slice(0, 8);
    title = coop ? "Add to co-op" : incoming ? "Swap in " + incoming.title : outgoing ? "Swap out " + outgoing.title : "Add to Now playing";
    description = coop ? "Move a game here from solo or your library. Co-op games have their own list and use no solo slots." : incoming
      ? `Choose a game to send to ${incoming.queuePosition ? "position #" + incoming.queuePosition : "the first available queue spot"}. Its notes and play history stay with it.`
      : outgoing ? "Pick a replacement. Your current game takes its queue spot, or takes the first available spot if the replacement isn’t in Up next. Notes and play history stay with it."
      : "Choose a game from your queue or search the whole library.";
    content = (
      <>
        {!incoming && (
          <Input type="search" aria-label="Find a replacement or new game" placeholder="Search your library"
            value={filter} onChange={(e) => setFilter(e.target.value)} className="h-10" />
        )}
        <div className="min-h-0 overflow-y-auto">
          {candidates.map((game) => (
            <button type="button" key={game.id} disabled={busy} onClick={() => run(incoming ?? game, coop ? "play_coop" : "play",
              { replacementGameId: incoming ? game.id : outgoing?.id })}
              className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-accent focus-visible:bg-accent">
              <GameIdentityBanner title={game.title} steamAppId={game.steamAppId} className="w-16 rounded-md" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-medium">{game.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{game.state} · {game.played}</span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-primary" />
            </button>
          ))}
          {!candidates.length && <p className="py-3 text-muted-foreground">No available games. Try another title.</p>}
        </div>
      </>
    );
  } else if (dialog.kind === "defer") {
    const game = dialog.game;
    const blocked = blockedPrerequisites(items, game.id);
    const eligible = [...lists.active, ...lists.coop, ...lists.queue, ...items.filter(g => g.queuePosition == null && !g.currentRotation && !g.coopRotation)]
      .filter(g => !blocked.has(g.id) && (g.currentRotation || g.coopRotation || (g.playable && !g.parked)));
    const choices = filter.trim() ? searchDashboardGames(eligible, filter, { limit: 25 }) : eligible.slice(0, 8);
    title = "Defer " + game.title;
    description = game.currentRotation || game.coopRotation
      ? "This game will leave your rotation. You can bring it back early from Later."
      : "Your queue spot stays reserved. You can bring the game back early from Later.";
    content = (
      <>
        <div className="flex flex-wrap gap-1.5">
          {[1, 7, 30].map(days => (
            <Button key={days} variant="outline" size="sm" disabled={busy} onClick={() => run(game, "snooze", { days })}>
              {days} {days === 1 ? "day" : "days"}
            </Button>
          ))}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(game, "weekend")}>Next weekend</Button>
        </div>
        <div className="grid gap-1">
          <h3 className="font-medium">After I finish</h3>
          <p className="text-xs text-muted-foreground">Returns when you mark the chosen game completed.</p>
        </div>
        <Input type="search" aria-label="Find an unfinished game" placeholder="Search unfinished games"
          value={filter} onChange={event => setFilter(event.target.value)} className="h-10" />
        <div className="min-h-20 overflow-y-auto">
          {choices.map(choice => (
            <button key={choice.id} disabled={busy} onClick={() => run(game, "after_game", { prerequisiteId: choice.id })}
              className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-accent focus-visible:bg-accent">
              <GameIdentityBanner title={choice.title} steamAppId={choice.steamAppId} className="w-16 rounded-md" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-medium">{choice.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{choice.state}</span>
              </span>
              <ArrowRight className="size-4 text-primary" />
            </button>
          ))}
          {!choices.length && <p className="py-2 text-sm text-muted-foreground">No eligible games found.</p>}
        </div>
      </>
    );
  } else if (dialog.kind === "move") {
    const game = dialog.game;
    const target = lists.queue[Number(position) - 1];
    const valid = target && !target.queueLocked && target.id !== game.id;
    title = "Move " + game.title;
    description = `Choose a spot from 1 to ${lists.queue.length} in Up next. Deferred games keep their places.`;
    content = (
      <form className="grid gap-3" onSubmit={(e) => {
        e.preventDefault();
        if (valid) run(game, Number(position) < game.queuePosition! ? "move_before" : "move_after", { targetGameId: target.id });
      }}>
        <Input aria-label="Queue position" type="number" required min={1} max={lists.queue.length}
          value={position} onFocus={(e) => e.target.select()} onChange={(e) => setPosition(e.target.value)} />
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {target?.queueLocked ? "This position is locked." : valid ?
            (Number(position) < game.queuePosition! ? "Before " : "After ") + target.title : "Currently #" + game.queuePosition}
        </p>
        <Button type="submit" disabled={!valid || busy}>Move game</Button>
      </form>
    );
  } else if (dialog.kind === "note" || dialog.kind === "resume") {
    const game = dialog.game;
    const resume = dialog.kind === "resume";
    title = game.title;
    description = resume ? "Where I left off. This appears on the game card when you come back. Your general notes stay separate."
      : "Leave yourself a note for next time. This also updates the notes on the game page.";
    content = (
      <form className="grid gap-3" action={async (form) => {
        setSaving(true);
        try {
          const result = resume
            ? await saveResumeNoteAction({ gameId: game.id, note, previous: game.resumeNote })
            : await autoSaveGameFieldAction({ gameId: game.id, field: "notes", value: String(form.get("notes")) });
          if (result.ok) close();
          else setError(result.message);
        } catch {
          setError("Couldn’t save the note. Try again.");
        } finally {
          setSaving(false);
        }
      }}>
        <Textarea name="notes" aria-label={resume ? "Where I left off" : "Game notes"} maxLength={resume ? 500 : undefined}
          placeholder={resume ? "Save slot, next goal, or who you played with" : undefined}
          className="min-h-32" value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p className="text-destructive" role="alert">{error}</p>}
        <Button type="submit" disabled={saving}><Check />{saving ? "Saving…" : "Save note"}</Button>
      </form>
    );
  } else {
    const action = dialog.kind === "finish" ? "Mark completed" : "Done for now";
    title = action + "?";
    description = `${dialog.game.title} will leave Now playing and move to Completed. Your notes and history will stay with the game.`;
    content = <Button disabled={busy} onClick={() => run(dialog.game, dialog.kind as "finish" | "done_for_now")}>{action}</Button>;
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) close(); }}>
      <DialogContent onCloseAutoFocus={(event) => {
        if (returnToPicks?.isConnected) {
          event.preventDefault();
          returnToPicks.focus({ preventScroll: true });
        }
      }} className="max-h-[85dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto p-5 sm:max-w-md">
        <DialogHeader className="pr-6">
          <DialogTitle className="text-lg leading-tight break-words">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {content}
        {returnToPicks && <Button variant="outline" onClick={close}>Back to picks</Button>}
      </DialogContent>
    </Dialog>
  );
}
