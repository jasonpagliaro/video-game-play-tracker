import { randomUUID } from "node:crypto";
import { and, desc, eq, max, sql } from "drizzle-orm";

import { checkIns, games, milestones } from "@/db/schema";
import { checkInRequest, type CheckInEntry, type CheckInInput } from "@/lib/backlog/check-ins";
import { isQueueEligible, QUEUE_RULES } from "@/lib/backlog/queue";
import { buildParkForLaterPatch, isRotationSkipActive } from "@/lib/backlog/rotation-fill";
import { transitionGameStatus } from "@/lib/backlog/status";
import { isDatabaseConfigured } from "@/lib/env";
import { type AppUser, withUserDb } from "./client";
import { getSettingsForUser, insertStatusHistoryIfChanged, withBoardChange } from "./repository";

export async function getCheckInHistory(user: AppUser, gameId: string): Promise<CheckInEntry[]> {
  if (!isDatabaseConfigured()) return [];
  return withUserDb(user, async tx => {
    const rows = await tx.select({
      id: checkIns.id, date: checkIns.checkinDate, minutes: checkIns.playtimeMinutes,
      decision: checkIns.decision, milestone: milestones.milestoneName, notes: checkIns.notes,
      fun: checkIns.funRating, friction: checkIns.frictionRating, desire: checkIns.desireToContinueRating,
    }).from(checkIns).leftJoin(milestones, and(eq(milestones.checkInId, checkIns.id),
      eq(milestones.userId, user.id), eq(milestones.gameId, gameId)))
      .where(and(eq(checkIns.userId, user.id), eq(checkIns.gameId, gameId)))
      .orderBy(desc(checkIns.checkinDate), desc(checkIns.id));
    return rows.map(row => ({ ...row, date: row.date.getTime() }));
  });
}

export async function saveCheckIn(user: AppUser, input: CheckInInput) {
  const { gameId, expectedStatus, expectedCoop, expectedLastId, decision, milestone, notes, reason, fun, friction, desire } =
    checkInRequest.parse(input);
  const id = randomUUID();
  return withBoardChange(user, async tx => {
    const where = and(eq(games.userId, user.id), eq(games.id, gameId));
    const [game] = await tx.select().from(games).where(where).for("update");
    if (!game || game.status !== expectedStatus || game.coopRotation !== expectedCoop ||
        game.currentRotation === expectedCoop || game.queueRank != null || isRotationSkipActive(game) ||
        !isQueueEligible({ ...game, currentRotation: false, coopRotation: false })) {
      throw new Error("This game is no longer in the same rotation. Refresh before checking in.");
    }
    const [previous] = await tx.select({ id: checkIns.id, minutes: checkIns.playtimeMinutes }).from(checkIns)
      .where(and(eq(checkIns.userId, user.id), eq(checkIns.gameId, gameId)))
      .orderBy(desc(checkIns.checkinDate), desc(checkIns.id)).limit(1);
    if ((previous?.id ?? null) !== expectedLastId) {
      throw new Error("A check-in changed elsewhere. Refresh to see the latest entry.");
    }

    const now = new Date();
    await tx.insert(checkIns).values({
      id, userId: user.id, gameId, decision, statusAtCheckin: game.status,
      checkinDate: sql`clock_timestamp()`, playtimeMinutes: game.playtimeMinutes,
      hoursSinceLastCheckin: previous?.minutes != null && game.playtimeMinutes >= previous.minutes
        ? (game.playtimeMinutes - previous.minutes) / 60 : null,
      notes: notes || null, funRating: fun, frictionRating: friction, desireToContinueRating: desire,
    });
    if (milestone) {
      await tx.insert(milestones).values({
        userId: user.id, gameId, checkInId: id, milestoneName: milestone,
        milestoneType: "manual", completed: true, completedAt: now,
      });
    }

    if (decision === "continue") return;
    if (decision === "pause") {
      // Append without rewriting any other rank, including deferred games.
      const [last] = await tx.select({ rank: max(games.queueRank) }).from(games).where(eq(games.userId, user.id));
      const step = QUEUE_RULES.rankStep;
      const queueRank = (Math.floor((last.rank ?? 0) / step) + 1) * step;
      await tx.update(games).set({ currentRotation: false, coopRotation: false, queueRank, updatedAt: now }).where(where);
      return;
    }

    const settings = await getSettingsForUser(tx, user.id);
    const status = decision === "park" ? "parked" : decision === "complete" ? "completed" : "dnf";
    const patch = status === "parked"
      ? { ...buildParkForLaterPatch(settings, now), coopRotation: false,
          installed: settings.parkedSetsInstalledFalse ? false : game.installed }
      : transitionGameStatus({ game, settings, newStatus: status, dnfReason: reason, activeCount: 0, now });
    await tx.update(games).set({ ...patch, updatedAt: now }).where(where);
    await insertStatusHistoryIfChanged(tx, user.id, game, status, "Changed at check-in");
  }, id);
}
