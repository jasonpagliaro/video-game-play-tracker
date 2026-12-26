const DAY = 86_400_000;

type EnrichmentRow = {
  steamAppId: number | null;
  storeAttemptedAt: Date | null;
  storeEnrichedAt: Date | null;
  protondbAttemptedAt?: string | null;
  incomplete: boolean;
  currentRotation: boolean;
  coopRotation: boolean;
  queueRank: number | null;
};

// Sort by when each title became due. Even a permanently delisted game goes
// behind the rest after an attempt. Multiple checks on one day advance the work.
export function planEnrichment(rows: EnrichmentRow[], now = Date.now()) {
  const knownAppIds = new Set<number>();
  const protondbAttempts = new Map<number, number>();
  const due = [];
  for (const row of rows) {
    if (!row.steamAppId) continue;
    knownAppIds.add(row.steamAppId);
    const checked = Date.parse(row.protondbAttemptedAt ?? "");
    if (Number.isFinite(checked)) protondbAttempts.set(row.steamAppId, checked);
    const last = row.storeAttemptedAt?.getTime();
    const failed = last != null && last > (row.storeEnrichedAt?.getTime() ?? 0);
    const days = failed ? 1 : row.incomplete ? 7 : 21;
    const dueAt = last == null ? 0 : last + days * DAY;
    if (dueAt <= now) due.push({
      id: row.steamAppId, dueAt,
      rank: row.currentRotation || row.coopRotation ? -1 : row.queueRank ?? Number.MAX_SAFE_INTEGER,
    });
  }
  due.sort((a, b) => a.dueAt - b.dueAt || a.rank - b.rank || a.id - b.id);
  return { knownAppIds, enrichmentOrder: due.map(row => row.id), protondbAttempts };
}
