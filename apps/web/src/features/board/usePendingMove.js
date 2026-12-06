import { BOARD_COLUMN_LABELS } from "@vera/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api } from "@/lib/apiClient";

import { BOARD_MOVE_KEYS } from "./api";
import { apiPath, UNDO_MS } from "./moves";

/**
 * Sends one simple move (the existing /advance route) and reports it. A plain function, not a hook callback, so a move
 * flushed while the page unmounts is still sent and reported (the Toaster lives at the app root). Any error (409 / 422
 * from the server, network) → the server's message; the board is refetched either way, so the card shows where the
 * server put it.
 */
export async function commitMove(queryClient, { card, action, vacancyId }) {
  let ok = false;
  try {
    await api.post(apiPath(action, card, vacancyId), { to: action.to[0] });
    ok = true;
    // decision 58 (owner): the in-app notice always goes out; the email depends on the type's active template (55)
    toast.success(`${card.applicantName} moved to ${BOARD_COLUMN_LABELS[action.toColumn]}. They were notified in VERA.`);
  } catch (error) {
    toast.error(error.message);
  }
  await Promise.all(BOARD_MOVE_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  return ok;
}

/**
 * Decision 58 / A4: the delayed commit of a simple move. ONE pending move at a time: the card shows in its target
 * column at once, a toast offers Undo, and the request is sent only when the 6 s timer ends (its own timer: hovering the
 * toast does not pause it). Undo = nothing was sent. Starting another move, changing a filter or leaving the page
 * (unmount) sends the pending move right away; closing the tab or reloading sends nothing (said in the toast).
 * `pending` = { applicationId, toColumn } while a move waits or is being sent (the board draws the card there).
 */
export function usePendingMove() {
  const queryClient = useQueryClient();
  const waiting = useRef(null); // { card, action, vacancyId, timer, toastId }
  const [pending, setPending] = useState(null);

  const flush = useCallback(() => {
    const move = waiting.current;
    if (!move) return;
    waiting.current = null;
    clearTimeout(move.timer);
    toast.dismiss(move.toastId);
    // commitMove resolves after the refetch: on success the board already shows the card there; on a failure it
    // snaps back to where the server has it
    commitMove(queryClient, move).then(() => {
      setPending((current) => (current?.applicationId === move.card.applicationId ? null : current));
    });
  }, [queryClient]);

  const undo = useCallback(() => {
    const move = waiting.current;
    if (!move) return;
    waiting.current = null;
    clearTimeout(move.timer);
    toast.dismiss(move.toastId);
    setPending(null);
    toast.info("Move undone. Nothing was sent.");
  }, []);

  const start = useCallback(
    (card, action, vacancyId) => {
      flush(); // one pending move at a time: the earlier one is sent now
      const toastId = toast.info(`${card.applicantName} → ${BOARD_COLUMN_LABELS[action.toColumn]}. Sending in ${UNDO_MS / 1000} s.`, {
        description: "Leaving this page sends it now; closing the tab cancels it.",
        duration: Infinity, // dismissed by the timer, Undo or a flush
        action: { label: "Undo", onClick: () => undo() },
      });
      waiting.current = { card, action, vacancyId, toastId, timer: setTimeout(() => flush(), UNDO_MS) };
      setPending({ applicationId: card.applicationId, toColumn: action.toColumn });
    },
    [flush, undo],
  );

  // Leaving the page (route change, unmount) sends the waiting move.
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  useEffect(() => () => flushRef.current(), []);

  return { pending, start, undo, flush };
}
