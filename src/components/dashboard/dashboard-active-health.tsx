import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock3, Gauge, RotateCw, Trophy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { DashboardSummary } from "@/lib/backlog/dashboard";
import { formatMinutes, formatPercent } from "@/lib/backlog/format";
import type { AppSettings } from "@/lib/backlog/types";

export function DashboardActiveHealth({
  summary,
  settings,
}: {
  summary: DashboardSummary;
  settings: AppSettings;
}) {
  const primaryWarning = summary.active.primaryWarning;
  const WarningIcon = primaryWarning ? AlertTriangle : CheckCircle2;
  const activeItems = [
    {
      label: "Open slots",
      value: summary.active.openSlots.toString(),
      detail: `${summary.counts.active}/${settings.maxActiveRotationCount} active`,
      icon: RotateCw,
    },
    {
      label: "Recently played",
      value: summary.active.recentlyPlayedCount.toString(),
      detail: `Last ${settings.checkinIntervalDays} days · ${summary.active.staleCount} outside window`,
      icon: Clock3,
    },
    {
      label: "Active playtime",
      value: formatMinutes(summary.active.totalPlaytimeMinutes),
      detail: "lifetime across active games",
      icon: Gauge,
    },
    {
      label: "Achievements",
      value: `${summary.active.achievementTrackedCount}/${summary.counts.active}`,
      detail: !summary.active.achievementTrackedCount ? "No achievement data" : `${formatPercent(summary.active.achievementAveragePercent)} avg · ${formatPercent(
        summary.active.achievementCoveragePercent,
      )} covered`,
      icon: Trophy,
    },
  ];

  return (
    <Card className="gap-2 rounded-lg py-2">
      <CardHeader className="pb-0">
        <CardTitle className="text-base">Rotation health</CardTitle>
        <CardAction>
          <Button asChild variant="outline" size="sm">
            <Link href="/rotation">Open</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(16rem,1.2fr)]">
        {activeItems.map((item) => (
          <div key={item.label} className="rounded-md border border-border/70 px-3 py-2">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-medium text-muted-foreground">{item.label}</div>
              <item.icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </div>
            <div className="mt-1 font-mono text-lg font-semibold">{item.value}</div>
            <div className="text-xs text-muted-foreground">{item.detail}</div>
          </div>
        ))}
        <div className="flex min-w-0 items-start gap-2 rounded-md bg-muted/45 px-3 py-2">
          <WarningIcon
            className={primaryWarning ? "mt-0.5 h-4 w-4 shrink-0 text-amber-300" : "mt-0.5 h-4 w-4 shrink-0 text-emerald-300"}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">
              {primaryWarning ? primaryWarning.title : "Active rotation looks balanced"}
            </div>
            <div className="mt-1 line-clamp-2 text-xs text-muted-foreground">
              {primaryWarning
                ? primaryWarning.detail
                : "No active rotation rule warnings are currently raised."}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
