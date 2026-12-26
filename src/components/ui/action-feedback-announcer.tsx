"use client";

import { useEffect, useState, useTransition } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { undoBoardAction } from "@/server/actions/game-actions";

import {
  ACTION_FEEDBACK_COOKIE,
  type ActionFeedbackPayload,
} from "@/lib/action-feedback";

export function ActionFeedbackAnnouncer({
  feedback,
}: {
  feedback: ActionFeedbackPayload | null;
}) {
  const feedbackId = feedback?.id;
  const [expired, setExpired] = useState<string>();
  const [pending, startUndo] = useTransition();
  const [failure, setFailure] = useState<string>();
  const undoToken = feedback?.undoToken;

  useEffect(() => {
    if (!feedbackId) return;
    document.cookie = `${ACTION_FEEDBACK_COOKIE}=; Max-Age=0; path=/; SameSite=Lax`;
    const timer = window.setTimeout(() => setExpired(feedbackId), undoToken ? 15000 : 5000);
    return () => window.clearTimeout(timer);
  }, [feedbackId, undoToken]);

  if (!feedback || expired === feedback.id) return null;

  const Icon = feedback.status === "success" ? CheckCircle2 : XCircle;
  const tone =
    feedback.status === "success"
      ? "border-emerald-500/50 bg-emerald-500 text-emerald-950"
      : "border-destructive/60 bg-destructive text-destructive-foreground";

  return (
    <div
      key={feedback.id}
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium shadow-lg ${tone}`}
      style={undoToken ? undefined : { animation: "action-feedback-dismiss 5s ease-in forwards" }}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{failure === feedback.id ? "Couldn't confirm Undo. Refresh to check." : feedback.message}</span>
      {undoToken && <button type="button" disabled={pending}
        className="pointer-events-auto rounded-md border border-current px-3 py-1.5 font-bold hover:bg-black/10 disabled:opacity-60"
        onClick={() => startUndo(async () => {
          try { await undoBoardAction(undoToken); } catch { setFailure(feedback.id); }
        })}>
        {pending ? "Undoing…" : "Undo"}
      </button>}
    </div>
  );
}
