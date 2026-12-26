import { Badge } from "@/components/ui/badge";
import type { GameSummary } from "@/lib/backlog/types";
import {
  formatProtonDbReportCount,
  formatProtonDbScore,
  assessDeck,
  getProtonDbTierLabel,
  getSteamDeckCompatibilityCategoryLabel,
  hasDeckPlayabilityData,
} from "@/lib/steam/deck-playability";
import { cn } from "@/lib/utils";

type DeckPlayabilityGame = Pick<
  GameSummary,
  | "steamDeckCompatibilityCategory"
  | "steamDeckCompatibilityItems"
  | "protondbTier"
  | "protondbConfidence"
  | "protondbScore"
  | "protondbReportCount"
  | "deckPlayabilityUpdatedAt"
  | "steamDeckCheckedAt"
  | "protondbCheckedAt"
>;

export function DeckPlayabilityBadge({ game }: { game: DeckPlayabilityGame }) {
  if (!hasDeckPlayabilityData(game)) return null;

  const category = game.steamDeckCompatibilityCategory;
  const officialCategory = category && category !== "unknown" ? category : null;
  const label = officialCategory
    ? `Steam Deck ${getSteamDeckCompatibilityCategoryLabel(officialCategory)}`
    : "Deck status unknown";

  return (
    <Badge
      variant={
        officialCategory === "unsupported" ? "destructive" : officialCategory === "verified" ? "default" : "secondary"
      }
      data-dashboard-deck-badge="playability"
      className="max-w-full"
    >
      <span className="truncate">{label}</span>
    </Badge>
  );
}

export function DeckPlayabilitySummary({
  game,
  className,
  showLabel = false,
}: {
  game: DeckPlayabilityGame;
  className?: string;
  showLabel?: boolean;
}) {
  if (!hasDeckPlayabilityData(game)) return null;

  const { label, steamOld, communityOld, communityNote, differs } = assessDeck(game);
  const steam = getSteamDeckCompatibilityCategoryLabel(game.steamDeckCompatibilityCategory)
    + (steamOld ? " · Older rating" : "");
  const community = getProtonDbSummaryValue(game, communityNote, communityOld);
  const unknown = !game.steamDeckCompatibilityCategory || game.steamDeckCompatibilityCategory === "unknown";
  const caution = differs || (unknown && game.protondbTier) || game.steamDeckCompatibilityCategory === "playable"
    ? label : null;

  if (showLabel) {
    const rows = [
      { label: "Steam", value: steam },
      { label: "ProtonDB", value: community && `Linux · ${community}` },
      { label: "Note", value: caution },
    ].filter((row): row is { label: string; value: string } => Boolean(row.value));

    return (
      <div
        data-dashboard-deck-summary="playability"
        className={cn(
          "grid min-w-0 gap-1.5 rounded-md border border-border/60 bg-muted/10 px-2.5 py-2 text-xs",
          className,
        )}
      >
        <span className="truncate text-[10px] font-medium text-muted-foreground">Steam Deck compatibility</span>
        <dl className="grid min-w-0 gap-1">
          {rows.map((row) => (
            <div key={row.label} className="grid min-w-0 grid-cols-[3.625rem_minmax(0,1fr)] items-baseline gap-2">
              <dt className="truncate text-[10px] font-medium text-muted-foreground/75">{row.label}</dt>
              <dd className="wrap-anywhere text-[11px] leading-snug text-foreground/75">{row.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }

  // Queue and rotation rows already show the official category in the badge.
  const parts = [caution, steamOld && "Older Steam rating", community && `ProtonDB (Linux) · ${community}`].filter(Boolean);
  if (!parts.length) return null;
  return (
    <div data-dashboard-deck-summary="playability" className={cn("min-w-0 text-xs text-muted-foreground", className)}>
      {parts.join(" · ")}
    </div>
  );
}

function getProtonDbSummaryValue(game: DeckPlayabilityGame, note: string | null, old: boolean) {
  if (!game.protondbTier && game.protondbScore == null && game.protondbReportCount == null) return null;

  const parts: string[] = [];
  if (game.protondbTier && game.protondbReportCount !== 0) parts.push(getProtonDbTierLabel(game.protondbTier));
  if (note && !parts.includes(note)) parts.push(note);
  if (old) parts.push("Older Linux data");
  const score = formatProtonDbScore(game.protondbScore);
  if (score !== "-" && game.protondbReportCount !== 0 && game.protondbTier !== "pending") parts.push(score);
  const reports = formatProtonDbReportCount(game.protondbReportCount);
  if (reports !== "-" && game.protondbReportCount !== 0) parts.push(reports);
  return parts.join(" · ");
}
