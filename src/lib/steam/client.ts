import { getSteamApiKey } from "@/lib/env";
import { parseSteamIdentifier } from "./identifier";
import {
  buildSteamLibraryPreview,
  type RawSteamOwnedGame,
  type SteamAccountProfile,
  type SteamLibraryPreview,
} from "./library";
import { fetchDeckPlayabilityForAppIds } from "./deck-playability-fetch";
import { fetchSteamStoreMetadataForAppIds, STORE_BATCH_SIZE } from "./store-browse";

export { fetchSteamStoreMetadataForAppIds };

const STEAM_API_BASE = "https://api.steampowered.com";
const PER_APP_LIMIT = 8;

// Keep optional store and Deck requests bounded independently of library size.
// Purchases go first. Rotate remaining slots so existing titles get revisited.
export function selectEnrichmentIds(
  appIds: number[], known: ReadonlySet<number>, now = Date.now(), enrichmentOrder?: readonly number[],
) {
  const valid = [...new Set(appIds.filter((id) => Number.isInteger(id) && id > 0))];
  const additions = valid.filter((id) => !known.has(id));
  if (enrichmentOrder) {
    const current = new Set(valid);
    const due = enrichmentOrder.filter((id) => current.has(id) && known.has(id));
    return [...new Set([...additions, ...due])].slice(0, STORE_BATCH_SIZE);
  }
  const existing = valid.filter((id) => known.has(id));
  const offset = (Math.floor(now / 86_400_000) * PER_APP_LIMIT) % (existing.length || 1);
  return [...additions, ...existing.slice(offset), ...existing.slice(0, offset)].slice(0, PER_APP_LIMIT);
}

// Rotate the detailed lookups within the existing Store batch. Stable Store
// ordering would otherwise leave the same 24 of 32 games unchecked each time.
export function orderDeckChecks(ids: number[], attempts?: ReadonlyMap<number, number>) {
  return [...ids].sort((a, b) => (attempts?.get(a) ?? 0) - (attempts?.get(b) ?? 0));
}

type ResolveVanityResponse = {
  response?: {
    success?: number;
    steamid?: string;
    message?: string;
  };
};

type PlayerSummariesResponse = {
  response?: {
    players?: Array<{
      steamid?: string;
      personaname?: string;
      profileurl?: string;
    }>;
  };
};

type OwnedGamesResponse = {
  response?: {
    game_count?: number;
    games?: RawSteamOwnedGame[];
  };
};

export async function fetchSteamLibraryPreview(
  identifier: string,
  options: {
    sampleLimit?: number; enrichMetadata?: boolean;
    knownAppIds?: ReadonlySet<number>; enrichmentOrder?: readonly number[];
    protondbAttempts?: ReadonlyMap<number, number>;
  } = {},
): Promise<SteamLibraryPreview> {
  const parsed = parseSteamIdentifier(identifier);
  const steamid64 = parsed.kind === "steamid64" ? parsed.steamid64 : await resolveVanityUrl(parsed.vanity);
  const [account, games] = await Promise.all([fetchPlayerSummary(steamid64), fetchOwnedGames(steamid64)]);
  const appIds = options.enrichMetadata === false ? [] : selectEnrichmentIds(
    games.map((game) => Number(game.appid)), options.knownAppIds ?? new Set(), Date.now(), options.enrichmentOrder,
  );
  const metadata = await fetchSteamStoreMetadataForAppIds(appIds);
  const deckIds = orderDeckChecks(appIds, options.protondbAttempts);
  const deckPlayability = await fetchDeckPlayabilityForAppIds(deckIds, {
    requestTimeoutMs: 3000, perAppLimit: PER_APP_LIMIT, metadataByAppId: metadata.metadataByAppId,
  });

  const preview = buildSteamLibraryPreview({
    identifier,
    account,
    games,
    storeMetadataByAppId: metadata.metadataByAppId,
    metadataFailedAppIds: metadata.failedAppIds,
    deckPlayabilityByAppId: deckPlayability.playabilityByAppId,
    deckPlayabilityFailedAppIds: deckPlayability.failedAppIds,
    sampleLimit: options.sampleLimit,
  });
  return { ...preview, metadataAttemptedAppIds: appIds, protondbAttemptedAppIds: deckIds.slice(0, PER_APP_LIMIT) };
}

async function resolveVanityUrl(vanity: string) {
  const json = await steamGetJson<ResolveVanityResponse>("/ISteamUser/ResolveVanityURL/v1/", {
    vanityurl: vanity,
    url_type: "1",
  });
  const response = json.response;
  if (response?.success === 1 && response.steamid) return response.steamid;
  throw new Error(response?.message || "Steam vanity profile was not found.");
}

async function fetchPlayerSummary(steamid64: string): Promise<SteamAccountProfile> {
  const json = await steamGetJson<PlayerSummariesResponse>("/ISteamUser/GetPlayerSummaries/v2/", {
    steamids: steamid64,
  });
  const player = json.response?.players?.[0];
  return {
    steamid64,
    displayName: player?.personaname ?? null,
    customProfileId: extractCustomProfileId(player?.profileurl ?? null),
    profileUrl: player?.profileurl ?? `https://steamcommunity.com/profiles/${steamid64}/`,
  };
}

async function fetchOwnedGames(steamid64: string) {
  const json = await steamGetJson<OwnedGamesResponse>("/IPlayerService/GetOwnedGames/v1/", {
    steamid: steamid64,
    include_appinfo: "true",
    include_played_free_games: "true",
  });
  const games = json.response?.games ?? [];
  if (!Array.isArray(games) || (json.response?.game_count != null && json.response.game_count !== games.length)) {
    throw new Error("Steam returned an incomplete library. Try again later.");
  }
  return games;
}

async function steamGetJson<T>(path: string, params: Record<string, string>) {
  const apiKey = getSteamApiKey();
  if (!apiKey) throw new Error("STEAM_API_KEY is not configured.");

  const url = new URL(path, STEAM_API_BASE);
  url.searchParams.set("key", apiKey);
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (response.status === 429) {
    throw new Error("Steam API rate limit reached. Try again later.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error("Steam API rejected the request. Check the API key and profile privacy.");
  }
  if (!response.ok) {
    throw new Error(`Steam API request failed with HTTP ${response.status}.`);
  }

  return (await response.json()) as T;
}

function extractCustomProfileId(profileUrl: string | null) {
  if (!profileUrl) return null;
  try {
    const url = new URL(profileUrl);
    const [scope, value] = url.pathname.split("/").filter(Boolean);
    return scope === "id" ? value ?? null : null;
  } catch {
    return null;
  }
}
