import { PlayBoard } from "@/components/dashboard/play-board";
import { SteamSyncStatus } from "@/components/dashboard/steam-sync-status";
import { requireUser } from "@/lib/auth";
import { boardSessionKey } from "@/lib/backlog/board-session";
import { buildPlayLibrary } from "@/lib/backlog/play-library";
import { getGames, getSettings } from "@/lib/db/repository";

export default async function DashboardPage() {
  const user = await requireUser();
  const [settings, games] = await Promise.all([getSettings(user), getGames(user)]);
  return (
    <PlayBoard library={buildPlayLibrary(games, settings)} sessionKey={boardSessionKey(user.id)}
      sync={<SteamSyncStatus user={user} settings={settings} />} />
  );
}
