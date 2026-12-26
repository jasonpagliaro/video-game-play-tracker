import type { ReactNode } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LocalDate } from "./local-date";
import { formatDate, formatPercent } from "@/lib/backlog/format";
import { getPlaytimeMetrics } from "@/lib/backlog/playtime-metrics";
import type { Game } from "@/lib/backlog/types";
import {
  formatProtonDbReportCount,
  formatProtonDbScore,
  assessDeck,
  getProtonDbTierLabel,
  getSteamDeckCompatibilityCategoryLabel,
  hasDeckPlayabilityData,
} from "@/lib/steam/deck-playability";
import { isRecord } from "@/lib/steam/metadata";
import { cn } from "@/lib/utils";

type GameProgressEvidenceGame = Pick<
  Game,
  | "playtimeMinutes"
  | "estimatedHours"
  | "mainStoryHours"
  | "mainStorySourceId"
  | "lastPlayed"
  | "backlogSlot"
  | "completionType"
  | "achievementPercent"
  | "lastSyncedAt"
  | "steamReviewScore"
  | "releaseYear"
  | "installed"
  | "installOverride"
  | "detectedInstalled"
  | "installScannedAt"
  | "currentRotation"
  | "coopRotation"
  | "steamDeckCompatibilityCategory"
  | "steamDeckCompatibilityItems"
  | "protondbTier"
  | "protondbConfidence"
  | "protondbScore"
  | "protondbReportCount"
  | "deckPlayabilityUpdatedAt"
  | "steamDeckCheckedAt"
  | "protondbCheckedAt"
> & Partial<Pick<Game,
  | "genres" | "tags" | "rawImportMetadata"
  | "steamAppId" | "steamid64Owner" | "syncState"
  | "achievementsUnlocked" | "achievementsTotal"
  | "achievementState" | "achievementSyncedAt" | "achievementAttemptedAt"
>>;

export function GameProgressEvidence({ game }: { game: GameProgressEvidenceGame }) {
  const metrics = getPlaytimeMetrics(game);
  const manual = game.installOverride != null;
  const detected = game.detectedInstalled;
  const scanDate = game.installScannedAt ? ` · ${formatDate(game.installScannedAt)}` : "";
  const installSource = manual ? "Manual override" : detected != null ? `PC scan${scanDate}` : "Tracker";

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Steam and progress</CardTitle>
        </CardHeader>
        <CardContent>
          <dl>
            <StoreDetails game={game} />
            <Detail label="Installed" value={`${game.installed ? "Yes" : "No"} · ${installSource}`} />
            {manual && detected != null && (
              <Detail label="PC scan" value={`${detected ? "Detected" : "Not detected"}${scanDate}`} />
            )}
            <Detail label="Current rotation" value={game.coopRotation ? "Co-op" : game.currentRotation ? "Solo" : "No"} />
            <Detail label={game.steamAppId ? "Steam playtime" : "Playtime"} value={metrics.played} />
            <Detail label="Estimated time used" value={metrics.progress} />
            <Detail label="Remaining" value={metrics.remaining} />
            <Detail label="Typical finish" value={metrics.typicalFinish} />
            <Detail label="Estimate basis" value={metrics.basis} />
            {metrics.basis.includes("HowLongToBeat") && game.mainStorySourceId && (
              <div className="py-1 text-right text-xs"><dt className="sr-only">Estimate source</dt><dd>
                <a href={`https://howlongtobeat.com/game/${game.mainStorySourceId}`} target="_blank" rel="noreferrer" className="underline">
                  Check main story estimate
                </a>
              </dd></div>
            )}
            <AchievementDetail game={game} />
            <Detail label="Last played" value={game.lastPlayed ? <LocalDate date={game.lastPlayed} /> : "-"} />
            <Detail label="Last synced" value={game.lastSyncedAt ? <LocalDate date={game.lastSyncedAt} /> : "-"} />
          </dl>
        </CardContent>
      </Card>
      <DeckEvidenceCard game={game} />
    </>
  );
}

const achievementIssues = {
  private: "Private on Steam",
  incomplete: "Incomplete Steam data",
  unavailable: "Steam stats unavailable",
  retry: "Steam check failed",
};

function AchievementDetail({ game }: { game: GameProgressEvidenceGame }) {
  const { achievementsUnlocked, achievementsTotal, achievementPercent, achievementState,
    achievementSyncedAt, achievementAttemptedAt } = game;
  const progress = [
    achievementsUnlocked != null && achievementsTotal != null && achievementsTotal > 0 &&
      `${achievementsUnlocked} of ${achievementsTotal}`,
    achievementPercent != null && formatPercent(achievementPercent),
  ].filter(Boolean).join(" · ");
  const issue = achievementState && achievementState !== "ok" ? achievementIssues[achievementState] : null;
  const linked = game.steamAppId && game.steamid64Owner && game.syncState === "synced";
  if (!progress && !issue && !linked) return null;

  return (
    <Detail label="Achievements" value={
      <>
        {progress || issue || "Awaiting Steam check"}
        {progress && (
          <span className="block text-xs text-muted-foreground">
            {achievementSyncedAt ? `Steam · ${formatDate(achievementSyncedAt)}` : "CSV import"}
          </span>
        )}
        {issue && (progress || achievementAttemptedAt) && (
          <span className="block text-xs text-muted-foreground">
            {progress ? issue : "Checked"}{achievementAttemptedAt && ` · ${formatDate(achievementAttemptedAt)}`}
          </span>
        )}
      </>
    } />
  );
}

function StoreDetails({ game }: { game: GameProgressEvidenceGame }) {
  const raw = game.rawImportMetadata?.store;
  const store = isRecord(raw) ? raw : {};
  const count = store.steamReviewCount;
  const reviews = typeof count === "number" && count > 0
    ? ` · ${count.toLocaleString("en-US")} ${count === 1 ? "review" : "reviews"}` : "";

  // Steam appends feature categories to the ranked tags. Keep modes and
  // controller support separate, and use the remaining tags in Steam order.
  const tags = game.tags ?? [];
  const features = new Set(tags.map((tag) => tag.toLowerCase()));
  const controller = features.has("full controller support") ? "Full"
    : features.has("partial controller support") ? "Partial"
    : store.controllerSupport === "full" || store.controllerSupport === "partial" || store.controllerSupport === "none"
      ? titleCase(store.controllerSupport) : null;
  const coopModes = [
    features.has("online co-op") && "Online",
    features.has("lan co-op") && "LAN",
    features.has("shared/split screen co-op") ? "Shared/split screen" : features.has("local co-op") && "Local",
  ].filter(Boolean);
  const coop = coopModes.join(" · ") || (features.has("co-op") ? "Supported" : null);
  const genres = game.genres ?? [];
  const ranked = Array.isArray(store.tagIds) ? tags.slice(0, store.tagIds.length) : tags;
  const highlights = ranked.filter((tag) => !genres.includes(tag) && !/co-op|controller/i.test(tag));

  return (
    <>
      {game.steamReviewScore != null && (
        <Detail label="Steam reviews" value={`${formatPercent(game.steamReviewScore)} positive${reviews}`} />
      )}
      <Detail label="Release year" value={game.releaseYear?.toString()} />
      <Detail label="Genres" value={genres.slice(0, 3).join(" · ")} />
      <Detail label="Top tags" value={highlights.slice(0, 4).join(" · ")} />
      <Detail label="Controller" value={controller} />
      <Detail label="Co-op" value={coop} />
    </>
  );
}

function DeckEvidenceCard({ game }: { game: GameProgressEvidenceGame }) {
  const criteria = game.steamDeckCompatibilityItems ?? [];
  const { label, communityNote, steamOld, communityOld } = assessDeck(game);
  const hasCommunity = !!game.protondbTier || game.protondbReportCount != null;
  const tier = game.protondbReportCount === 0 ? "No reports" : getProtonDbTierLabel(game.protondbTier);
  const linux = [tier, communityNote !== tier && communityNote].filter(Boolean).join(" · ");

  return (
    <Card data-game-deck-evidence="playability">
      <CardHeader>
        <CardTitle className="text-base">Deck experience</CardTitle>
      </CardHeader>
      <CardContent>
        {hasDeckPlayabilityData(game) ? (
          <>
            <dl>
              <Detail label="Experience" value={label} />
              <Detail
                label="Steam"
                value={getSteamDeckCompatibilityCategoryLabel(game.steamDeckCompatibilityCategory)}
              />
              {(steamOld || game.steamDeckCheckedAt) && <Detail label="Steam check"
                value={game.steamDeckCheckedAt ? formatDate(game.steamDeckCheckedAt) + (steamOld ? " · Older rating" : "") : "Older rating"} />}
              <Detail label="ProtonDB (Linux)" value={linux} />
              <Detail label="Confidence" value={game.protondbConfidence ? titleCase(game.protondbConfidence) : null} />
              <Detail label="Reports" value={formatProtonDbReportCount(game.protondbReportCount)} />
              {game.protondbReportCount !== 0 && game.protondbTier !== "pending" &&
                <Detail label="ProtonDB score" value={formatProtonDbScore(game.protondbScore)} />}
              {hasCommunity && <Detail label="ProtonDB check"
                value={game.protondbCheckedAt ? formatDate(game.protondbCheckedAt) + (communityOld ? " · Older data" : "")
                  : communityOld ? "Older data" : "Date unknown"} />}
            </dl>
            {hasCommunity && <p className="mt-2 text-xs text-muted-foreground">
              Steam rates the Deck. This ProtonDB summary covers Linux in general.
            </p>}
            {criteria.length ? (
              <div data-game-deck-criteria="playability" className="grid gap-1.5 border-t border-border/60 pt-2">
                {criteria.map((item, index) => (
                  <div key={`${item.locToken ?? item.label}-${index}`} className="flex min-w-0 items-start gap-2">
                    <span
                      className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", criterionClassName(item.status))}
                    />
                    <span className="min-w-0 text-muted-foreground">{item.label}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <div className="rounded-md border border-dashed border-border p-3 text-sm text-muted-foreground">
            No Steam Deck or ProtonDB data yet.
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Detail({ label, value }: { label: string; value?: ReactNode }) {
  if (!value || value === "-") return null;
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 first:pt-0 last:border-0 last:pb-0">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm tabular-nums [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

function criterionClassName(status: string) {
  if (status === "pass") return "bg-primary";
  if (status === "warning") return "bg-amber-500";
  if (status === "unsupported") return "bg-destructive";
  return "bg-muted-foreground";
}

function titleCase(value: string) {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
