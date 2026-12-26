import { z } from "zod";

export const BEDTIME_BATCH_LIMIT = 20;

const edit = z.object({
  gameId: z.uuid(),
  command: z.enum(["add", "remove", "tried", "impression", "move_before", "move_after"]),
  alsoAdd: z.array(z.uuid()).min(1).max(BEDTIME_BATCH_LIMIT - 1).optional(),
  suggested: z.boolean().optional(),
  targetGameId: z.uuid().optional(),
  tried: z.boolean().optional(),
  impression: z.string().max(280).optional(),
});
export type BedtimeEdit = z.infer<typeof edit>;

// Ranks come from the last rendered list. Never accept a new rank from a tab.
export const bedtimeRequest = edit.extend({
  expectedRank: z.number().int().positive().nullable(),
  expectedTargetRank: z.number().int().positive().optional(),
  previousTried: z.boolean().optional(),
  previousImpression: z.string().max(280).nullable().optional(),
}).strict().refine((item) => {
  if (item.command === "add") {
    const ids = [item.gameId, ...(item.alsoAdd ?? [])];
    return item.expectedRank === null && new Set(ids.map(id => id.toLowerCase())).size === ids.length;
  }
  if (item.expectedRank === null || item.alsoAdd || item.suggested !== undefined) return false;
  switch (item.command) {
    case "tried": return item.tried !== undefined && item.previousTried !== undefined;
    case "impression": return item.impression !== undefined && item.previousImpression !== undefined;
    case "remove": return true;
    default: return !!item.targetGameId && item.targetGameId !== item.gameId && !!item.expectedTargetRank;
  }
});
export type BedtimeRequest = z.infer<typeof bedtimeRequest>;

export function bedtimeMoves(
  ordered: { id: string; bedtimeRank: number }[],
  edit: BedtimeRequest,
) {
  const source = ordered.find(row => row.id === edit.gameId);
  const target = ordered.find(row => row.id === edit.targetGameId);
  if (!source || !target || source === target || source.bedtimeRank !== edit.expectedRank ||
      target.bedtimeRank !== edit.expectedTargetRank) {
    throw new Error("Bedtime changed elsewhere. Refresh and try again.");
  }
  const next = ordered.filter(row => row !== source);
  next.splice(next.indexOf(target) + (edit.command === "move_after" ? 1 : 0), 0, source);
  return next.flatMap((row, index) => row === ordered[index] ? [] : [{ id: row.id, rank: ordered[index].bedtimeRank }]);
}
