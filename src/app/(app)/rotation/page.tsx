import { BoardLink } from "@/components/dashboard/play-filters";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";

import { GameTable } from "@/components/backlog/game-table";
import { PageHeader } from "@/components/backlog/page-header";
import { RotationFillPanel } from "@/components/rotation/rotation-fill-panel";
import { Button } from "@/components/ui/button";
import { WarningPanel } from "@/components/warnings/warning-panel";
import { requireUser } from "@/lib/auth";
import { isCheckInDue, needsCheckInBaseline } from "@/lib/backlog/check-ins";
import { STATUS_LABELS } from "@/lib/backlog/constants";
import { summarizeWarnings } from "@/lib/backlog/warnings";
import { getGames, getSettings } from "@/lib/db/repository";

export default async function RotationPage() {
  const user = await requireUser();
  const [settings, games] = await Promise.all([getSettings(user), getGames(user)]);
  const active = games.filter(game => game.currentRotation)
    .sort((a, b) => (b.lastPlayed?.getTime() ?? 0) - (a.lastPlayed?.getTime() ?? 0));
  const full = active.length >= settings.maxActiveRotationCount;
  const now = new Date();
  const warnings = summarizeWarnings(games, settings, now)
    .filter(warning => warning.code.includes("rotation") || warning.code.includes("active"));
  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-4 p-4 lg:p-6">
      <PageHeader
        title="Manage rotation"
        description={`${active.length} of ${settings.maxActiveRotationCount} solo slots filled. Co-op is separate.`}
        actions={
          <Button asChild variant="outline" className="h-10">
            <BoardLink href="/" prefetch={false}><ArrowLeft />{full ? "Swap a game on Home" : "Back to Home"}</BoardLink>
          </Button>
        }
      />
      {warnings.length > 0 && <WarningPanel scope="rotation" warnings={warnings} />}
      {active.length > 0 && (
        <section aria-label="Active solo games" className="grid min-w-0 gap-2">
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {active.map(game => (
              <li key={game.id} className="min-w-0">
                <Link href={`/games/${game.id}`} prefetch={false}
                  className="flex h-full items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm hover:bg-accent">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-medium wrap-anywhere">{game.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {STATUS_LABELS[game.status]}
                      {game.syncState === "missing_from_latest_sync" && " · Missing from latest Steam sync"}
                      {isCheckInDue(game, settings, now) ? " · Check-in due" : needsCheckInBaseline(game, settings) && " · First check-in"}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <details className="min-w-0">
            <summary className="w-fit cursor-pointer py-2.5 text-sm font-medium text-primary hover:underline">
              Edit active games in table
            </summary>
            <GameTable games={active} settings={settings} view="rotation" />
          </details>
        </section>
      )}
      {!full && <RotationFillPanel games={games} settings={settings} />}
    </div>
  );
}
