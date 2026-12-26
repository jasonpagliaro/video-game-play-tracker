"use client";

import { useRef, useState, type FormEvent } from "react";
import { Archive, Check, CircleStop, Pause, Play, Trophy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { decisionLabels, type CheckInDecision, type CheckInGame } from "@/lib/backlog/check-ins";
import { formatDate, formatMinutes } from "@/lib/backlog/format";
import { saveCheckInAction } from "@/server/actions/game-actions";

const choices = [
  ["continue", Play], ["pause", Pause], ["park", Archive], ["complete", Trophy], ["dnf", CircleStop],
] as const;
const ratingFields = [["fun", "Fun"], ["friction", "Friction"], ["desire", "Desire to continue"]] as const;
type Ratings = Partial<Record<typeof ratingFields[number][0], number>>;

export function CheckInDialog({ game, close }: { game: CheckInGame; close: () => void }) {
  const [decision, setDecision] = useState<CheckInDecision>("continue");
  const [reason, setReason] = useState("");
  const [ratings, setRatings] = useState<Ratings>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const rotation = game.coopRotation ? "Co-op" : "Now playing";
  const effects = {
    continue: `Stays in ${rotation}. Your queue stays in order.`,
    pause: `Leaves ${rotation} and goes to the end of your main queue.`,
    park: `Leaves ${rotation} and moves to Later for review.`,
    complete: `Leaves ${rotation} and releases games waiting for you to finish this one.`,
    dnf: `Leaves ${rotation} and moves to Dropped. Games waiting for completion stay deferred.`,
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || (decision === "dnf" && !reason.trim())) return;
    const form = new FormData(event.currentTarget);
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveCheckInAction({
        gameId: game.id, expectedStatus: game.status, expectedCoop: game.coopRotation,
        expectedLastId: game.checkIn?.id ?? null, decision,
        milestone: String(form.get("milestone")).trim() || undefined,
        notes: String(form.get("notes")).trim() || undefined,
        ...(decision === "dnf" && { reason: reason.trim() }),
        ...ratings,
      });
      if (result.ok) close();
      else setError(result.message);
    } catch {
      setError("Couldn’t confirm this check-in. Try again or check the game’s history.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending.current) close(); }}>
      <DialogContent showCloseButton={!saving}
        className="max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-2xl sm:max-w-md sm:p-5">
        <DialogHeader className="gap-1 pr-6">
          <DialogTitle className="leading-snug wrap-anywhere">Check in · {game.title}</DialogTitle>
          <DialogDescription>
            {formatMinutes(game.playtimeMinutes)} played
            {game.checkIn && <> · Last check-in {formatDate(new Date(game.checkIn.date))}</>}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} aria-busy={saving}>
          <fieldset disabled={saving} className="grid min-w-0 gap-3">
            <legend className="sr-only">What’s next?</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {choices.map(([value, Icon]) => (
                <label key={value} className="flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-1 text-center text-sm font-medium first:col-span-2 hover:bg-muted has-checked:border-primary/60 has-checked:bg-primary/10 has-checked:text-primary has-focus-visible:ring-2 has-focus-visible:ring-ring">
                  <input type="radio" name="decision" value={value} checked={decision === value}
                    onChange={() => setDecision(value)} className="sr-only" />
                  <Icon className="size-4 shrink-0 max-[360px]:hidden" />{decisionLabels[value]}
                </label>
              ))}
            </div>
            <p aria-live="polite" className="text-sm text-muted-foreground">{effects[decision]}</p>
            {decision === "dnf" && (
              <label className="grid gap-1.5 font-medium">
                Reason for stopping
                <Input required maxLength={240} className="h-10 font-normal" value={reason}
                  onChange={event => setReason(event.target.value)} />
              </label>
            )}
            <label className="grid gap-1.5 font-medium">
              Milestone
              <Input name="milestone" maxLength={120} className="h-10 font-normal" placeholder="Optional, e.g. reached chapter 4" />
            </label>
            <label className="grid gap-1.5 font-medium">
              Check-in notes
              <Textarea name="notes" maxLength={500} rows={2} className="max-h-32 font-normal" placeholder="Optional thoughts about this session" />
            </label>
            <details className="border-y py-2.5">
              <summary className="cursor-pointer text-sm font-medium">Rate this session</summary>
              <p className="mt-2 text-xs text-muted-foreground">1 is low, 5 is high. Tap a rating again to clear it.</p>
              {ratingFields.map(([key, label]) => (
                <div key={key} role="group" aria-label={label} className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-sm">{label}</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map(n => (
                      <Button key={n} type="button" size="icon-lg" variant={ratings[key] === n ? "default" : "outline"}
                        aria-pressed={ratings[key] === n} onClick={() => setRatings(prev => ({
                          ...prev, [key]: prev[key] === n ? undefined : n,
                        }))}>{n}</Button>
                    ))}
                  </div>
                </div>
              ))}
            </details>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              <Button type="button" size="lg" variant="ghost" onClick={close}>Cancel</Button>
              <Button type="submit" size="lg" disabled={saving || (decision === "dnf" && !reason.trim())}>
                <Check />{saving ? "Saving…" : "Save check-in"}
              </Button>
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
