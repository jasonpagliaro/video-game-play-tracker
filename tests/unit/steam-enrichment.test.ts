import { describe, expect, it } from "vitest";

import { getPlaytimeMetrics } from "@/lib/backlog/playtime-metrics";
import { parseInstallationSnapshot } from "@/lib/db/installations";
import { readMainStoryTimes } from "@/lib/steam/durations";
import { planEnrichment } from "@/lib/steam/enrichment";

describe("Steam data maintenance", () => {
  it("gives each missing title a turn and throttles retries independently", () => {
    const now = Date.UTC(2026, 11, 26);
    const row = (id: number, days: number | null, ok = false, incomplete = false) => {
      const time = days == null ? null : new Date(now - days * 86_400_000);
      return { steamAppId: id, queueRank: id, currentRotation: id === 7, coopRotation: false,
        storeAttemptedAt: time, storeEnrichedAt: ok ? time : null, incomplete };
    };
    const rows = [row(1, 0), row(2, 1), row(3, 6, true, true), row(4, 7, true, true),
      row(5, 20, true), row(6, 22, true), row(7, null), row(8, null)];
    const plan = planEnrichment(rows, now);
    expect(plan.knownAppIds.size).toBe(8);
    expect(plan.enrichmentOrder).toEqual([7, 8, 6, 2, 4]);
  });

  it("accepts complete ID snapshots only", () => {
    expect(parseInstallationSnapshot({ appIds: [100, 100, 42] })).toEqual([100, 42]);
    expect(parseInstallationSnapshot({ appIds: [] })).toEqual([]);
    for (const body of [{ appIds: [0] }, { appIds: ["42"] }, {}, null,
      { appIds: [1], owner: "other" }, { appIds: Array(5001).fill(1) }]) {
      expect(parseInstallationSnapshot(body)).toBeNull();
    }
  });

  it("rejects ambiguous links, wrong Steam IDs and truncated exports even across chunks", async () => {
    const row = (id: number, link: number) => ({ id, kind: "steam", steam_appid: id,
      steam_url: "https://store.steampowered.com/app/" + id, categories: ["Single-player"],
      hltb_url: "https://howlongtobeat.com/game/" + link, hltb_main_hours: 9, average_playtime_hours: 91 });
    const json = JSON.stringify([row(1, 11), row(2, 22), row(3, 22), { ...row(4, 44), steam_url: "wrong" }]);
    async function* chunks(s: string) { for (let i = 0; i < s.length; i += 5) yield s.slice(i, i + 5); }
    const wanted = new Set([1, 2, 4]);
    expect(await readMainStoryTimes(chunks(json), wanted)).toEqual([{ appid: 1, hours: 9, source_id: 11 }]);
    await expect(readMainStoryTimes(chunks(json.slice(0, -1)), wanted)).rejects.toThrow("Incomplete");
  });

  it("keeps manual estimates first, then community main story, and leaves ongoing games alone", () => {
    const source = { mainStoryHours: 9, estimatedHours: 4, playtimeMinutes: 0, lastPlayed: null };
    expect(getPlaytimeMetrics(source).basis).toBe("Game-specific estimate");
    expect(getPlaytimeMetrics({ ...source, estimatedHours: null }).basis).toContain("HowLongToBeat");
    expect(getPlaytimeMetrics({ ...source, completionType: "sandbox" }).remaining).toBe("Ongoing");
  });
});
