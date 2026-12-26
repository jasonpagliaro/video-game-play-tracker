import { GameTable } from "@/components/backlog/game-table";
import { PageHeader } from "@/components/backlog/page-header";
import { requireUser } from "@/lib/auth";
import { getGames, getSettings } from "@/lib/db/repository";

export default async function BacklogPage() {
  const user = await requireUser();
  const [settings, games] = await Promise.all([getSettings(user), getGames(user)]);
  return (
    <div className="grid gap-4 p-4 lg:p-6">
      <PageHeader title="Library" description="Filter your games or select several to edit together." />
      <GameTable games={games} settings={settings} />
    </div>
  );
}
