import { getCurrentUser } from "@/lib/auth";
import { runScheduledSteamRefresh } from "@/lib/steam/scheduler";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ ok: false }, { status: 401 });

  // Require an explicit same-origin fetch. No account or user IDs come from the client.
  const mode = request.headers.get("x-steam-refresh");
  if (mode !== "manual" && mode !== "due") return Response.json({ ok: false }, { status: 400 });
  try {
    const result = await runScheduledSteamRefresh({ user, manual: mode === "manual" });
    const checked = result.results.reduce((sum, item) => sum + (item.achievements?.checked ?? 0), 0);
    const synced = result.results.reduce((sum, item) => sum + (item.achievements?.synced ?? 0), 0);
    return Response.json({
      ok: result.ok,
      refreshed: result.refreshedCount,
      ...(checked ? { achievements: { checked, synced } } : {}),
      added: result.results.reduce((count, item) => count + (item.addedCount ?? 0), 0),
    }, { status: result.ok ? 200 : 503 });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
