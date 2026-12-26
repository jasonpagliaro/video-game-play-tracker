import { BoardLink } from "@/components/dashboard/play-filters";
import { GameTable } from "@/components/backlog/game-table";
import { PageHeader } from "@/components/backlog/page-header";
import { PlayBoard } from "@/components/dashboard/play-board";
import { QueueBalancePanel } from "@/components/queue/queue-balance-panel";
import { WarningPanel } from "@/components/warnings/warning-panel";
import { requireUser } from "@/lib/auth";
import { boardSessionKey } from "@/lib/backlog/board-session";
import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { summarizeWarnings } from "@/lib/backlog/warnings";
import { getGames, getSettings } from "@/lib/db/repository";

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requireUser();
  const [settings, games] = await Promise.all([getSettings(user), getGames(user)]);
  const { view } = await searchParams;
  if (view !== "table") {
    return <PlayBoard library={buildPlayLibrary(games, settings)} sessionKey={boardSessionKey(user.id)}
      queuePage bedtime={view === "bedtime"} />;
  }
  const queued = games.filter((game) => game.queueRank != null).sort((a, b) => (a.queueRank ?? 0) - (b.queueRank ?? 0));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4 lg:p-6">
      <BoardLink href="/queue" className="text-sm text-primary hover:underline">Back to queue</BoardLink>
      <PageHeader title="Sort and bulk edit" description="This table includes the full queue. Preview a sort before applying it. Locked, pinned, deferred and missing games keep their places." />
      <WarningPanel scope="queue" warnings={summarizeWarnings(games, settings).filter((warning) => warning.code.includes("queue"))} />
      <QueueBalancePanel games={games} />
      <GameTable games={queued} settings={settings} view="queue" showQueueControls rotationGames={games.filter((g) => g.currentRotation)} />
    </div>
  );
}
