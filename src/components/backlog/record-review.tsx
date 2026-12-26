"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatMinutes } from "@/lib/backlog/format";
import { reviewLabels, reviewReasons, type ReviewReason } from "@/lib/backlog/record-review";
import type { GameSummary } from "@/lib/backlog/types";

export function RecordReview({ games }: { games: GameSummary[] }) {
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(12);
  const rows = useMemo(() => games.map(game => ({ game, reasons: reviewReasons(game) }))
    .filter(row => row.reasons.length)
    .sort((a, b) => {
      const keys = Object.keys(reviewLabels);
      return keys.indexOf(a.reasons[0]) - keys.indexOf(b.reasons[0]) ||
        b.game.playtimeMinutes - a.game.playtimeMinutes || a.game.title.localeCompare(b.game.title);
    }), [games]);
  if (!rows.length) return null;
  const matches = rows.filter(row => filter === "all" || row.reasons.some(reason => reason === filter));
  return (
    <details className="rounded-lg border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">Optional review · {rows.length} {rows.length === 1 ? "game" : "games"}</summary>
      <p className="my-2 text-muted-foreground">
        These differences can be intentional. Steam activity is separate from your status. Nothing changes when you review a game.
      </p>
      <select className="w-full max-w-full rounded border bg-background p-2 sm:w-auto" aria-label="Review reason"
        value={filter} onChange={event => { setFilter(event.target.value); setLimit(12); }}>
        <option value="all">All differences ({rows.length})</option>
        {(Object.keys(reviewLabels) as ReviewReason[]).map(key =>
          <option key={key} value={key}>{reviewLabels[key]} ({rows.filter(row => row.reasons.includes(key)).length})</option>)}
      </select>
      <ul key={filter} className="mt-2 max-h-80 divide-y overflow-auto">
        {matches.slice(0, limit).map(({ game, reasons }) => (
          <li key={game.id} className="grid gap-1 py-2 sm:grid-cols-2">
            <Link className="underline underline-offset-2" prefetch={false} href={`/games/${game.id}`}>{game.title}</Link>
            <span className="text-muted-foreground">{reasons.map(reason => reviewLabels[reason]).join(" · ")}
              {reasons.includes("played") && ` (${formatMinutes(game.playtimeMinutes)})`}</span>
          </li>
        ))}
      </ul>
      {!matches.length && <p>No games match this reason.</p>}
      {limit < matches.length && <button type="button" className="py-2 underline" onClick={() => setLimit(limit + 25)}>
        Show more ({matches.length - limit} remaining)
      </button>}
    </details>
  );
}
