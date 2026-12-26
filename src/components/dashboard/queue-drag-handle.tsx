import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { GripVertical } from "lucide-react";

import type { PlayGame } from "@/lib/backlog/play-library";
import type { Controls } from "./game-controls";

type Target = { row: HTMLLIElement; game: PlayGame; command: "move_before" | "move_after" };
type Preview = { x: number; y: number; target: Target | null };

export function QueueDragHandle({ game, queue, controls }: {
  game: PlayGame;
  queue: PlayGame[];
  controls: Controls;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  const { busy, first, last, run, show } = controls;

  // Cancel on a refreshed library, another pending action, or a list change.
  useEffect(() => () => cancel.current?.(), [game, busy]);

  function begin(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || busy || cancel.current) return;
    const handle: HTMLButtonElement = event.currentTarget;
    const parent = handle.closest("ol");
    if (!parent) return;
    const list = parent;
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
      const row = document.elementFromPoint(x, y)?.closest("li");
      if (!row || row.parentElement !== list) return null;
      const target = queue[row.value - 1];
      if (!target || target.queueLocked || target.id === game.id) return null;
      return { row, game: target, command: row.value < game.queuePosition! ? "move_before" : "move_after" };
    }

    function paint() {
      const bounds = list.getBoundingClientRect();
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
      if (target) run(game, target.command, { targetGameId: target.game.id });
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
      <button type="button" aria-disabled={busy}
        className="-ml-2 -mr-1 grid h-10 w-8 shrink-0 touch-none cursor-grab place-items-center rounded-lg text-muted-foreground select-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing aria-disabled:cursor-wait sm:-mr-3"
        aria-label={`Drag ${game.title} to reorder`} title="Drag to reorder, click to set position, or use the arrow keys"
        aria-keyshortcuts="ArrowUp ArrowDown"
        data-dragging={preview ? "true" : undefined}
        onPointerDown={begin}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          if (!busy && (!e.detail || !suppressClick.current)) show({ kind: "move", game });
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const up = e.key === "ArrowUp";
          if (!busy && !cancel.current && game.id !== (up ? first : last)) run(game, up ? "promote" : "demote");
        }}>
        <GripVertical className="size-5" />
      </button>
      {preview && createPortal(
        <div aria-hidden="true" className="pointer-events-none fixed z-50 flex w-60 items-center gap-2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-xl"
          style={{ left: Math.max(8, Math.min(preview.x + 12, window.innerWidth - 248)), top: preview.y > 60 ? preview.y - 52 : preview.y + 16 }}>
          <GripVertical className="size-4 shrink-0 text-primary" />
          <span className="truncate font-semibold">{game.title}</span>
          {target && <span className="ml-auto text-primary tabular-nums">#{target.row.value}</span>}
        </div>, document.body,
      )}
      {target && createPortal(
        <span aria-hidden="true" className={`pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-primary ${target.command === "move_before" ? "top-0" : "bottom-0"}`} />,
        target.row,
      )}
    </>
  );
}
