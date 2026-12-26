"use client";

import { useState, useSyncExternalStore } from "react";
import { ClipboardCheck } from "lucide-react";

import { CheckInDialog } from "@/components/dashboard/check-in-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { decisionLabels, type CheckInEntry, type CheckInGame } from "@/lib/backlog/check-ins";
import { formatDateTime, formatMinutes } from "@/lib/backlog/format";

const subscribe = () => () => {};

function Entry({ entry }: { entry: CheckInEntry }) {
  const date = new Date(entry.date);
  // Render a stable date during hydration, then use the player's local time.
  const label = useSyncExternalStore(subscribe, () => formatDateTime(date), () => date.toISOString().slice(0, 10));
  const ratings = [
    entry.fun && `Fun ${entry.fun}/5`,
    entry.friction && `Friction ${entry.friction}/5`,
    entry.desire && `Desire to continue ${entry.desire}/5`,
  ].filter(Boolean).join(" · ");
  return (
    <article className="grid min-w-0 gap-1 text-sm wrap-anywhere">
      <div className="text-xs text-muted-foreground">
        <time dateTime={date.toISOString()}>{label}</time>
        {entry.minutes != null && <> · {formatMinutes(entry.minutes)} total</>}
      </div>
      <h3 className="font-medium text-primary">{decisionLabels[entry.decision]}</h3>
      {entry.milestone && <p className="font-medium">{entry.milestone}</p>}
      {entry.notes && <p className="whitespace-pre-wrap">{entry.notes}</p>}
      {ratings && <p className="mt-1 text-xs text-muted-foreground">{ratings}</p>}
    </article>
  );
}

export function CheckInHistory({ game, history }: { game: CheckInGame; history: CheckInEntry[] }) {
  // Keep the original game snapshot for stale checks during an editor refresh.
  const [draft, setDraft] = useState<CheckInGame | null>(null);
  const active = game.currentRotation || game.coopRotation;
  if (!active && !history.length && !draft) return null;
  return (
    <Card>
      <CardHeader className="items-center">
        <CardTitle>Check-ins</CardTitle>
        {active && (
          <CardAction>
            <Button type="button" variant="outline" onClick={() => setDraft(game)}>
              <ClipboardCheck />{game.checkInDue ? "Check-in due" : game.firstCheckIn ? "First check-in" : "Check in"}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid min-w-0 gap-3">
        {history.length ? <Entry entry={history[0]} /> : (
          <p className="text-sm text-muted-foreground">Record a milestone or decide whether to keep playing.</p>
        )}
        {history.length > 1 && (
          <details className="border-t pt-3">
            <summary className="cursor-pointer text-sm font-medium">Earlier check-ins ({history.length - 1})</summary>
            <div className="mt-3 grid gap-4">
              {history.slice(1).map(entry => <Entry key={entry.id} entry={entry} />)}
            </div>
          </details>
        )}
      </CardContent>
      {draft && <CheckInDialog game={draft} close={() => setDraft(null)} />}
    </Card>
  );
}
