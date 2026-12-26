import { GameTable } from "@/components/backlog/game-table";
import { PageHeader } from "@/components/backlog/page-header";
import { RotationFillPanel } from "@/components/rotation/rotation-fill-panel";
import { WarningPanel } from "@/components/warnings/warning-panel";
import { requireUser } from "@/lib/auth";
import { summarizeWarnings } from "@/lib/backlog/warnings";
import { getGames, getSettings } from "@/lib/db/repository";

export default async function RotationPage() {
  const user = await requireUser();
  const [settings, games] = await Promise.all([getSettings(user), getGames(user)]);
  const active = games.filter((game) => game.currentRotation);
  return (
    <div className="grid gap-4 p-4 lg:p-6">
      <PageHeader
        title="Manage rotation"
        description={`${active.length} of ${settings.maxActiveRotationCount} games active`}
      />
      <WarningPanel scope="rotation" warnings={summarizeWarnings(games, settings).filter((warning) => warning.code.includes("rotation") || warning.code.includes("active"))} />
      <RotationFillPanel games={games} settings={settings} title="Add from Next Up" />
      {active.length > 0 && <GameTable games={active} settings={settings} view="rotation" />}
    </div>
  );
}
