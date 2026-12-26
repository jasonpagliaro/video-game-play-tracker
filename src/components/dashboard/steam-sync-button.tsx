"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export function SteamSyncButton({ due }: { due: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const attempted = useRef(false);

  const refresh = useCallback(async (manual: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    attempted.current = true;
    setPending(true);
    try {
      const response = await fetch("/api/import/steam/refresh", {
        method: "POST",
        headers: { "x-steam-refresh": manual ? "manual" : "due" },
      });
      if (!response.ok) throw new Error();
      const { added, refreshed } = await response.json();
      if (added) toast.success(`Steam added ${added} new ${added === 1 ? "game" : "games"}.`);
      else if (manual) toast.success(refreshed ? "Steam checked. No new games." : "Steam is up to date.");
    } catch {
      toast.error("Couldn’t refresh Steam. Check your profile privacy or try again later.");
    } finally {
      router.refresh();
      inFlight.current = false;
      setPending(false);
    }
  }, [router]);

  // One catch-up on opening an overdue dashboard. No requests on fresh loads or interval polling.
  useEffect(() => {
    if (!due || attempted.current) return;
    const timeout = window.setTimeout(() => {
      if (!attempted.current) void refresh(false);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [due, refresh]);

  return (
    <Button size="sm" variant="ghost" type="button" onClick={() => void refresh(true)}
      disabled={pending} aria-busy={pending}
      aria-label="Sync now, check Steam for new games" title="Check Steam for new games">
      <RefreshCw className={pending ? "animate-spin" : undefined} aria-hidden />
      <span>{pending ? "Checking…" : "Sync now"}</span>
    </Button>
  );
}
