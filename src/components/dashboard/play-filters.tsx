"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Monitor, SlidersHorizontal, Users, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EMPTY_FILTERS, type PlayFilters } from "@/lib/backlog/play-filters";
import { cn } from "@/lib/utils";

const lengths = [3, 5, 10, 20];
const deckChoices = [
  ["any", "Any"], ["verified", "Verified"], ["playable", "Playable+"],
] as const;

function queryFor(filters: PlayFilters, params = new URLSearchParams()) {
  for (const key of Object.keys(EMPTY_FILTERS)) params.delete(key);
  if (filters.installed) params.set("installed", "1");
  if (filters.coop) params.set("coop", "1");
  if (filters.deck !== "any") params.set("deck", filters.deck);
  if (filters.hours !== null) params.set("hours", String(filters.hours));
  const query = params.toString();
  return query ? "?" + query : "";
}

// Filtering never calls a server action. Keep the view on reload or Back
// without creating a history entry or saving a new preference for each tap.
export function usePlayFilters() {
  const params = useSearchParams();
  const deck = params?.get("deck");
  const hours = Number(params?.get("hours"));
  const filters: PlayFilters = {
    installed: params?.get("installed") === "1",
    coop: params?.get("coop") === "1",
    deck: deck === "verified" || deck === "playable" ? deck : "any",
    hours: lengths.includes(hours) ? hours : null,
  };

  function update(next: PlayFilters) {
    const { pathname, search, hash } = window.location;
    window.history.replaceState(null, "", pathname + queryFor(next, new URLSearchParams(search)) + hash);
  }
  const chips: { key: keyof PlayFilters; label: string }[] = [];
  if (filters.installed) chips.push({ key: "installed", label: "Installed" });
  if (filters.coop) chips.push({ key: "coop", label: "Co-op" });
  if (filters.deck !== "any") chips.push({ key: "deck", label: filters.deck === "verified" ? "Deck Verified" : "Deck Playable+" });
  if (filters.hours) chips.push({ key: "hours", label: `Up to ${filters.hours}h` });
  const query = queryFor(filters);
  const extras = query ? "&" + query.slice(1) : "";
  return { filters, chips, update, queueHref: "/queue" + query, homeHref: "/" + query,
    tableHref: "/queue?view=table" + extras, bedtimeHref: "/queue?view=bedtime" + extras,
    rotationHref: "/rotation" + query };
}

// Carry only known board filters, never the current view or arbitrary parameters.
export function BoardLink({ href, ...props }: ComponentProps<typeof Link>) {
  const paths = usePlayFilters();
  const target = href === "/" ? paths.homeHref : href === "/queue" ? paths.queueHref :
    href === "/rotation" ? paths.rotationHref : href === "/queue?view=bedtime" ? paths.bedtimeHref : href;
  return <Link {...props} href={target} />;
}

type FilterProps = {
  filters: PlayFilters;
  chips: ReturnType<typeof usePlayFilters>["chips"];
  onChange: (filters: PlayFilters) => void;
};

const selectedStyle = "border-primary/50 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary";
const option = "flex min-h-10 cursor-pointer items-center justify-center rounded-lg border border-transparent text-sm font-medium text-muted-foreground hover:text-foreground has-checked:border-primary/40 has-checked:bg-primary/10 has-checked:text-primary has-focus-visible:ring-2 has-focus-visible:ring-ring";

export function FilterMenu({ filters, chips, onChange, count, busy }: FilterProps & { count: number; busy: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" disabled={busy} aria-label="Filters" title="Filter games"
          className={cn("h-9 px-2 max-sm:min-w-9", chips.length > 0 && selectedStyle)}>
          <SlidersHorizontal className="size-4" />
          <span>Filters</span>
          {!!chips.length && <span className="text-xs tabular-nums">{chips.length}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} sideOffset={8} aria-label="Filter games"
        className="max-h-[var(--radix-popover-content-available-height)] w-[min(21rem,calc(100vw-24px))] gap-4 overflow-y-auto rounded-2xl p-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Filter games</h3>
          <Button size="sm" variant="ghost" className="-mr-1 text-muted-foreground" disabled={!chips.length}
            onClick={() => onChange(EMPTY_FILTERS)}>Reset</Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {([["installed", "Installed", Monitor], ["coop", "Co-op", Users]] as const).map(([key, label, Icon]) => (
            <Button key={key} variant="outline" aria-pressed={filters[key]}
              className={cn("h-10 justify-start", filters[key] && selectedStyle)}
              onClick={() => onChange({ ...filters, [key]: !filters[key] })}>
              <Icon />{label}{filters[key] && <Check className="ml-auto size-3.5" />}
            </Button>
          ))}
        </div>
        <fieldset>
          <legend className="mb-2 font-medium">Steam Deck</legend>
          <div className="grid grid-cols-3 rounded-xl bg-background/70 p-1">
            {deckChoices.map(([value, label]) => (
              <label key={value} className={option}>
                <input className="sr-only" type="radio" name="deck" checked={filters.deck === value}
                  onChange={() => onChange({ ...filters, deck: value })} />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">Playable+ includes Verified games.</p>
        </fieldset>
        <fieldset>
          <legend className="mb-2 font-medium">Total time to finish</legend>
          <div className="grid grid-cols-5 rounded-xl bg-background/70 p-1">
            {[null, ...lengths].map(hours => (
              <label key={hours ?? "any"} className={option}>
                <input className="sr-only" type="radio" name="hours" checked={filters.hours === hours}
                  aria-label={hours ? `Up to ${hours} hours` : "Any length"}
                  onChange={() => onChange({ ...filters, hours })} />
                {hours ? `≤${hours}h` : "Any"}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">Limits use saved or main story estimates and exclude open-ended games.</p>
        </fieldset>
        <Button size="lg" className="h-10" onClick={() => setOpen(false)}>
          <span aria-live="polite">Show {count} {count === 1 ? "game" : "games"}</span>
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function AppliedFilters({ filters, chips, onChange }: FilterProps) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Active filters">
      {chips.map(({ key, label }) => (
        <Button key={key} variant="secondary" size="sm" className="h-8 rounded-full text-xs"
          aria-label={`Remove ${label} filter`}
          onClick={() => onChange({ ...filters, [key]: EMPTY_FILTERS[key] })}>
          {label}<X className="size-3.5" />
        </Button>
      ))}
      <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" title="Clear filters to reorder games"
        onClick={() => onChange(EMPTY_FILTERS)}>
        Clear filters
      </Button>
    </div>
  );
}
