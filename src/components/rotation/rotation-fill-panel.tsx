import type { ReactNode } from "react";
import Link from "next/link";
import { BoardLink } from "@/components/dashboard/play-filters";
import { CircleSlash, ParkingCircle, Plus, RotateCw, SkipForward, TriangleAlert } from "lucide-react";

import { DeckPlayabilityBadge, DeckPlayabilitySummary } from "@/components/dashboard/deck-playability";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PendingSubmitButton } from "@/components/ui/pending-submit-button";
import { isQueueEligible } from "@/lib/backlog/queue";
import { LocalDate } from "@/components/backlog/local-date";
import { formatMinutes } from "@/lib/backlog/format";
import {
  getOpenRotationSlots,
  getRotationFillCandidates,
  isRotationSkipActive,
  requiresRotationDecision,
} from "@/lib/backlog/rotation-fill";
import type { AppSettings, GameSummary } from "@/lib/backlog/types";
import {
  addRotationSuggestionToRotationAction,
  fillRotationFromQueueAction,
  markGameWontCompleteFromSuggestionAction,
  parkGameForLaterAction,
  skipRotationSuggestionAction,
} from "@/server/actions/game-actions";

export function RotationFillPanel({
  games,
  settings,
  title = "Suggestions from Up next",
}: {
  games: GameSummary[];
  settings: AppSettings;
  title?: string;
}) {
  const now = new Date();
  const openSlots = getOpenRotationSlots(games, settings);
  if (openSlots <= 0) return null;

  const candidates = getRotationFillCandidates(games, settings, {
    now,
    limit: Math.max(1, openSlots),
  });
  const positions = new Map(games
    .filter(game => game.queueRank != null && isQueueEligible(game) && !isRotationSkipActive(game, now))
    .sort((a, b) => a.queueRank! - b.queueRank!)
    .map((game, i) => [game.id, i + 1]));
  const skippedCount = games.filter((game) => game.queueRank != null && isRotationSkipActive(game, now)).length;

  return (
    <Card className="min-w-0 rounded-xl">
      <CardHeader className="grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <CardTitle><h2>{title}</h2></CardTitle>
        <CardDescription>
          {openSlots} open {openSlots === 1 ? "slot" : "slots"}{skippedCount ? ` · ${skippedCount} deferred` : ""}
          {candidates.length > 0 && (
            <span className="mt-1 block">
              Suggestions balance categories across the full queue. Moving a game here keeps its status.
              {" "}Start on Home marks a game In Progress.
            </span>
          )}
        </CardDescription>
        {candidates.length > 1 && (
          <form action={fillRotationFromQueueAction} className="sm:col-start-2 sm:row-span-2 sm:row-start-1">
            <PendingSubmitButton className="h-10 max-sm:w-full" pendingLabel="Filling...">
              <RotateCw />
              Fill {candidates.length} slots
            </PendingSubmitButton>
          </form>
        )}
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-3">
        {candidates.length ? (
          candidates.map((game) => (
            <RotationSuggestionRow
              key={game.id}
              game={game}
              position={positions.get(game.id)!}
              settings={settings}
            />
          ))
        ) : (
          <div className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
            No queued games are available for rotation right now.{" "}
            <BoardLink href="/queue" className="text-primary underline underline-offset-4">Open queue</BoardLink>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function RotationSuggestionRow({
  game,
  position,
  settings,
}: {
  game: GameSummary;
  position: number;
  settings: AppSettings;
}) {
  const decisionRequired = requiresRotationDecision(game, settings);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border border-border/70 p-3 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center">
      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant="secondary" className="font-mono">
            Up next #{position}
          </Badge>
          {decisionRequired ? (
            <Badge variant="destructive" className="gap-1">
              <TriangleAlert className="h-3.5 w-3.5" />
              Decision due
            </Badge>
          ) : null}
          <Link href={`/games/${game.id}`} prefetch={false} className="min-w-0 font-medium wrap-anywhere underline-offset-4 hover:underline">
            {game.title}
          </Link>
          <DeckPlayabilityBadge game={game} />
        </div>
        <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span>Skipped {game.rotationSkipCount}/{settings.rotationSkipLimit}</span>
          <span>{game.steamAppId ? "Steam" : "Playtime"} {formatMinutes(game.playtimeMinutes)}</span>
          {game.lastPlayed && <span>Last played <LocalDate date={game.lastPlayed} /></span>}
        </div>
        <DeckPlayabilitySummary game={game} className="mt-1" />
      </div>
      <div role="group" aria-label={`Rotation options for ${game.title}`}
        className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&_button]:h-10 max-sm:[&_button]:w-full max-sm:[&_button]:px-1 max-sm:[&_button]:text-xs max-[390px]:[&_svg]:hidden">
        <GameActionForm action={addRotationSuggestionToRotationAction} gameId={game.id}>
          <PendingSubmitButton size="sm" className="gap-1" pendingLabel="Adding...">
            <Plus className="h-3.5 w-3.5" />
            Add to rotation
          </PendingSubmitButton>
        </GameActionForm>
        {!decisionRequired ? (
          <GameActionForm action={skipRotationSuggestionAction} gameId={game.id}>
            <PendingSubmitButton size="sm" variant="outline" className="gap-1" pendingLabel="Skipping...">
              <SkipForward className="h-3.5 w-3.5" />
              Skip {settings.rotationSkipCooldownDays}d
            </PendingSubmitButton>
          </GameActionForm>
        ) : null}
        <GameActionForm action={parkGameForLaterAction} gameId={game.id}>
          <PendingSubmitButton size="sm" variant="outline" className="gap-1" pendingLabel="Parking...">
            <ParkingCircle className="h-3.5 w-3.5" />
            Park
          </PendingSubmitButton>
        </GameActionForm>
        <GameActionForm action={markGameWontCompleteFromSuggestionAction} gameId={game.id}>
          <PendingSubmitButton size="sm" variant="ghost" className="gap-1" pendingLabel="Marking...">
            <CircleSlash className="h-3.5 w-3.5" />
            Won&apos;t complete
          </PendingSubmitButton>
        </GameActionForm>
      </div>
    </div>
  );
}

function GameActionForm({
  action,
  gameId,
  children,
}: {
  action: (formData: FormData) => void | Promise<void>;
  gameId: string;
  children: ReactNode;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="gameId" value={gameId} />
      {children}
    </form>
  );
}
