import { z } from "zod";
import { GAME_STATUSES } from "./constants";

export const boardBatch = z.object({
  command: z.enum(["move_to_top", "move_to_bottom", "park", "return", "snooze"]),
  days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional(),
  selected: z.array(z.object({
    id: z.uuid(),
    status: z.enum(GAME_STATUSES),
    rank: z.number().int().nullable(),
    locked: z.boolean(),
    skipUntil: z.number().int().nullable(),
    deferUntilGameId: z.uuid().nullable().optional(),
  })).min(1).max(100),
});

export type BoardBatch = z.infer<typeof boardBatch>;
