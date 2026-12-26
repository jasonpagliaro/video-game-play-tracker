import { reviewLabels, reviewReasons } from "@/lib/backlog/record-review";
import { CompletionTypeBadge, SlotBadge, StatusBadge, SyncStateBadge } from "@/components/badges/game-badges";
import { CheckInHistory } from "@/components/backlog/check-in-history";
import { GameDetailEditor } from "@/components/backlog/game-detail-editor";
import { GameProgressEvidence } from "@/components/backlog/game-progress-evidence";
import { PageHeader } from "@/components/backlog/page-header";
import { StatusHistoryTimeline } from "@/components/backlog/status-history-timeline";
import { BoardReturnLink } from "@/components/dashboard/board-navigation";
import { requireUser } from "@/lib/auth";
import { boardSessionKey } from "@/lib/backlog/board-session";
import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { getCheckInHistory } from "@/lib/db/check-ins";
import { getGame, getGames, getGameStatusHistory, getSettings } from "@/lib/db/repository";

export default async function GameDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const [game, settings, games, statusHistory, checkIns] = await Promise.all([
    getGame(user, id),
    getSettings(user),
    getGames(user),
    getGameStatusHistory(user, id),
    getCheckInHistory(user, id),
  ]);
  if (!game) {
    return (
      <div className="grid gap-4 p-4 lg:p-6">
        <PageHeader title="Game not found" />
        <BoardReturnLink gameId={id} sessionKey={boardSessionKey(user.id)} />
      </div>
    );
  }

  return (
    <div className="grid gap-4 p-4 lg:p-6">
      <BoardReturnLink gameId={id} sessionKey={boardSessionKey(user.id)} />
      <PageHeader title={game.title} description={game.steamAppId ? `Steam App ${game.steamAppId}` : "Manual or unmatched game"} />
      <div className="flex flex-wrap gap-2">
        <span className="text-sm">My status</span> <StatusBadge status={game.status} />
        <SlotBadge slot={game.backlogSlot} />
        <CompletionTypeBadge completionType={game.completionType} />
        <SyncStateBadge syncState={game.syncState} />
        {reviewReasons(game).filter(reason => reason !== "missing").map(reason => <span key={reason} className="text-xs text-muted-foreground">{reviewLabels[reason]}</span>)}
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(360px,34%)]">
        <GameDetailEditor
          key={`${game.id}-${game.updatedAt.toISOString()}`}
          game={game}
          settings={settings}
          activeGames={games.filter((item) => item.currentRotation)}
        />
        <div className="grid min-w-0 content-start gap-4">
          <CheckInHistory key={game.id} game={buildPlayLibrary([game], settings).items[0]} history={checkIns} />
          <GameProgressEvidence game={game} />
          <StatusHistoryTimeline history={statusHistory} />
        </div>
      </div>
    </div>
  );
}
