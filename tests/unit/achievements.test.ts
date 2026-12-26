import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ACHIEVEMENT_BATCH_SIZE, fetchAchievements } from "@/lib/steam/achievements";

const owner = "76561197960287930";
const ids = Array.from({ length: 20 }, (_, i) => i + 1);
const first = { apiname: "FIRST", achieved: 1 };
const locked = { apiname: "SECOND", achieved: 0 };
const stats = { success: true, steamID: owner, achievements: [first, locked] };
const response = (playerstats: unknown, status = 200) => Response.json({ playerstats }, { status });

beforeEach(() => vi.stubEnv("STEAM_API_KEY", "test-key"));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Steam achievement checks", () => {
  it("uses the requested owner and app, returning only aggregate evidence including real zeroes", async () => {
    const request = vi.fn(async (url: URL, init: RequestInit) => {
      expect(url.origin + url.pathname).toBe("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/");
      expect(url.searchParams.get("steamid")).toBe(owner);
      expect(url.searchParams.get("key")).toBe("test-key");
      expect(init).toMatchObject({ cache: "no-store", redirect: "error" });
      return url.searchParams.get("appid") === "1" ? response(stats) : response({ ...stats, achievements: [locked] });
    });
    vi.stubGlobal("fetch", request);
    expect(await fetchAchievements(owner, [1, 1, 2, 0, -1, NaN, 3.5, 2 ** 32])).toEqual(new Map([
      [1, { state: "ok", unlocked: 1, total: 2 }], [2, { state: "ok", unlocked: 0, total: 1 }],
    ]));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("leaves all IDs unattempted without a valid profile or API key", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    expect((await fetchAchievements("invalid", ids)).size).toBe(0);
    vi.stubEnv("STEAM_API_KEY", "");
    expect((await fetchAchievements(owner, ids)).size).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects foreign, incomplete or malformed data without keeping a partial count", async () => {
    for (const data of [
      null, { ...stats, success: false }, { ...stats, success: undefined },
      { ...stats, steamID: undefined }, { ...stats, steamID: "76561197960287931" },
      { ...stats, steamID: Number(owner) }, { ...stats, appid: 2 },
      { ...stats, achievements: undefined }, { ...stats, error: "incomplete" },
      { ...stats, achievement_count: 3 }, { ...stats, achievements: [first, null] },
      { ...stats, achievements: [first, first] }, { ...stats, achievements: [first, { ...locked, apiname: " " }] },
      ...[true, "1", 2, null].map(achieved => ({ ...stats, achievements: [first, { ...locked, achieved }] })),
    ]) {
      vi.stubGlobal("fetch", async () => response(data));
      expect((await fetchAchievements(owner, [1])).get(1)).toEqual({ state: "retry" });
    }
    vi.stubGlobal("fetch", async () => response(stats, 206));
    expect((await fetchAchievements(owner, [1])).get(1)).toEqual({ state: "retry" });
  });

  it("keeps privacy, missing stats and empty lists separate from zero unlocked", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(response({ success: false, error: "Profile is not public" }, 403))
      .mockResolvedValueOnce(response({ success: false, error: "Requested app has no stats" }, 400))
      .mockResolvedValueOnce(response({ ...stats, achievements: [] })));
    expect(await fetchAchievements(owner, ids)).toEqual(new Map([
      [1, { state: "private" }], [2, { state: "unavailable" }], [3, { state: "unavailable" }],
    ]));
  });

  it.each([401, 403, 429, 503])("stops after the attempted wave on HTTP %i and keeps good siblings", async status => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("not json", { status }))
      .mockRejectedValueOnce(new Error("network failed with test-key")).mockImplementation(async () => response(stats)));
    expect(await fetchAchievements(owner, ids)).toEqual(new Map([
      [1, { state: "retry" }], [2, { state: "retry" }], [3, { state: "ok", unlocked: 1, total: 2 }],
    ]));
  });

  it("caps each batch at twelve unique titles, three concurrent requests", async () => {
    let active = 0;
    let peak = 0;
    vi.stubGlobal("fetch", async () => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return response(stats);
    });
    const results = await fetchAchievements(owner, ids);
    expect(ACHIEVEMENT_BATCH_SIZE).toBe(12);
    expect([...results.keys()]).toEqual(ids.slice(0, 12));
    expect(peak).toBe(3);
  });

  it("aborts slow calls and stops a stalled batch early", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_url: URL, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal!.addEventListener("abort", () => reject(new Error("timeout")));
    }));
    const pending = fetchAchievements(owner, ids);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await pending).toEqual(new Map([
      [1, { state: "retry" }], [2, { state: "retry" }], [3, { state: "retry" }],
    ]));
  });

  it("enforces the six-second budget even if earlier requests succeeded", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_url: URL, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(response(stats)), 2200);
      init.signal!.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("timeout")); });
    }));
    const pending = fetchAchievements(owner, ids);
    await vi.advanceTimersByTimeAsync(6000);
    const results = await pending;
    expect(results.size).toBe(9);
    expect(results.get(6)?.state).toBe("ok");
    expect(results.get(9)?.state).toBe("retry");
    expect(vi.getTimerCount()).toBe(0);
  });
});
