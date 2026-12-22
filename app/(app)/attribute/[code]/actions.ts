"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { confirmCandidate } from "@/lib/dal/inferences";

/**
 * Server Action for confirm/deny (F4). Client input is untrusted and validated here; the
 * DAL authenticates, and the backend decides whether the inference is the caller's. Demo mode
 * never calls this, so `ok: true` always means the answer is stored.
 */

export type ConfirmInferenceResult =
  { ok: true; confirmed: boolean } | { ok: false; code: "error" };

const confirmInputSchema = z.object({
  inferenceId: z.uuid(),
  candidateId: z.uuid(),
  confirmed: z.boolean(),
});

export async function confirmInferenceAction(input: unknown): Promise<ConfirmInferenceResult> {
  const parsed = confirmInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "error" };
  const { inferenceId, candidateId, confirmed } = parsed.data;

  let stored: boolean;
  try {
    stored = await confirmCandidate(inferenceId, candidateId, confirmed);
  } catch {
    return { ok: false, code: "error" };
  }
  // Back/forward navigation reuses the cached page, which still holds the previous answer.
  refresh();
  return { ok: true, confirmed: stored };
}
