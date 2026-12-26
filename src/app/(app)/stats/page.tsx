import { DashboardActiveHealth } from "@/components/dashboard/dashboard-active-health";
import { DashboardGameCard } from "@/components/dashboard/dashboard-game-card";
import { DashboardOverviewStrip } from "@/components/dashboard/dashboard-overview-strip";
import { DashboardQueueRow } from "@/components/dashboard/dashboard-queue-row";
import { DashboardQueueStatus } from "@/components/dashboard/dashboard-queue-status";
import { requireUser } from "@/lib/auth";
import { getDashboardSummary } from "@/lib/backlog/dashboard";
import { isRotationSkipActive } from "@/lib/backlog/rotation-fill";
import { getGames, getSettings } from "@/lib/db/repository";

export default async function StatsPage() {
  const user = await requireUser();
  const [settings, games] = await Promise.all([getSettings(user), getGames(user)]);
  const summary = getDashboardSummary(games, settings);
  const upcoming = summary.queuedGames.filter((g) => !isRotationSkipActive(g)).slice(0, summary.queue.windowSize);
  return (
    <div className="grid gap-5 p-4 lg:p-7">
      <h1 className="text-2xl font-semibold">Library stats</h1>
      <DashboardOverviewStrip summary={summary} settings={settings} />
      <DashboardActiveHealth summary={summary} settings={settings} />
      <DashboardQueueStatus summary={summary} />
      <h2 className="text-lg font-semibold">Now playing</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {summary.activeGames.map((game) => <DashboardGameCard key={game.id} game={game} variant="active" />)}
      </div>
      <h2 className="text-lg font-semibold">Up next</h2>
      {upcoming.map((game, index) => <DashboardQueueRow key={game.id} game={game} position={index + 1} />)}
    </div>
  );
}
