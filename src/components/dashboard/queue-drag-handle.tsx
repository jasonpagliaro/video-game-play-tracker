import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { GripVertical } from "lucide-react";

import type { PlayGame } from "@/lib/backlog/play-library";
import type { Controls } from "./game-controls";

type Target = {
  element: HTMLElement;
  label: string;
  edge?: "top" | "bottom";
  commit: () => void;
};
type Preview = { x: number; y: number; target: Target | null };

type BedtimeHandle = {
  busy: boolean;
  position: number;
  onMove: (target: PlayGame) => void;
  onPick: () => void;
};

// A Bedtime drag never receives the actions that change the main queue.
type HandleProps = { game: PlayGame; queue: PlayGame[] } & (
  | { controls: Controls; bedtime?: never }
  | { bedtime: BedtimeHandle; controls?: never }
);

export function QueueDragHandle({ game, queue, controls, bedtime }: HandleProps) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  const busy = (bedtime ?? controls).busy;
  const playing = !bedtime && game.currentRotation;

  // Cancel on a refreshed library, another pending action, or a list change.
  useEffect(() => () => cancel.current?.(), [game, busy]);

  function begin(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || busy || cancel.current) return;
    const handle: HTMLButtonElement = event.currentTarget;
    const parent = handle.closest<HTMLElement>(bedtime ? "[data-bedtime-board]" : "[data-play-board]");
    if (!parent) return;
    const board = parent;
    const { pointerId, clientX: startX, clientY: startY } = event;
    const listeners = new AbortController();
    const { signal } = listeners;
    let x = startX;
    let y = startY;
    let frame = 0;
    let dragging = false;
    suppressClick.current = false;

    // Capture keeps the gesture alive outside the handle. Hit-test separately
    // so scrolling under a stationary finger also changes the destination.
    function destination(): Target | null {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !board.contains(hit)) return null;
      if (bedtime) {
        const row = hit.closest<HTMLLIElement>("li[data-bedtime-game]");
        if (!row || !board.contains(row)) return null;
        const target = queue[row.value - 1];
        if (!target || target.id !== row.dataset.bedtimeGame || target.id === game.id) return null;
        return {
          element: row, label: "#" + row.value, edge: row.value < bedtime.position ? "top" : "bottom",
          commit: () => bedtime.onMove(target),
        };
      }
      const { run } = controls;
      if (playing) {
        const empty = hit.closest<HTMLElement>("[data-pause-first]");
        if (empty) return { element: empty, label: "Pause", commit: () => run(game, "pause") };
      } else {
        const card = hit.closest<HTMLElement>("[data-swap-game]");
        if (card) {
          const replacementGameId = card.dataset.swapGame;
          return { element: card, label: "Swap", commit: () => run(game, "play", { replacementGameId }) };
        }
        const open = hit.closest<HTMLElement>("[data-start-game]");
        if (open && !controls.full) return { element: open, label: "Start", commit: () => run(game, "play") };
      }
      const row = hit.closest<HTMLLIElement>("li[data-list-game]");
      if (!row) return null;
      const target = queue[row.value - 1];
      if (!target || target.id !== row.dataset.listGame || target.queueLocked || target.id === game.id) return null;
      const before = playing || row.value < game.queuePosition!;
      return {
        element: row, label: (playing ? "Pause #" : "#") + row.value, edge: before ? "top" : "bottom",
        commit: () => run(game, playing ? "pause" : before ? "move_before" : "move_after", { targetGameId: target.id }),
      };
    }

    function paint() {
      const bounds = board.getBoundingClientRect();
      const edge = 64;
      let scroll = 0;
      if (x >= bounds.left && x <= bounds.right && y >= Math.max(0, bounds.top) && y <= Math.min(window.innerHeight, bounds.bottom)) {
        if (y < edge && bounds.top < 0) scroll = -Math.ceil((edge - y) / 4);
        if (y > window.innerHeight - edge && bounds.bottom > window.innerHeight) {
          scroll = Math.ceil((y - window.innerHeight + edge) / 4);
        }
      }
      if (scroll) window.scrollBy(0, scroll);
      setPreview({ x, y, target: destination() });
      frame = scroll ? requestAnimationFrame(paint) : 0;
    }

    function schedule() {
      if (dragging && !frame) frame = requestAnimationFrame(paint);
    }

    function stop() {
      listeners.abort();
      if (frame) cancelAnimationFrame(frame);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      cancel.current = null;
      setPreview(null);
    }

    handle.setPointerCapture(pointerId);
    cancel.current = stop;
    handle.addEventListener("pointermove", (e) => {
      if (e.pointerId !== pointerId) return;
      x = e.clientX;
      y = e.clientY;
      if (!dragging && Math.hypot(x - startX, y - startY) < 5) return;
      dragging = true;
      suppressClick.current = true;
      schedule();
    }, { signal });
    handle.addEventListener("pointerup", (e) => {
      if (e.pointerId !== pointerId) return;
      x = e.clientX;
      y = e.clientY;
      const target = dragging ? destination() : null;
      stop();
      target?.commit();
    }, { signal });
    for (const type of ["pointercancel", "lostpointercapture"] as const) {
      handle.addEventListener(type, (e) => { if (e.pointerId === pointerId) stop(); }, { signal });
    }
    window.addEventListener("blur", stop, { signal });
    window.addEventListener("scroll", schedule, { signal });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        suppressClick.current = true;
        stop();
      }
    }, { signal });
  }

  const target = preview?.target;
  return (
    <>
      <button type="button" data-grip aria-disabled={busy}
        className={`grid w-8 shrink-0 touch-none cursor-grab place-items-center rounded-lg select-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing aria-disabled:cursor-wait ${
          playing ? "absolute top-1 left-1 z-10 h-8 bg-black/60 text-white hover:bg-black/80" :
            "-ml-2 -mr-1 h-10 text-muted-foreground hover:bg-muted hover:text-foreground sm:-mr-3"
        }`}
        aria-label={bedtime ? `Reorder ${game.title} in Bedtime` : playing ? `Drag ${game.title} to Up next` : `Drag ${game.title} to reorder`}
        title={bedtime ? "Drag or use the arrow keys to reorder Bedtime. Click to choose a position." :
          playing ? "Drag to a queue position to pause, or click to swap" : "Drag to reorder or to Now playing. Click for position, or use the arrow keys."}
        aria-keyshortcuts={playing ? undefined : "ArrowUp ArrowDown"}
        data-dragging={preview ? "true" : undefined}
        onPointerDown={begin}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (!busy && (!e.detail || !suppressClick.current)) {
            if (bedtime) bedtime.onPick();
            else controls.show(playing ? { kind: "pick", outgoing: game } : { kind: "move", game });
          }
        }}
        onKeyDown={(e) => {
          if (playing || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          const up = e.key === "ArrowUp";
          if (busy || cancel.current) return;
          if (bedtime) {
            const target = queue[bedtime.position - 1 + (up ? -1 : 1)];
            if (target) bedtime.onMove(target);
          } else if (game.id !== (up ? controls.first : controls.last)) {
            controls.run(game, up ? "promote" : "demote");
          }
        }}>
        <GripVertical className="size-5" />
      </button>
      {preview && createPortal(
        <div aria-hidden="true" className="pointer-events-none fixed z-50 flex w-60 items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-xl"
          style={{ left: Math.max(8, Math.min(preview.x + 12, window.innerWidth - 248)), top: preview.y > 60 ? preview.y - 52 : preview.y + 16 }}>
          <GripVertical className="size-4 shrink-0 text-primary" />
          <span className="truncate font-semibold">{game.title}</span>
          {target && <span className="ml-auto shrink-0 text-primary tabular-nums">{target.label}</span>}
        </div>, document.body,
      )}
      {target && createPortal(
        <span aria-hidden="true" className={target.edge ?
          `pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-primary ${target.edge === "top" ? "top-0" : "bottom-0"}` :
          "pointer-events-none absolute inset-0 z-20 rounded-[inherit] bg-primary/15 ring-2 ring-primary ring-inset"} />,
        target.element,
      )}
    </>
  );
}
