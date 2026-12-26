"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Hash } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PlayGame } from "@/lib/backlog/play-library";

export const tabs = { queue: "Up next", later: "Later", recent: "Recently added", inbox: "Inbox", review: "Review skips" } as const;
export type Tab = keyof typeof tabs;
type View = { tab: Tab; query: string; limit: number; pickerId?: string };
type Anchor = { id: string; index: number };
type Visit = View & Anchor & { href: string };

// Store only browsing context per tab and account. Never persist a selection,
// pending edit, swap target or game metadata.
function read(key: string): Visit | null {
  try {
    const visit = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (visit && typeof visit.href === "string" && /^\/(?:queue)?(?:\?[a-z0-9=&]+)?$/.test(visit.href) &&
      typeof visit.tab === "string" && Object.hasOwn(tabs, visit.tab) &&
      (visit.pickerId === undefined || visit.pickerId === visit.id) &&
      typeof visit.query === "string" && typeof visit.id === "string" &&
      Number.isSafeInteger(visit.limit) && visit.limit > 0 &&
      Number.isSafeInteger(visit.index) && visit.index >= -1) return visit;
  } catch { /* Storage is optional in private browsing. */ }
  return null;
}

const subscribe = () => () => {};

export function BoardReturnLink({ gameId, sessionKey }: { gameId: string; sessionKey: string }) {
  const destination = useSyncExternalStore(subscribe, () => {
    const visit = read(sessionKey);
    return visit?.id === gameId ? (visit.pickerId ? "picks:" : "") + visit.href : null;
  }, () => null);
  const fromPicker = destination?.startsWith("picks:");
  const href = fromPicker ? destination?.slice(6) : destination;
  return (
    <Link href={href ?? "/backlog"} replace={!!href} prefetch={false}
      className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-primary">
      <ArrowLeft className="size-4" />
      {!href ? "Back to backlog" : fromPicker ? "Back to picks" : href.startsWith("/queue?view=bedtime") ? "Back to Bedtime" :
        href.startsWith("/queue") ? "Back to queue" : "Back to Home"}
    </Link>
  );
}

const rowSelector = "[data-list-game], [data-bedtime-game]";
const gameLink = 'a[href^="/games/"]';

function focusGame(root: HTMLElement, { id, index }: Anchor) {
  const rows = Array.from(root.querySelectorAll<HTMLElement>(rowSelector));
  const row = rows.find(row => (row.dataset.listGame ?? row.dataset.bedtimeGame) === id);
  const card = Array.from(root.querySelectorAll<HTMLAnchorElement>("article " + gameLink))
    .find(link => link.getAttribute("href") === "/games/" + id);
  const link = row?.querySelector<HTMLElement>(gameLink);
  const target = (index < 0 ? card ?? link : link ?? card) ??
    rows[Math.min(index, rows.length - 1)]?.querySelector<HTMLElement>(gameLink) ??
    root.querySelector<HTMLElement>('input[type="search"], a[href]');
  if (!target) return;
  const details = target.closest("details");
  if (details) details.open = true;
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: "center" });
}

export function useBoardNavigation({ sessionKey, href, tab, query, limit, results, restore, expand }: View & {
  sessionKey: string; href: string; results: PlayGame[];
  restore: (view: View) => void; expand: (limit: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<Anchor | null>(null);

  function save(origin?: HTMLElement) {
    const row = origin?.closest<HTMLElement>(rowSelector);
    const link = origin?.matches(gameLink) ? origin : origin?.querySelector(gameLink);
    const id = row?.dataset.listGame ?? row?.dataset.bedtimeGame ?? link?.getAttribute("href")?.slice("/games/".length) ?? "";
    const index = row ? results.findIndex(game => game.id === id) : -1;
    const visit: Visit = { href, tab, query, limit, id, index,
      ...(link?.hasAttribute("data-picker-game") && { pickerId: id }) };
    try { window.sessionStorage.setItem(sessionKey, JSON.stringify(visit)); } catch { /* Continue navigation. */ }
  }

  function onClickCapture(event: MouseEvent) {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>(gameLink) : null;
    if (link && !link.target && !link.hasAttribute("download")) save(link);
  }

  // The sidebar and mobile menu live outside the board. Remember the current
  // list when crossing to another board or taking a detour to its tools.
  const carryView = useEffectEvent((event: globalThis.MouseEvent) => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        href.startsWith("/queue?view=bedtime")) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!link || link.target || link.origin !== window.location.origin ||
        !["/", "/queue", "/rotation"].includes(link.pathname)) return;
    const params = new URLSearchParams(link.search);
    const detour = params.has("view") || link.pathname === "/rotation";
    params.delete("view");
    const path = link.pathname === "/rotation" ? "/" : link.pathname;
    const target = path + (params.size ? "?" + params.toString() : "");
    if (target === href && !detour) return;
    const row = detour && limit > 25 ? Array.from(ref.current?.querySelectorAll<HTMLElement>(rowSelector) ?? [])
      .find(el => el.getBoundingClientRect().bottom > 0) : null;
    const id = row?.dataset.listGame ?? "";
    const view: Visit = { href: target, tab: tab === "review" && path === "/" ? "queue" : tab,
      query, limit: path === "/queue" ? Math.max(limit, 25) : limit, id,
      index: id ? results.findIndex(game => game.id === id) : -1 };
    try { window.sessionStorage.setItem(sessionKey + ":transfer", JSON.stringify(view)); } catch { /* Optional. */ }
  });
  useEffect(() => {
    document.addEventListener("click", carryView, true);
    return () => document.removeEventListener("click", carryView, true);
  }, []);

  const rememberViewport = useEffectEvent(() => {
    const rows = Array.from(ref.current?.querySelectorAll<HTMLElement>(rowSelector + ", article") ?? []);
    const visible = rows.filter(row => {
      const rect = row.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight;
    });
    save(visible.find(row => row.contains(document.activeElement)) ?? visible[0]);
  });
  useEffect(() => {
    window.addEventListener("pagehide", rememberViewport);
    return () => window.removeEventListener("pagehide", rememberViewport);
  }, []);

  const resume = useEffectEvent((visit: Visit) => {
    restore(visit);
    if (visit.id && !visit.pickerId) setPending(visit);
  });
  useLayoutEffect(() => {
    const visit = read(sessionKey);
    const transferKey = sessionKey + ":transfer";
    const transfer = href.startsWith("/queue?view=bedtime") ? null : read(transferKey);
    if (!visit && !transfer) return;
    const frame = requestAnimationFrame(() => {
      try {
        window.sessionStorage.removeItem(sessionKey);
        if (transfer) window.sessionStorage.removeItem(transferKey);
      } catch { /* Read-only storage. */ }
      if (visit?.href === href) resume(visit);
      else if (transfer?.href === href) resume(transfer);
    });
    return () => cancelAnimationFrame(frame);
  }, [sessionKey, href]);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!pending || !root) return;
    // Resolve against today's filtered order. If the original game is gone,
    // use its former row, or the last remaining row in a shorter list.
    const index = pending.index >= 0 ? results.findIndex(game => game.id === pending.id) : -1;
    const finish = () => {
      if (index >= limit) {
        expand(index + 1);
        return;
      }
      focusGame(root, pending);
      setPending(null);
    };
    if (href.startsWith("/queue?view=bedtime") && !root.querySelector("[data-bedtime-board]")) {
      const observer = new MutationObserver(() => {
        if (root.querySelector("[data-bedtime-board]")) { observer.disconnect(); finish(); }
      });
      observer.observe(root, { childList: true, subtree: true });
      return () => observer.disconnect();
    }
    const frame = requestAnimationFrame(finish);
    return () => cancelAnimationFrame(frame);
  }, [pending, href, limit, results, expand]);

  function jump(index: number) {
    const game = results[index];
    if (!game) return;
    expand(Math.max(limit, Math.ceil((index + 1) / 25) * 25));
    setPending({ id: game.id, index });
  }
  return { ref, onClickCapture, jump };
}

export function QueueJump({ count, jump }: { count: number; jump: (index: number) => void }) {
  const [open, setOpen] = useState(false);
  const submitted = useRef(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" className="h-9 px-2" aria-label="Jump to position" title="Jump to position">
          <Hash className="size-4" /><span>Jump</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Jump to position" className="w-60 p-4"
        onCloseAutoFocus={event => {
          if (submitted.current) event.preventDefault();
          submitted.current = false;
        }}>
        <form className="grid gap-2" onSubmit={event => {
          event.preventDefault();
          const position = Number(new FormData(event.currentTarget).get("position"));
          if (!Number.isInteger(position) || position < 1 || position > count) return;
          submitted.current = true;
          setOpen(false);
          jump(position - 1);
        }}>
          <label htmlFor="jump-position" className="font-medium">Jump to position (1–{count})</label>
          <div className="flex gap-2">
            <Input id="jump-position" type="number" name="position" inputMode="numeric" min={1} max={count} required />
            <Button type="submit">Go</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
