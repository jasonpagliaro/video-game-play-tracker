import { z } from "zod";

import { CHECKIN_DECISIONS, GAME_STATUSES, type GameStatus } from "./constants";
import type { AppSettings, GameSummary } from "./types";

export type CheckInDecision = typeof CHECKIN_DECISIONS[number];

export const decisionLabels: Record<CheckInDecision, string> = {
  continue: "Keep playing",
  pause: "Pause",
  park: "Park for later",
  complete: "Completed",
  dnf: "Did not finish",
};

export type CheckInSummary = {
  id: string;
  date: number;
  minutes: number | null;
  decision: CheckInDecision;
};

export type CheckInGame = {
  id: string;
  title: string;
  status: GameStatus;
  currentRotation: boolean;
  coopRotation: boolean;
  playtimeMinutes: number;
  checkIn: CheckInSummary | null;
  checkInDue: boolean;
  firstCheckIn?: boolean;
};

export type CheckInEntry = CheckInSummary & {
  milestone: string | null;
  notes: string | null;
  fun: number | null;
  friction: number | null;
  desire: number | null;
};

const rating = z.number().int().min(1).max(5).optional();
export const checkInRequest = z.object({
  gameId: z.uuid(),
  expectedStatus: z.enum(GAME_STATUSES),
  expectedCoop: z.boolean(),
  expectedLastId: z.uuid().nullable(),
  decision: z.enum(CHECKIN_DECISIONS),
  milestone: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional(),
  reason: z.string().trim().max(240).optional(),
  fun: rating,
  friction: rating,
  desire: rating,
}).strict().refine(input => input.decision !== "dnf" || !!input.reason, {
  message: "Add a reason for stopping.", path: ["reason"],
});

export type CheckInInput = z.infer<typeof checkInRequest>;

// No lifetime-hours shortcut on a first check-in. A new playtime snapshot
// is needed to know how much was played between two decisions.
export function isCheckInDue(game: GameSummary, settings: AppSettings, now: Date) {
  if (!game.currentRotation && !game.coopRotation) return false;
  const previous = game.checkIn;
  const since = previous?.date ?? game.dateStarted?.getTime();
  const days = settings.checkinIntervalDays;
  const hours = settings.checkinIntervalHoursPlayed;
  return (days > 0 && since != null && now.getTime() - since >= days * 86_400_000) ||
    (hours > 0 && previous?.minutes != null && game.playtimeMinutes - previous.minutes >= hours * 60);
}

// When no enabled interval can run yet, offer a baseline without calling the game overdue.
export function needsCheckInBaseline(game: GameSummary, settings: AppSettings) {
  if (!game.currentRotation && !game.coopRotation) return false;
  const days = settings.checkinIntervalDays > 0;
  const hours = settings.checkinIntervalHoursPlayed > 0;
  if (days && (game.checkIn || game.dateStarted)) return false;
  if (hours && game.checkIn?.minutes != null) return false;
  return days || hours;
}
