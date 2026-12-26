import {
  isRecord, normalizeSteamStoreAppMetadata, readSteamMacSupport,
  type SteamStoreLabels, type SteamStoreMetadata, type SteamStoreMetadataFetchResult,
} from "./metadata";

export const STORE_BATCH_SIZE = 32;
export const MAC_LOOKUP_LIMIT = STORE_BATCH_SIZE * 4;
const STEAM_API = "https://api.steampowered.com";
let labelsCache: { expires: number; labels: Promise<SteamStoreLabels> } | undefined;

async function getResponse(url: URL) {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`Steam Store returned HTTP ${response.status}.`);
  const json: unknown = await response.json();
  if (!isRecord(json) || !isRecord(json.response)) throw new Error("Missing Steam Store response.");
  return json.response;
}

async function getLabels(type: keyof SteamStoreLabels) {
  const labels = new Map<number, string>();
  const path = type === "tags" ? "/IStoreService/GetTagList/v1/" : "/IStoreBrowseService/GetStoreCategories/v1/";
  try {
    const response = await getResponse(new URL(path + "?language=english", STEAM_API));
    const rows = response[type];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!isRecord(row)) continue;
        const id = type === "tags" ? row.tagid : row.categoryid;
        const name = type === "tags" ? row.name : row.display_name;
        if (typeof id === "number" && typeof name === "string" && name.trim()) labels.set(id, name.trim());
      }
    }
  } catch {
    // A missing dictionary should not suppress release, review and Deck data.
  }
  return labels;
}

function getStoreLabels() {
  if (labelsCache && labelsCache.expires > Date.now()) return labelsCache.labels;
  const labels = Promise.all([getLabels("tags"), getLabels("categories")]).then(([tags, categories]) => {
    if (!tags.size || !categories.size) labelsCache = undefined;
    return { tags, categories };
  });
  labelsCache = { expires: Date.now() + 86_400_000, labels };
  return labels;
}

function uniqueAppIds(appIds: number[]) {
  return [...new Set(appIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
}

// The public Browse endpoint accepts multiple apps. The legacy Store appdetails
// endpoint rejects a multi-app request for more than price data.
async function* browseItems(ids: number[], fields: Record<string, boolean | number>) {
  for (let index = 0; index < ids.length; index += STORE_BATCH_SIZE) {
    const chunk = ids.slice(index, index + STORE_BATCH_SIZE);
    const url = new URL("/IStoreBrowseService/GetItems/v1/", STEAM_API);
    url.searchParams.set("input_json", JSON.stringify({
      ids: chunk.map((appid) => ({ appid })),
      context: { language: "english", country_code: "US" },
      data_request: fields,
    }));
    try {
      const { store_items: items } = await getResponse(url);
      if (!Array.isArray(items)) break;
      for (const item of items) {
        if (!isRecord(item) || item.success !== 1 || item.visible === false ||
          typeof item.appid !== "number" || !chunk.includes(item.appid) ||
          (item.id != null && item.id !== item.appid) || (item.item_type != null && item.item_type !== 0)) continue;
        yield [item.appid, item] as const;
      }
    } catch {
      // Preserve prior results. Short-circuit on outages/rate limits instead of
      // issuing the rest of a potentially large backfill to a failing endpoint.
      break;
    }
  }
}

// An on-demand platform lookup needs no dictionaries, account data or API key.
// Keep unknown and failed IDs out of the result so saved evidence survives.
export async function fetchMacPlatforms(appIds: number[]): Promise<Map<number, boolean>> {
  const ids = uniqueAppIds(appIds).slice(0, MAC_LOOKUP_LIMIT);
  const result = new Map<number, boolean>();
  for await (const [id, item] of browseItems(ids, { include_platforms: true })) {
    const supported = readSteamMacSupport(item);
    if (supported != null) result.set(id, supported);
  }
  return result;
}

export async function fetchSteamStoreMetadataForAppIds(appIds: number[]): Promise<SteamStoreMetadataFetchResult> {
  const ids = uniqueAppIds(appIds);
  const metadataByAppId = new Map<number, SteamStoreMetadata>();
  const failedAppIds = new Set(ids);
  if (!ids.length) return { metadataByAppId, failedAppIds };

  const labels = getStoreLabels();
  const fields = {
    include_categories: true, include_tag_count: 20, include_reviews: true,
    include_release: true, include_platforms: true,
  };
  for await (const [id, item] of browseItems(ids, fields)) {
    const metadata = normalizeSteamStoreAppMetadata(item, await labels);
    if (!metadata) continue;
    metadataByAppId.set(id, metadata);
    failedAppIds.delete(id);
  }
  return { metadataByAppId, failedAppIds };
}
