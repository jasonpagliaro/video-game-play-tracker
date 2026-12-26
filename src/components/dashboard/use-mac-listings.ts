import { useEffect, useState } from "react";

import type { PlayGame } from "@/lib/backlog/play-library";
import { checkMacSupportAction } from "@/server/actions/game-actions";

// Shared with Bedtime. Only look up missing Steam metadata on Mac intent.
export function useMacListings(games: PlayGame[], enabled: boolean) {
  const [listings, setListings] = useState(new Map<number, boolean>());
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    async function check() {
      // Patch only the Mac labels. A router refresh could dismiss an active
      // Undo, discard an impression draft or reset the selection.
      for (let batch = 0; batch < 6 && !cancelled; batch++) {
        const result = await checkMacSupportAction();
        if (cancelled || !result.listings.length) break;
        setListings(previous => {
          const next = new Map(previous);
          for (const row of result.listings) next.set(row.appid, row.listed);
          return next;
        });
        if (!result.more) break;
      }
    }
    const timer = setTimeout(() => {
      void check().catch(() => {
        // Keep unknown labels and retry via normal enrichment.
      }).finally(() => { if (!cancelled) setChecking(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [enabled]);
  const items = !listings.size ? games : games.map(game => {
    const listed = game.steamAppId != null ? listings.get(game.steamAppId) : undefined;
    return listed !== undefined && game.macSupported == null ? { ...game, macSupported: listed } : game;
  });
  return { items, checking: enabled && checking };
}
