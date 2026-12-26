import type { DashboardSummary } from "@/lib/backlog/dashboard";
import { cn } from "@/lib/utils";

export function getLibraryQueueMetric(summary: DashboardSummary) {
  const libraryTotal = summary.counts.totalGames;
  const queuedTotal = summary.queue.total;
  const queuedPercent = libraryTotal > 0 ? Math.min(100, Math.max(0, (queuedTotal / libraryTotal) * 100)) : 0;

  return {
    value: `${queuedTotal} / ${libraryTotal}`,
    ratioLabel: "in queue / library",
    queuedPercent,
    queuedPercentLabel: formatProgressPercent(queuedPercent),
  };
}

export function LibraryQueueProgress({
  summary,
  className,
}: {
  summary: DashboardSummary;
  className?: string;
}) {
  const metric = getLibraryQueueMetric(summary);
  const ariaValueNow = Number(metric.queuedPercent.toFixed(1));

  return (
    <div className={cn("grid gap-1", className)} data-dashboard-library-queue="progress">
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] leading-none text-muted-foreground">
        <span>{metric.queuedPercentLabel} queued</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label="Share of library queued"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ariaValueNow}
        aria-valuetext={`${metric.queuedPercentLabel} queued`}
      >
        <div className="h-full rounded-full bg-emerald-300" style={{ width: `${metric.queuedPercent}%` }} />
      </div>
    </div>
  );
}

function formatProgressPercent(percent: number) {
  if (percent <= 0) return "0%";
  if (percent >= 100) return "100%";
  if (percent < 1) return "<1%";
  return `${formatOneDecimal(percent)}%`;
}

function formatOneDecimal(value: number) {
  return value.toFixed(1).replace(/\.0$/, "");
}
