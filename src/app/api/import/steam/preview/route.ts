import { NextResponse } from "next/server";

import { requireUser } from "@/lib/auth";
import { getKnownSteamAppIds } from "@/lib/db/repository";
import { fetchSteamLibraryPreview } from "@/lib/steam/client";

export async function POST(request: Request) {
  const user = await requireUser();
  try {
    const body = (await request.json()) as { identifier?: unknown };
    const identifier = String(body.identifier ?? "").trim();
    const preview = await fetchSteamLibraryPreview(identifier, { knownAppIds: await getKnownSteamAppIds(user) });
    return NextResponse.json(preview);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Steam preview failed." },
      { status: 400 },
    );
  }
}
