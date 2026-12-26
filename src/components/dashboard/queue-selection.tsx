import { useEffect, useState } from "react";
import { Archive, ArrowDownToLine, ArrowUpToLine, Clock3, Keyboard, ListChecks, Lock, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { PlayGame } from "@/lib/backlog/play-library";
import type { Controls } from "./game-controls";
import { GameIdentityBanner } from "./game-identity-banner";

const MAX_BATCH = 100;
type List = "queue" | "later" | null;
type Selection = ReturnType<typeof useQueueSelection>;

export function useQueueSelection(list: List, visible: PlayGame[], controls: Controls) {
  const [chosen, setChosen] = useState<{ list: List; ids: string[] } | null>(null);
  const [help, setHelp] = useState(false);
  // Changing lists or entering search ends selection. Paginating keeps existing picks.
  if (chosen && chosen.list !== list) setChosen(null);
  const active = !!chosen && chosen.list === list;
  const eligible = visible.filter((game) => game.playable && !game.queueLocked && !game.missingFromSteam);
  const selected = active ? eligible.filter((game) => chosen.ids.includes(game.id)) : [];
  const available = new Set(eligible.map((game) => game.id));
  const ids = new Set(selected.map((game) => game.id));
  const page = eligible.slice(0, MAX_BATCH);
  const all = page.length > 0 && page.every((game) => ids.has(game.id));
  const { busy } = controls;
  function toggle(id: string) {
    if (!list || busy || !available.has(id)) return;
    if (ids.has(id)) setChosen({ list, ids: [...ids].filter((value) => value !== id) });
    else if (ids.size < MAX_BATCH) setChosen({ list, ids: [...ids, id] });
  }
  function toggleAll() {
    if (list && !busy) setChosen({ list, ids: all ? [] : page.map((g) => g.id) });
  }
  function submit(command: Parameters<Controls["bulk"]>[1], days?: number) {
    if (busy || !selected.length) return;
    controls.bulk(selected, command, days);
    setChosen(null);
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey ||
        document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-dragging]') ||
        (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable],[role=textbox]"))) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (active && key === "a" && !event.shiftKey) {
          event.preventDefault();
          if (!all && !event.repeat) toggleAll();
        }
        return;
      }
      if (key === "?" && (list || document.querySelector('[aria-keyshortcuts="?"]'))) { setHelp(true); return; }
      if (key === "escape" && active) { setChosen(null); return; }
      if (event.shiftKey || !list || busy || !["j", "k", "x"].includes(key)) return;
      const focusable = '[data-grip], [role="checkbox"]:not(:disabled), a, button:not(:disabled)';
      const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-list-game]"))
        .filter((row) => row.querySelector(focusable));
      const index = rows.findIndex((row) => row.contains(document.activeElement));
      if (key === "x") {
        const row = rows[index];
        if (!row || event.repeat) return;
        toggle(row.dataset.listGame!);
        requestAnimationFrame(() => row.querySelector<HTMLElement>('[role="checkbox"]')?.focus());
      } else {
        const next = key === "j" ? index + 1 : index === -1 ? rows.length - 1 : index - 1;
        const target = rows[next]?.querySelector<HTMLElement>(focusable);
        target?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });

  return {
    list, active, available, ids, all, busy, toggle, toggleAll, submit, help, setHelp, filtered: controls.filtered,
    start: () => setChosen({ list, ids: [] }), close: () => setChosen(null),
  };
}

export function QueueCheck({ game, selection }: { game: PlayGame; selection: Selection }) {
  const checked = selection.ids.has(game.id);
  const eligible = selection.available.has(game.id);
  return (
    <label className="flex min-w-0 flex-1 items-center gap-3 py-1 has-enabled:cursor-pointer">
      {eligible ? (
        <Checkbox aria-label={`Select ${game.title}`} checked={checked} className="mx-1 size-5 scroll-mt-28"
          disabled={selection.busy || (!checked && selection.ids.size >= MAX_BATCH)}
          onCheckedChange={() => selection.toggle(game.id)} />
      ) : (
        <span title="Unavailable for group edits" className="mx-1.5 text-muted-foreground"><Lock className="size-4" /></span>
      )}
      <GameIdentityBanner title={game.title} steamAppId={game.steamAppId} className="w-16 rounded-md" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{game.title}</span>
        <span className="text-xs text-muted-foreground">{game.state}{game.missingFromSteam && " · Missing from latest Steam sync"}{game.queueLocked && " · Locked"}</span>
      </span>
    </label>
  );
}

const shortcuts = [
  ["/", "Search your library"],
  ["J / K", "Focus the next or previous game"],
  ["↑ / ↓", "Move a focused queue grip up or down"],
  ["Enter", "Set the position of a focused queue grip"],
  ["X", "Select or deselect the focused game"],
  ["Ctrl / ⌘ + A", "Select visible games in selection mode"],
  ["Esc", "Cancel a drag, selection or search"],
  ["?", "Show these shortcuts"],
];

export function QueueToolbar({ selection: s }: { selection: Selection }) {
  const disabled = !s.ids.size || s.busy;
  return (
    <>
      {!s.active ? (
        <div className="ml-auto flex items-center gap-1">
          {!!s.list && !!s.available.size && (
            <Button variant="ghost" size="sm" className="h-9 max-sm:px-1.5" disabled={s.busy}
              onClick={s.start} aria-label="Select games" title="Select games">
              <ListChecks className="size-4" /><span className="hidden sm:inline">Select</span>
            </Button>
          )}
          <Button variant="ghost" size="icon" className="hidden text-muted-foreground sm:inline-flex"
            onClick={() => s.setHelp(true)} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" aria-keyshortcuts="?">
            <Keyboard />
          </Button>
        </div>
      ) : (
        <div className="sticky top-1 z-20 mb-2 flex flex-wrap items-center gap-1 rounded-xl border bg-popover p-2 shadow-lg"
          role="group" aria-label="Edit selected games">
          <label className="flex min-h-9 cursor-pointer items-center gap-2 px-2 text-sm">
            <Checkbox checked={s.all} onCheckedChange={s.toggleAll} disabled={s.busy || !s.available.size}
              aria-label={s.available.size > MAX_BATCH ? `Select first ${MAX_BATCH} visible games` : "Select all visible games"} className="size-5" />
            {s.available.size > MAX_BATCH ? `First ${MAX_BATCH}` : "All visible"}
          </label>
          <span className="mr-auto text-xs text-muted-foreground" aria-live="polite">{s.ids.size} selected</span>
          <Button size="sm" variant="ghost" className="h-9 sm:order-last" onClick={s.close}>Cancel</Button>
          <div className="flex flex-wrap items-center gap-1 max-sm:w-full [&_button]:h-9 max-[375px]:[&_button]:px-1.5">
            {s.list === "later" ? (
              <Button size="sm" disabled={disabled} onClick={() => s.submit("return")}><RotateCcw />Back to queue</Button>
            ) : (
              <>
                {!s.filtered && <>
                  <Button size="sm" variant="secondary" disabled={disabled} onClick={() => s.submit("move_to_top")}
                    aria-label="Move selected to top"><ArrowUpToLine />Top</Button>
                  <Button size="sm" variant="secondary" disabled={disabled} onClick={() => s.submit("move_to_bottom")}
                    aria-label="Move selected to bottom"><ArrowDownToLine />Bottom</Button>
                </>}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="secondary" disabled={disabled}><Clock3 />Defer</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    {[1, 7, 30].map((days) => (
                      <DropdownMenuItem key={days} className="min-h-9" onSelect={() => s.submit("snooze", days)}>
                        Defer {days} {days === 1 ? "day" : "days"}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button size="sm" variant="secondary" disabled={disabled} onClick={() => s.submit("park")}><Archive />Park</Button>
              </>
            )}
          </div>
        </div>
      )}
      <Dialog open={s.help} onOpenChange={s.setHelp}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>On Home, drag a grip onto a game to swap, onto Add game to start, or into Up next to pause. Locked games stay in place.</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3">
            {shortcuts.map(([key, label]) => (
              <div key={key} className="contents">
                <dt><kbd className="rounded-md border bg-muted px-2 py-1 text-xs">{key}</kbd></dt>
                <dd>{label}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );
}
