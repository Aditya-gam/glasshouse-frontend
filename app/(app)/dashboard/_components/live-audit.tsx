"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { ErrorState } from "@/components/states/error-state";
import { RunProgress } from "@/components/states/run-progress";

import { auditStatusAction, startAuditAction } from "../actions";

const POLL_MS = 2500;
const MAX_POLLS = 240; // ~10 minutes; the run itself is not limited by this page

/**
 * Follows a real audit run until it ends, then shows the user's findings. The backend reports
 * only queued and running, so those are the only stages shown.
 */
export function LiveAudit({ runId, pollMs = POLL_MS }: { runId: string; pollMs?: number }) {
  const router = useRouter();
  const [status, setStatus] = useState("queued");
  const [polls, setPolls] = useState(0);
  const [retryKey] = useState(() => crypto.randomUUID());
  const [startFailed, setStartFailed] = useState(false);
  const [starting, startTransition] = useTransition();

  const ended = status === "failed" || status === "canceled";
  const waiting = !ended && status !== "succeeded" && polls <= MAX_POLLS;

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(async () => {
      const result = await auditStatusAction({ runId }).catch(() => null);
      if (result?.ok) setStatus(result.status);
      // A run that can no longer be read: show whatever findings there are.
      if (result?.ok ? result.status === "succeeded" : result?.terminal) {
        router.replace("/dashboard");
        router.refresh(); // the address may already be /dashboard
      }
      setPolls((count) => count + 1);
    }, pollMs);
    return () => clearTimeout(timer);
  }, [waiting, polls, runId, pollMs, router]);

  if (ended) {
    const retry = () =>
      startTransition(async () => {
        const result = await startAuditAction({ key: retryKey }).catch(() => null);
        if (result?.ok) router.replace(`/dashboard?run=${result.runId}`);
        else setStartFailed(true);
      });
    return (
      <ErrorState
        title={status === "canceled" ? "The audit was canceled" : "The audit did not finish"}
        message={
          startFailed
            ? "We could not start it again. Try again later."
            : "There are no new findings. Your imported data is unchanged."
        }
        onRetry={starting ? undefined : retry}
        retryLabel="Run the audit again"
      />
    );
  }
  if (!waiting && status !== "succeeded") {
    return (
      <ErrorState
        title="The audit is taking longer than expected"
        message="It is still running. Your findings appear on this page when it finishes."
        onRetry={() => setPolls(0)}
        retryLabel="Keep waiting"
      />
    );
  }
  return (
    <RunProgress
      title="Running your audit"
      stages={["Waiting to start", "Analyzing your data"]}
      current={status === "queued" ? 0 : 1}
      hint="You can leave this page. The audit keeps running, and your findings appear here when it finishes."
    />
  );
}
