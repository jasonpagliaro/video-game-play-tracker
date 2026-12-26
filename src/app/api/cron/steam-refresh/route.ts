import { getCronSecret } from "@/lib/env";
import { runScheduledSteamRefresh } from "@/lib/steam/scheduler";
import { refreshMainStoryTimes } from "@/lib/steam/durations";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(request: Request) {
  const cronSecret = getCronSecret();
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runScheduledSteamRefresh();
    const durations = await refreshMainStoryTimes().catch(() => {
      console.warn("Main story estimates unavailable. Keeping the previous results.");
      return "retry";
    });
    return Response.json({ ...result, durations }, { status: result.ok ? 200 : 503 });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "Scheduled Steam refresh failed." },
      { status: 500 },
    );
  }
}
