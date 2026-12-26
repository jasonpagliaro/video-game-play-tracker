import Link from "next/link";

import { SteamSyncButton } from "@/components/dashboard/steam-sync-button";
import type { AppSettings } from "@/lib/backlog/types";
import type { AppUser } from "@/lib/db/client";
import { getSteamSyncStatus } from "@/lib/db/repository";
import { getCronSecret, getSteamApiKey } from "@/lib/env";

export async function SteamSyncStatus({ user, settings }: { user: AppUser; settings: AppSettings }) {
  const status = await getSteamSyncStatus(user, settings);
  if (!status) {
    return <Link href="/import" className="text-sm text-primary hover:underline">Connect Steam</Link>;
  }
  if (!getSteamApiKey()) {
    return <span className="text-xs text-muted-foreground">Steam API key missing</span>;
  }

  const now = new Date().getTime();
  const lastSync = status.lastSync && new Date(status.lastSync);
  const age = lastSync ? Math.max(0, Math.floor((now - lastSync.getTime()) / 60_000)) : 0;
  const ageLabel = age < 1 ? "just now" : age < 60 ? `${age}m ago` :
    age < 1440 ? `${Math.floor(age / 60)}h ago` : `${Math.floor(age / 1440)}d ago`;
  const label = !status.enabled ? "Auto-sync off" : status.failed ? "Steam sync failed" :
    !getCronSecret() ? "Daily sync unavailable" : lastSync ? `Steam · ${ageLabel}` : "Steam pending";
  const details = lastSync ? `Last Steam sync on ${lastSync.toUTCString()} · ${status.addedCount} added` : "Steam settings";

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <Link href="/settings" title={details} className="hover:text-foreground hover:underline">{label}</Link>
      {status.canRefresh ? (
        <SteamSyncButton due={status.enabled && status.nextDue != null && status.nextDue <= now} />
      ) : (
        <Link href="/import" className="text-primary hover:underline">Import</Link>
      )}
    </div>
  );
}
