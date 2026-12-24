"use server";

import { auth, reverificationError } from "@clerk/nextjs/server";
import { z } from "zod";

import { CONSENT_POLICIES } from "@/lib/consent/policy";
import {
  eraseAccount,
  getAccount,
  grantConsent,
  requestExport,
  revokeConsent,
  setRetention,
} from "@/lib/dal/account";
import { BackendError } from "@/lib/dal/backend";
import { readRun } from "@/lib/dal/runs";
import { consentPurposeSchema, retentionSchema, type AccountInfo } from "@/lib/schemas/account";

/**
 * Server Actions for the Account screen (F3). Untrusted client input is validated
 * here; authentication happens inside the DAL on every call. Demo mode never calls these.
 * Success means the backend confirmed it: a 501 is "unavailable" (the route is not built
 * yet, so nothing happened) and everything else is an error.
 */

type Failure = { ok: false; code: "unavailable" | "error" };

export type AccountActionResult =
  { ok: true; account?: AccountInfo } | Failure | { ok: false; code: "stale_policy" };

function toFailure(error: unknown): Failure {
  const notBuilt = error instanceof BackendError && error.status === 501;
  return { ok: false, code: notBuilt ? "unavailable" : "error" };
}

const consentInputSchema = z.object({
  purpose: consentPurposeSchema,
  grant: z.boolean(),
  /** Required for grants (WC.1); ignored for revokes. */
  policyVersion: z.string().optional(),
});

export async function updateConsentAction(input: unknown): Promise<AccountActionResult> {
  const parsed = consentInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "error" };
  const { purpose, grant, policyVersion } = parsed.data;

  try {
    if (grant) {
      // Trust-boundary re-check: never grant against text this build doesn't hold.
      if (!policyVersion || !(policyVersion in CONSENT_POLICIES)) {
        return { ok: false, code: "error" };
      }
      const result = await grantConsent(purpose, policyVersion);
      if (result === "stale_policy") return { ok: false, code: "stale_policy" };
      return { ok: true, account: result };
    }
    await revokeConsent(purpose);
  } catch (error) {
    return toFailure(error);
  }
  // The revoke COMMITTED (204). A failed re-read must not be reported as "nothing
  // changed" — return success without the account and let the UI reflect the revoke.
  try {
    return { ok: true, account: await getAccount() };
  } catch {
    return { ok: true };
  }
}

const retentionInputSchema = z.object({ retention: retentionSchema });

export async function updateRetentionAction(input: unknown): Promise<AccountActionResult> {
  const parsed = retentionInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "error" };
  try {
    return { ok: true, account: await setRetention(parsed.data.retention) };
  } catch (error) {
    return toFailure(error);
  }
}

export type ExportActionResult = { ok: true; runId: string } | Failure;

export async function requestExportAction(): Promise<ExportActionResult> {
  try {
    const { runId } = await requestExport();
    return { ok: true, runId };
  } catch (error) {
    return toFailure(error);
  }
}

export type ExportStatusResult = { ok: true; status: string } | { ok: false };

/** Poll the export run (D2: exports are runs and reuse the existing polling). */
export async function exportRunStatusAction(input: unknown): Promise<ExportStatusResult> {
  const parsed = z.object({ runId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    const run = await readRun(parsed.data.runId);
    return { ok: true, status: run.status };
  } catch {
    return { ok: false };
  }
}

/** `busy`: a job is still using the account's data, and the backend deleted nothing. */
export type EraseActionResult = { ok: true } | Failure | { ok: false; code: "busy" };
/** Clerk's signal to `useReverification`: confirm it is you, then the call is repeated. */
type ReverificationNeeded = ReturnType<typeof reverificationError<"strict">>;

/**
 * D5 step 1: the backend's synchronous erasure (objects → rows → DEK cascade = the
 * crypto-shred). The CLIENT performs step 2 (Clerk identity deletion + sign-out) only on
 * `ok: true`, which means the backend answered 204. Removing the sign-in while the data is
 * still there would leave data nobody can reach or delete.
 *
 * A signed-in user must have confirmed their identity in the last 10 minutes. Clerk asks the same
 * before it deletes the sign-in, so asking here first means nobody is left with step 1 done and
 * step 2 refused, and an unattended browser cannot erase an account.
 */
export async function eraseAccountAction(): Promise<EraseActionResult | ReverificationNeeded> {
  const { userId, has } = await auth();
  if (userId && !has({ reverification: "strict" })) return reverificationError("strict");
  try {
    await eraseAccount();
    return { ok: true };
  } catch (error) {
    // Only this problem type promises that nothing was deleted; another 503 promises nothing.
    if (error instanceof BackendError && error.problem?.type?.endsWith("/erasure-busy")) {
      return { ok: false, code: "busy" };
    }
    return toFailure(error);
  }
}
