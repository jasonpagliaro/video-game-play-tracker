export const STEAM_DECK_COMPATIBILITY_CATEGORIES = ["unknown", "unsupported", "playable", "verified"] as const;

export type SteamDeckCompatibilityCategory = (typeof STEAM_DECK_COMPATIBILITY_CATEGORIES)[number];

export type SteamDeckCompatibilityItem = {
  status: "info" | "unsupported" | "warning" | "pass";
  label: string;
  locToken: string | null;
  rawDisplayType: number | string | null;
};

export type DeckPlayabilityData = {
  steamDeckCompatibilityCategory: SteamDeckCompatibilityCategory | null;
  steamDeckCompatibilityItems: SteamDeckCompatibilityItem[] | null;
  protondbTier: string | null;
  protondbConfidence: string | null;
  protondbScore: number | null;
  protondbReportCount: number | null;
  deckPlayabilityUpdatedAt: Date | null;
  deckPlayabilityRaw: Record<string, unknown> | null;
};

export const EMPTY_DECK_PLAYABILITY: DeckPlayabilityData = {
  steamDeckCompatibilityCategory: null,
  steamDeckCompatibilityItems: null,
  protondbTier: null,
  protondbConfidence: null,
  protondbScore: null,
  protondbReportCount: null,
  deckPlayabilityUpdatedAt: null,
  deckPlayabilityRaw: null,
};

const STEAM_CATEGORY_BY_NUMBER: Record<number, SteamDeckCompatibilityCategory> = {
  0: "unknown",
  1: "unsupported",
  2: "playable",
  3: "verified",
};

const STEAM_CATEGORY_BY_TEXT: Record<string, SteamDeckCompatibilityCategory> = {
  unknown: "unknown",
  unsupported: "unsupported",
  playable: "playable",
  verified: "verified",
};

const STEAM_CATEGORY_LABELS: Record<SteamDeckCompatibilityCategory, string> = {
  unknown: "Unknown",
  unsupported: "Unsupported",
  playable: "Playable",
  verified: "Verified",
};

const PROTONDB_TIER_LABELS: Record<string, string> = {
  borked: "Borked",
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
};

const STEAM_DECK_ITEM_LABELS: Record<string, string> = {
  SteamDeckVerified_TestResult_DefaultConfigurationIsPerformant: "Default configuration performs well",
  SteamDeckVerified_TestResult_DefaultControllerConfigFullyFunctional: "Default controller config works",
  SteamDeckVerified_TestResult_ControllerGlyphsMatchDeckDevice: "Controller glyphs match Steam Deck",
  SteamDeckVerified_TestResult_InterfaceTextIsLegible: "Interface text is legible",
  SteamDeckVerified_TestResult_NativeResolutionNotDefault: "Native resolution is not the default",
  SteamDeckVerified_TestResult_SteamOSDoesNotSupport_VR: "VR is not supported on Steam Deck",
  SteamDeckVerified_TestResult_ExternalControllersNotSupportedPrimaryPlayer: "Primary player needs the built-in controller",
  SteamDeckVerified_TestResult_TextInputDoesNotAutomaticallyInvokesKeyboard:
    "Text input may need manual keyboard access",
  SteamDeckVerified_TestResult_LauncherInteractionIssues: "Launcher may need touchscreen or keyboard interaction",
  SteamDeckVerified_TestResult_SteamOSDoesNotSupport: "SteamOS does not support this game",
  SteamOS_TestResult_GameStartupFunctional: "Game starts on SteamOS",
};

export function normalizeSteamDeckCompatibilityCategory(value: unknown): SteamDeckCompatibilityCategory | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return STEAM_CATEGORY_BY_NUMBER[value] ?? "unknown";

  const numeric = Number(value);
  if (Number.isInteger(numeric) && String(value).trim().match(/^\d+$/)) {
    return STEAM_CATEGORY_BY_NUMBER[numeric] ?? "unknown";
  }

  const normalized = String(value).trim().toLowerCase().replace(/[_-]+/g, " ");
  const token = normalized
    .replace(/^steam deck\s+/, "")
    .replace(/^deck\s+/, "")
    .replace(/\s+/g, "_");
  return STEAM_CATEGORY_BY_TEXT[token] ?? "unknown";
}

export function getSteamDeckCompatibilityCategoryLabel(category: SteamDeckCompatibilityCategory | null | undefined) {
  return category ? STEAM_CATEGORY_LABELS[category] : "Unknown";
}

export function normalizeProtonDbTier(value: unknown) {
  if (value == null || value === "") return null;
  const normalized = String(value).trim().toLowerCase();
  return normalized || null;
}

export function getProtonDbTierLabel(tier: string | null | undefined) {
  if (!tier) return "No rating";
  return Object.hasOwn(PROTONDB_TIER_LABELS, tier) ? PROTONDB_TIER_LABELS[tier] : titleCase(tier);
}

export function normalizeSteamDeckCompatibilityItem(input: {
  display_type?: unknown;
  loc_token?: unknown;
}): SteamDeckCompatibilityItem {
  const locToken = typeof input.loc_token === "string" && input.loc_token.trim() ? input.loc_token.trim() : null;
  return {
    status: normalizeDisplayType(input.display_type),
    label: locToken ? labelForLocToken(locToken) : "Compatibility note",
    locToken,
    rawDisplayType:
      typeof input.display_type === "number" || typeof input.display_type === "string" ? input.display_type : null,
  };
}

export function hasDeckPlayabilityData(
  game: Pick<
    DeckPlayabilityData,
    "steamDeckCompatibilityCategory" | "steamDeckCompatibilityItems" | "protondbTier" | "protondbReportCount"
  >,
) {
  return Boolean(
    game.steamDeckCompatibilityCategory ||
      (game.steamDeckCompatibilityItems && game.steamDeckCompatibilityItems.length > 0) ||
      game.protondbTier ||
      game.protondbReportCount != null,
  );
}

type DeckEvidence = Pick<DeckPlayabilityData, "steamDeckCompatibilityCategory" | "protondbTier" | "protondbConfidence"> &
  Partial<Pick<DeckPlayabilityData, "steamDeckCompatibilityItems" | "protondbReportCount" | "deckPlayabilityUpdatedAt">> &
  { steamDeckCheckedAt?: string | null; protondbCheckedAt?: string | null };

// A legacy shared timestamp is only an upper bound. A recent Steam check
// cannot establish when the tracker last saw a ProtonDB summary.
const OLD_CHECK_MS = 90 * 86_400_000;

function isOlderCheck(stamp: string | null | undefined, shared: Date | null | undefined, now: Date) {
  const checked = stamp ? Date.parse(stamp) : NaN;
  const latest = Number.isFinite(checked) ? checked : shared?.getTime();
  return latest != null && now.getTime() - latest >= OLD_CHECK_MS;
}

// The title-level ProtonDB summary covers Linux generally. It can explain a
// difference in reports, but never upgrades or downgrades Steam's Deck rating.
export function assessDeck(game: DeckEvidence, now = new Date()) {
  const category = game.steamDeckCompatibilityCategory ?? "unknown";
  const tier = normalizeProtonDbTier(game.protondbTier);
  const count = game.protondbReportCount;
  const confidence = game.protondbConfidence?.trim().toLowerCase();
  const steamOld = category !== "unknown" && isOlderCheck(game.steamDeckCheckedAt, game.deckPlayabilityUpdatedAt, now);
  const communityOld = !!tier && isOlderCheck(game.protondbCheckedAt, game.deckPlayabilityUpdatedAt, now);
  const rated = !!tier && Object.hasOwn(PROTONDB_TIER_LABELS, tier) && count !== 0;
  const limited = count == null || count < 2 || !["strong", "good", "moderate"].includes(confidence ?? "");
  const differs = rated && (category === "unsupported" && (tier === "gold" || tier === "platinum") ||
    (category === "verified" || category === "playable") && (tier === "bronze" || tier === "borked"));

  let label: string;
  if (differs) label = "Steam and Linux ratings differ";
  else if (category === "verified") label = "Verified by Steam";
  else if (category === "playable") label = "Playable with caveats";
  else if (category === "unsupported") label = "Unsupported by Steam";
  else if (tier === "pending" && count !== 0) label = "Linux rating pending";
  else if (!rated) label = "Deck status unknown";
  else if (limited) label = "Limited Linux evidence";
  else label = "Linux rating only";

  const communityNote = count === 0 ? "No reports" : tier === "pending" ? "Pending" :
    !rated ? null : limited ? "Limited evidence" : null;
  return { label, differs, communityNote, steamOld, communityOld };
}

export function getDeckExperienceLabel(game: DeckEvidence, now?: Date) {
  const { label, steamOld, communityOld } = assessDeck(game, now);
  return [label, steamOld && "Older Steam rating", communityOld && "Older Linux data"].filter(Boolean).join(" · ");
}

// Show the most consequential applicable warning in the compact picker.
// Match Steam tokens because the saved display labels can change over time.
const PICK_WARNINGS = [
  ["DefaultConfigurationIsNotPerformant", "Performance issues"],
  ["DefaultControllerConfigNotFullyFunctional", "Controller setup may be needed"],
  ["InterfaceTextIsNotLegible", "Text may be hard to read"],
  ["LauncherInteractionIssues", "Launcher may need touch input"],
  ["TextInputDoesNotAutomaticallyInvokesKeyboard", "May need the on-screen keyboard"],
  ["ControllerGlyphsDoNotMatchDeckDevice", "Button prompts may differ"],
] as const;

export function deckPickNote(game: DeckEvidence, now: Date) {
  const category = game.steamDeckCompatibilityCategory;
  if (category !== "verified" && category !== "playable") return null;
  const { differs, steamOld, communityOld, communityNote } = assessDeck(game, now);
  if (steamOld) return "Older Steam rating";
  if (differs) {
    if (communityOld) return "Older Linux reports differ";
    return communityNote ? "Limited Linux reports differ" : "Linux reports differ";
  }
  if (category !== "playable") return null;
  const warning = PICK_WARNINGS.find(([token]) => game.steamDeckCompatibilityItems?.some(
    item => item.status === "warning" && item.locToken?.endsWith("_" + token),
  ));
  return warning?.[1] ?? "Check Steam’s caveats";
}

export function formatProtonDbScore(score: number | null | undefined) {
  if (score == null || !Number.isFinite(score)) return "-";
  return `${Math.round(score * 100)}%`;
}

export function formatProtonDbReportCount(count: number | null | undefined) {
  if (count == null) return "-";
  return `${count.toLocaleString("en-US")} ${count === 1 ? "report" : "reports"}`;
}

function normalizeDisplayType(value: unknown): SteamDeckCompatibilityItem["status"] {
  const parsed = typeof value === "number" ? value : Number(value);
  if (parsed === 2) return "unsupported";
  if (parsed === 3) return "warning";
  if (parsed === 4) return "pass";
  return "info";
}

function labelForLocToken(locToken: string) {
  const token = locToken.replace(/^#/, "");
  const mapped = STEAM_DECK_ITEM_LABELS[token];
  if (mapped) return mapped;

  return token
    .replace(/^SteamDeckVerified_TestResult_/, "")
    .replace(/^SteamOS_TestResult_/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .trim();
}

function titleCase(value: string) {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
