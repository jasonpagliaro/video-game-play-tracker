import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentUser, runScheduledSteamRefresh } = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  runScheduledSteamRefresh: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/steam/scheduler", () => ({ runScheduledSteamRefresh }));

import { POST } from "@/app/api/import/steam/refresh/route";

const user = { id: "signed-in", email: null };
function request(mode: string) {
  return new Request("https://example.com/api/import/steam/refresh", {
    method: "POST",
    headers: { "x-steam-refresh": mode },
    body: JSON.stringify({ userId: "different-user", manual: true }),
  });
}

describe("saved Steam profile refresh", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue(user);
    runScheduledSteamRefresh.mockResolvedValue({
      ok: true, refreshedCount: 1, results: [{ steamid64: "private", addedCount: 2 }],
    });
  });

  it("rejects signed-out requests and unsupported modes", async () => {
    getCurrentUser.mockResolvedValueOnce(null);
    expect((await POST(request("manual"))).status).toBe(401);
    expect((await POST(request("all"))).status).toBe(400);
    expect(runScheduledSteamRefresh).not.toHaveBeenCalled();
  });

  it.each(["manual", "due"])("scopes %s checks to the signed-in user", async (mode) => {
    const response = await POST(request(mode));
    expect(runScheduledSteamRefresh).toHaveBeenCalledWith({ user, manual: mode === "manual" });
    expect(await response.json()).toEqual({ ok: true, refreshed: 1, added: 2 });
  });

  it("returns aggregate achievement counts without exposing profiles", async () => {
    runScheduledSteamRefresh.mockResolvedValueOnce({
      ok: true, refreshedCount: 2, results: [
        { steamid64: "private", achievements: { checked: 2, synced: 1 } },
        { steamid64: "other", achievements: { checked: 1, synced: 1 } },
      ],
    });
    expect(await (await POST(request("manual"))).json()).toEqual({
      ok: true, refreshed: 2, added: 0, achievements: { checked: 3, synced: 2 },
    });
  });

  it("keeps internal errors out of the browser", async () => {
    runScheduledSteamRefresh.mockRejectedValueOnce(new Error("internal query details"));
    const response = await POST(request("due"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false });
  });
});
