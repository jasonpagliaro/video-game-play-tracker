"use client";

import { useEffect, useRef } from "react";
import { Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function DashboardGameSearch({ count, query, onSearch }: {
  count: number;
  query: string;
  onSearch: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey ||
        document.querySelector('[role="dialog"],[role="menu"],[role="listbox"],[data-dragging]') ||
        (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))) return;
      event.preventDefault();
      input.current?.focus();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  return (
    <div className="relative w-full sm:max-w-md sm:flex-[1_1_16rem]">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input ref={input} type="search" value={query} aria-label="Search all games" aria-keyshortcuts="/"
        placeholder={`Search ${count.toLocaleString("en-US")} ${count === 1 ? "game" : "games"} or Steam ID`}
        onChange={(e) => onSearch(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") onSearch(""); }}
        className="h-10 rounded-xl border-border pr-10 pl-10 max-[375px]:placeholder:text-sm max-sm:placeholder-shown:pr-3 dark:bg-card [&::-webkit-search-cancel-button]:hidden" />
      {query ? (
        <Button type="button" variant="ghost" size="icon-sm" className="absolute top-1/2 right-1.5 -translate-y-1/2"
          onClick={() => { onSearch(""); input.current?.focus(); }} aria-label="Clear search">
          <X />
        </Button>
      ) : (
        <kbd className="absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border px-1.5 text-xs text-muted-foreground sm:block">/</kbd>
      )}
    </div>
  );
}
