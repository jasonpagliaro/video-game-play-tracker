import { normalizeSteamDeckCompatibilityCategory, type SteamDeckCompatibilityCategory } from "./deck-playability";

export type SteamStoreMetadata = {
  genres: string[] | null;
  tags: string[] | null;
  categories?: string[] | null;
  releaseYear: number | null;
  steamReviewScore: number | null;
  steamReviewCount?: number | null;
  steamReviewSummary?: string | null;
  steamDeckCompatibilityCategory?: SteamDeckCompatibilityCategory | null;
  macSupported?: boolean | null;
  raw: Record<string, unknown>;
};

export type SteamStoreMetadataFetchResult = {
  metadataByAppId: Map<number, SteamStoreMetadata>;
  failedAppIds: Set<number>;
};

export type SteamStoreLabels = {
  tags: ReadonlyMap<number, string>;
  categories: ReadonlyMap<number, string>;
};

// Browse returns ranked community tags but usually omits the publisher's genres.
// Only promote broad genre labels and keep the provenance explicit.
const BROAD_GENRES = new Set([
  "Action", "Adventure", "Casual", "Indie", "Massively Multiplayer",
  "Racing", "RPG", "Simulation", "Sports", "Strategy",
]);

function positiveIds(value: unknown) {
  return Array.isArray(value) ? value.filter((id): id is number => Number.isInteger(id) && id > 0) : [];
}

function names(ids: number[], labels?: ReadonlyMap<number, string>) {
  return ids.flatMap((id) => {
    const name = labels?.get(id);
    return name && !name.startsWith("#") ? [name] : [];
  });
}

function unique(values: string[]) {
  return values.length ? [...new Set(values)] : null;
}

// A Store listing describes advertised platforms. Neither historical Mac
// playtime nor a Windows install tells us what Steam currently offers on Mac.
export function readSteamMacSupport(store: unknown): boolean | null {
  if (!isRecord(store)) return null;
  if (typeof store.macSupported === "boolean") return store.macSupported;
  const platforms = store.platforms;
  if (!isRecord(platforms)) return null;
  if (typeof platforms.mac === "boolean") return platforms.mac;
  // Browse omits false OS flags. Only infer "not listed" when another
  // desktop platform is explicit. A Deck-only payload is inconclusive.
  if (!("mac" in platforms) && (platforms.windows === true || platforms.steamos_linux === true)) return false;
  return null;
}

export function normalizeSteamStoreAppMetadata(raw: unknown, labels?: SteamStoreLabels): SteamStoreMetadata | null {
  if (!isRecord(raw)) return null;
  const tagIds = positiveIds(raw.tagids);
  const tagNames = names(tagIds, labels?.tags);
  const categoriesByType = isRecord(raw.categories) ? raw.categories : {};
  const categoryIds = [
    ...positiveIds(categoriesByType.supported_player_categoryids),
    ...positiveIds(categoriesByType.controller_categoryids),
    ...positiveIds(categoriesByType.feature_categoryids),
  ];
  const categories = parseDescriptions(raw.categories) ?? unique(names(categoryIds, labels?.categories));
  // Never replace a good tag list with just controller features or just
  // community labels during a dictionary outage.
  const missingLabels = labels && ((tagIds.length && !tagNames.length) ||
    (categoryIds.length && !categories?.length));
  const tags = missingLabels ? null : unique([...tagNames, ...(categories ?? [])]);
  const published = parseDescriptions(raw.genres);
  const genres = published ?? unique(tagNames.filter((name) => BROAD_GENRES.has(name)));
  const genreSource = published ? "steam_store" : genres ? "steam_tags" : null;
  const release = isRecord(raw.release) ? raw.release : {};
  const steamReleaseDate = [release.steam_release_date, release.original_steam_release_date, release.original_release_date]
    .find((value): value is number => typeof value === "number" && value > 0 && value <= Date.now() / 1000) ?? null;
  const releaseYear = release.is_coming_soon === true || release.coming_soon === true ? null
    : steamReleaseDate ? new Date(steamReleaseDate * 1000).getUTCFullYear() : parseReleaseYear(raw.release_date);

  const summary = isRecord(raw.reviews) && isRecord(raw.reviews.summary_filtered) ? raw.reviews.summary_filtered : {};
  const count = summary.review_count;
  const percent = summary.percent_positive;
  const steamReviewCount = typeof count === "number" && Number.isInteger(count) && count > 0 ? count : null;
  const steamReviewScore = steamReviewCount && typeof percent === "number" && percent >= 0 && percent <= 100
    ? Math.round(percent) : null;
  const steamReviewSummary = steamReviewCount && typeof summary.review_score_label === "string"
    ? summary.review_score_label.trim() || null : null;
  const steamDeckCompatibilityCategory = isRecord(raw.platforms)
    ? normalizeSteamDeckCompatibilityCategory(raw.platforms.steam_deck_compat_category) : null;
  const macSupported = readSteamMacSupport(raw);

  if (!genres && !tags && releaseYear == null && steamReviewScore == null && macSupported == null &&
    (!steamDeckCompatibilityCategory || steamDeckCompatibilityCategory === "unknown")) return null;

  return {
    genres,
    tags,
    categories,
    releaseYear,
    steamReviewScore,
    steamReviewCount,
    steamReviewSummary,
    steamDeckCompatibilityCategory,
    macSupported,
    raw: labels ? {
      source: "steam_store_browse", appid: raw.appid, genreSource, tagIds, categoryIds, steamReleaseDate,
      steamReviewCount, steamReviewScore, steamReviewSummary, steamDeckCompatibilityCategory, macSupported,
    } : raw,
  };
}

function parseDescriptions(value: unknown) {
  if (!Array.isArray(value)) return null;
  const descriptions = value
    .map((item) => (isRecord(item) ? String(item.description ?? "").trim() : ""))
    .filter(Boolean);
  return descriptions.length ? [...new Set(descriptions)] : null;
}

function parseReleaseYear(value: unknown) {
  if (!isRecord(value) || value.coming_soon === true) return null;
  const dateText = String(value.date ?? "");
  const match = dateText.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
