import {
  EMPTY_DECK_PLAYABILITY,
  normalizeProtonDbTier,
  normalizeSteamDeckCompatibilityCategory,
  normalizeSteamDeckCompatibilityItem,
  type DeckPlayabilityData,
  type SteamDeckCompatibilityCategory,
  type SteamDeckCompatibilityItem,
} from "@/lib/steam/deck-playability";
import { isRecord, type SteamStoreMetadata } from "@/lib/steam/metadata";

const STEAM_STORE_BASE = "https://store.steampowered.com";
const PROTONDB_BASE = "https://www.protondb.com";
const DEFAULT_CONCURRENCY = 4;
const DEFAULT_REQUEST_TIMEOUT_MS = 7000;

export type DeckPlayabilityFetchResult = {
  playabilityByAppId: Map<number, DeckPlayabilityData>;
  failedAppIds: Set<number>;
};

type SteamDeckCompatibilityPayload = {
  category: SteamDeckCompatibilityCategory | null;
  items: SteamDeckCompatibilityItem[] | null;
  raw: Record<string, unknown>;
};

type ProtonDbPayload = {
  tier: string;
  confidence: string | null;
  score: number | null;
  reportCount: number | null;
  raw: Record<string, unknown>;
};

export async function fetchDeckPlayabilityForAppIds(
  appIds: number[],
  options: {
    concurrency?: number; requestTimeoutMs?: number; perAppLimit?: number;
    metadataByAppId?: ReadonlyMap<number, SteamStoreMetadata>;
  } = {},
): Promise<DeckPlayabilityFetchResult> {
  const validAppIds = [
    ...new Set(appIds.filter((appId) => Number.isInteger(appId) && appId > 0).map((appId) => Math.trunc(appId))),
  ];
  const playabilityByAppId = new Map<number, DeckPlayabilityData>();
  const failedAppIds = new Set<number>();
  const concurrency = Math.max(1, Math.trunc(options.concurrency ?? DEFAULT_CONCURRENCY));
  const requestTimeoutMs = Math.max(1000, Math.trunc(options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS));

  const detailed = new Set(validAppIds.slice(0, options.perAppLimit ?? validAppIds.length));
  await runWithConcurrency(validAppIds, concurrency, async (appId) => {
    const category = options.metadataByAppId?.get(appId)?.steamDeckCompatibilityCategory;
    const official = category ? { category, items: null, raw: { source: "steam_store_browse", category } } : null;
    if (!detailed.has(appId)) {
      if (official && category !== "unknown") playabilityByAppId.set(appId, makePlayability(official, null));
      return;
    }
    const result = await fetchDeckPlayabilityForAppId(appId, requestTimeoutMs, official);
    if (result.playability) {
      playabilityByAppId.set(appId, result.playability);
    } else if (result.failed) {
      failedAppIds.add(appId);
    }
  });

  return { playabilityByAppId, failedAppIds };
}

export function extractSteamDeckCompatibilityFromHtml(html: string, expectedAppId?: number): SteamDeckCompatibilityPayload | null {
  const match = html.match(/\sdata-deckcompatibility="([^"]+)"/);
  if (!match) return null;

  const decoded = decodeHtmlAttribute(match[1]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || (expectedAppId != null && String(parsed.appid) !== String(expectedAppId))) return null;

  const category = normalizeSteamDeckCompatibilityCategory(parsed.resolved_category);
  const items = Array.isArray(parsed.resolved_items)
    ? parsed.resolved_items.filter(isRecord).map(normalizeSteamDeckCompatibilityItem)
    : null;

  return {
    category,
    items: items?.length ? items : null,
    raw: parsed,
  };
}

export function normalizeProtonDbSummary(raw: unknown): ProtonDbPayload | null {
  // Best and trending tiers cannot stand in for the aggregate.
  if (!isRecord(raw) || typeof raw.tier !== "string") return null;
  const tier = normalizeProtonDbTier(raw.tier);
  if (!tier || !["borked", "bronze", "silver", "gold", "platinum", "pending"].includes(tier)) return null;
  const score = normalizeFiniteNumber(raw.score);
  const total = normalizeNonnegativeInteger(raw.total);
  const confidence = typeof raw.confidence === "string" && raw.confidence.trim() ? raw.confidence.trim() : null;

  return {
    tier,
    confidence,
    score: tier !== "pending" && score != null && score >= 0 && score <= 1 ? score : null,
    reportCount: total,
    raw,
  };
}

async function fetchDeckPlayabilityForAppId(
  appId: number, requestTimeoutMs: number, official: SteamDeckCompatibilityPayload | null,
) {
  let failed = false;
  const [steamResult, protonDbResult] = await Promise.all([
    official ?? fetchSteamDeckCompatibility(appId, requestTimeoutMs).catch(() => {
      failed = true;
      return null;
    }),
    fetchProtonDbSummary(appId, requestTimeoutMs).catch(() => {
      failed = true;
      return null;
    }),
  ]);

  const rated = steamResult?.category && steamResult.category !== "unknown" ? steamResult : null;
  return {
    failed,
    playability: rated || protonDbResult ? makePlayability(rated, protonDbResult) : null,
  };
}

function makePlayability(steamResult: SteamDeckCompatibilityPayload | null, protonDbResult: ProtonDbPayload | null): DeckPlayabilityData {
  const now = new Date();
  // The database merges these keys. Only advance the date for the source
  // that actually supplied a rating, including Steam-only Store Browse checks.
  return {
    ...EMPTY_DECK_PLAYABILITY,
    steamDeckCompatibilityCategory: steamResult?.category ?? null,
    steamDeckCompatibilityItems: steamResult?.items ?? null,
    protondbTier: protonDbResult?.tier ?? null,
    protondbConfidence: protonDbResult?.confidence ?? null,
    protondbScore: protonDbResult?.score ?? null,
    protondbReportCount: protonDbResult?.reportCount ?? null,
    deckPlayabilityUpdatedAt: now,
    deckPlayabilityRaw: {
      ...(steamResult && { steam: steamResult.raw, steamDeckCheckedAt: now.toISOString() }),
      ...(protonDbResult && { protondb: protonDbResult.raw, protondbCheckedAt: now.toISOString() }),
    },
  };
}

async function fetchSteamDeckCompatibility(appId: number, requestTimeoutMs: number) {
  const url = new URL(`/app/${appId}/`, STEAM_STORE_BASE);
  url.searchParams.set("cc", "US");
  url.searchParams.set("l", "english");
  const response = await fetchWithTimeout(url, requestTimeoutMs);
  if (!response.ok) throw new Error(`Steam Deck compatibility request failed with HTTP ${response.status}.`);
  return extractSteamDeckCompatibilityFromHtml(await response.text(), appId);
}

async function fetchProtonDbSummary(appId: number, requestTimeoutMs: number) {
  const response = await fetchWithTimeout(new URL(`/api/v1/reports/summaries/${appId}.json`, PROTONDB_BASE), requestTimeoutMs);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`ProtonDB summary request failed with HTTP ${response.status}.`);
  return normalizeProtonDbSummary(await response.json());
}

async function fetchWithTimeout(url: URL, timeoutMs: number) {
  // The deadline also covers reading the body after the response headers arrive.
  return fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "user-agent": "video-game-play-tracker/0.1 deck-playability" },
  });
}

async function runWithConcurrency<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const item = items[index];
      index += 1;
      await worker(item);
    }
  });
  await Promise.all(workers);
}

function decodeHtmlAttribute(value: string) {
  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function normalizeFiniteNumber(value: unknown) {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeNonnegativeInteger(value: unknown) {
  const parsed = normalizeFiniteNumber(value);
  return parsed != null && Number.isInteger(parsed) && parsed >= 0 && parsed <= 2_147_483_647 ? parsed : null;
}
