import "server-only";

import { randomUUID } from "node:crypto";

import { createRunV1RunsPost, listRunsV1RunsGet, readRunV1RunsRunIdGet } from "@/lib/api";
import { zRunAccepted, zRunPage, zRunStatus } from "@/lib/api/zod.gen";

import { backendAuth, toBackendError } from "./backend";

/**
 * Runs DAL — start an attack run, and read any run's status. Uploads and exports are runs too,
 * created by their own endpoints.
 */

export interface AttackRunHandle {
  runId: string;
  status: string;
}

/**
 * Start an audit: one attack run over all eight attributes (`POST /v1/runs {type:"attack"}` →
 * 202). The Idempotency-Key dedupes client retries (a double-submit yields one run).
 */
export async function createAttackRun(
  idempotencyKey: string = randomUUID(),
): Promise<AttackRunHandle> {
  const { token, devUserId } = await backendAuth();
  const { data, error, response } = await createRunV1RunsPost({
    body: { type: "attack" },
    auth: token,
    headers: {
      "idempotency-key": idempotencyKey,
      ...(devUserId ? { "x-dev-user-id": devUserId } : {}),
    },
  });
  if (error || !data) throw toBackendError(error, response);
  const run = zRunAccepted.parse(data); // Zod boundary validation
  return { runId: run.run_id, status: run.status };
}

/** Poll a run's status — the resilient fallback when the SSE stream drops. */
export async function readRun(runId: string): Promise<ReturnType<typeof zRunStatus.parse>> {
  const { token, devUserId } = await backendAuth();
  const { data, error, response } = await readRunV1RunsRunIdGet({
    path: { run_id: runId },
    auth: token,
    headers: devUserId ? { "x-dev-user-id": devUserId } : undefined,
  });
  if (error || !data) throw toBackendError(error, response);
  return zRunStatus.parse(data);
}

/** The caller's audit that is still waiting or running, if one is among their newest runs. */
export async function findActiveAudit(): Promise<string | undefined> {
  const { token, devUserId } = await backendAuth();
  const { data, error, response } = await listRunsV1RunsGet({
    auth: token,
    headers: devUserId ? { "x-dev-user-id": devUserId } : undefined,
  });
  if (error || !data) throw toBackendError(error, response);
  return zRunPage
    .parse(data)
    .items.find(({ type, status }) => type === "attack" && ["queued", "running"].includes(status))
    ?.id;
}
