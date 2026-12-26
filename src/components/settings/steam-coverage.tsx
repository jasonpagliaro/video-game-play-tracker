"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/backlog/format";
import type { getSteamCoverage } from "@/lib/db/installations";
import { changeDevicePairing } from "@/server/actions/installation-actions";

type Coverage = NonNullable<Awaited<ReturnType<typeof getSteamCoverage>>>;

export function SteamCoverage({ coverage }: { coverage: Coverage }) {
  const { stats } = coverage;
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Steam library</CardTitle></CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <div>
          <p>{stats.total} games · {stats.tagged} tagged · {stats.reviews} rated · {stats.deck} official Deck results · {stats.durations} main story estimates</p>
          <p className="text-muted-foreground">
            {stats.checked} checked. Last metadata update {formatDateTime(stats.lastSuccess)}. Sync now refreshes up to 32 titles, starting with new games.
          </p>
          {stats.lastAttempt && stats.lastAttempt !== stats.lastSuccess &&
            <p className="text-amber-600 dark:text-amber-400">The last metadata check returned no new data. Previous results are saved for retry.</p>}
          {(coverage.devices.length > 0 || stats.achievementChecked > 0) && (
            <p className="mt-1 text-muted-foreground">
              Achievements · {stats.achievementChecked} checked · {stats.achievementSynced} synced
              {stats.achievementLastSuccess && ` · Last update ${formatDateTime(stats.achievementLastSuccess)}`}
            </p>
          )}
        </div>
        {coverage.devices.map(device => <Device key={device.id} device={device} />)}
      </CardContent>
    </Card>
  );
}

function Device({ device }: { device: Coverage["devices"][number] }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, start] = useTransition();
  function change(enable: boolean) {
    if (device.paired && !window.confirm(enable
      ? "Replace this PC’s key? The old key will stop working immediately."
      : "Disconnect this PC and clear the scan? Manual choices will stay in place.")) return;
    start(async () => {
      try {
        setToken(await changeDevicePairing(device.id, enable));
        if (!enable) toast.success("PC disconnected. Uninstall the task on Windows to stop local scans.");
      } catch { toast.error("Could not change the PC connection."); }
    });
  }
  return <div className="grid gap-2 border-t pt-3">
    <p className="font-medium">{device.name} · Windows installations</p>
    <p>{device.scannedAt ? `${device.count} matched · Last report ${formatDateTime(device.scannedAt)}`
      : device.paired ? "Waiting for the first scan." : "No scan received."}</p>
    {!device.paired && device.scannedAt && <p>One-time scan only. Pair this PC for automatic updates.</p>}
    <p className="text-muted-foreground">Manual choices take precedence. Use PC detection in a game’s menu to follow the scanner again.</p>
    <details>
      <summary className="cursor-pointer text-primary">{device.paired ? "Manage PC connection" : "Set up automatic checks"}</summary>
      <div className="mt-2 grid gap-2">
        <p>On your Windows PC, run <code>./scripts/steam-installations.ps1 -Install</code> in PowerShell from the project folder. Paste the key at the hidden prompt. The task scans every 30 minutes while signed in and sends only Steam app IDs on changes or once a day.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => change(true)}>{device.paired ? "Replace key" : "Create key"}</Button>
          {(device.paired || device.scannedAt) && <Button variant="ghost" disabled={busy} onClick={() => change(false)}>Disconnect</Button>}
        </div>
        {token && <div className="grid gap-2 rounded-md border p-3">
          <p>This key is shown once. Keep it private.</p>
          <code className="select-all break-all">{token}</code>
          <Button variant="secondary" size="sm" onClick={() => setToken(null)}>Hide key</Button>
        </div>}
        <p className="text-xs text-muted-foreground">Use -SyncNow to send a fresh scan or -Uninstall to remove the Windows task. Disconnect here to revoke its key.</p>
      </div>
    </details>
  </div>;
}
