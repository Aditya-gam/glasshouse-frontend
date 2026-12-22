"use server";

import { z } from "zod";

import { BackendError } from "@/lib/dal/backend";
import { createAttackRun, readRun } from "@/lib/dal/runs";

/**
 * Server Actions for the audit run (M5.W / F5): start it, then follow it. The key makes a repeated
 * click or a retried request start one audit, not two. Demo mode never calls these.
 */

export type StartAuditResult =
  { ok: true; runId: string } | { ok: false; code: "consent" | "error" };

export async function startAuditAction(input: unknown): Promise<StartAuditResult> {
  const parsed = z.object({ key: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, code: "error" };
  try {
    const { runId } = await createAttackRun(parsed.data.key);
    return { ok: true, runId };
  } catch (error) {
    const consent = error instanceof BackendError && error.status === 403;
    return { ok: false, code: consent ? "consent" : "error" };
  }
}

export type AuditStatusResult =
  | { ok: true; status: string }
  /** `terminal`: the run can never be read (gone / not the caller's), so stop asking. */
  | { ok: false; terminal: boolean };

export async function auditStatusAction(input: unknown): Promise<AuditStatusResult> {
  const parsed = z.object({ runId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false, terminal: true };
  try {
    const { status } = await readRun(parsed.data.runId);
    return { ok: true, status };
  } catch (error) {
    const terminal = error instanceof BackendError && [401, 403, 404].includes(error.status);
    return { ok: false, terminal };
  }
}
