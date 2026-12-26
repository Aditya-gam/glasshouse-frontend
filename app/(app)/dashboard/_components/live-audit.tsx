"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { ErrorState } from "@/components/states/error-state";
import { RunProgress } from "@/components/states/run-progress";
import { buttonVariants } from "@/components/ui/button";
import type { ConsentCheck } from "@/lib/consent/standing";

import { ConsentChanged, useOutdatedConsent } from "../../_components/consent-changed";
import { auditStatusAction, startAuditAction } from "../actions";

const POLL_MS = 2500;
const MAX_POLLS = 240; // ~10 minutes; the run itself is not limited by this page

/** Why a run failed, by the backend's code. Any other code gives no reason. */
const FAILURE_REASONS = new Map([
  [
    "consent_missing",
    "It stopped because you withdrew a consent it used. There are no new findings.",
  ],
  ["consent_outdated", "It stopped because the consent text changed. There are no new findings."],
  ["interrupted", "It was interrupted on our side. There are no new findings."],
]);

/**
 * Follows a real audit run until it ends, then shows the user's findings. The backend reports
 * only queued and running, so those are the only stages shown.
 */
export function LiveAudit({
  runId,
  consent,
  pollMs = POLL_MS,
}: {
  runId: string;
  /** Running the audit again is new processing, so it needs a current consent. */
  consent?: ConsentCheck;
  pollMs?: number;
}) {
  const router = useRouter();
  const [status, setStatus] = useState("queued");
  const [failure, setFailure] = useState<string | null>(null);
  const [polls, setPolls] = useState(0);
  const [retryKey] = useState(() => crypto.randomUUID());
  const [startFailed, setStartFailed] = useState<"consent" | "consent-outdated" | "error" | null>(
    null,
  );
  const renewal = useOutdatedConsent(consent);
  const [starting, startTransition] = useTransition();

  const ended = status === "failed" || status === "canceled";
  const waiting = !ended && status !== "succeeded" && polls <= MAX_POLLS;

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(async () => {
      const result = await auditStatusAction({ runId }).catch(() => null);
      if (result?.ok) {
        setStatus(result.status);
        setFailure(result.error ?? null);
        // Re-read the account, which decides whether to ask for consent again: the user may have
        // agreed to the new text since the run stopped.
        if (result.error === "consent_outdated") router.refresh();
      }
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
        if (result?.ok) {
          router.replace(`/dashboard?run=${result.runId}`);
          return;
        }
        if (result?.code === "consent-outdated") renewal.report();
        setStartFailed(result?.code ?? "error");
      });
    let message =
      FAILURE_REASONS.get(failure ?? "") ??
      "There are no new findings. Your imported data is unchanged.";
    if (startFailed === "error") message = "We could not start it again. Try again later.";
    if (startFailed === "consent") {
      message = "The audit needs the self-audit consent. Nothing was started.";
    }
    const canRetry = !starting && !renewal.outdated && startFailed !== "consent";
    return (
      <>
        <ErrorState
          title={status === "canceled" ? "The audit was canceled" : "The audit did not finish"}
          message={message}
          onRetry={canRetry ? retry : undefined}
          retryLabel="Run the audit again"
        />
        {startFailed === "consent" && (
          <div className="state-actions">
            <Link href="/onboarding" className={buttonVariants()}>
              Review consent
            </Link>
          </div>
        )}
        {renewal.outdated && consent && (
          <ConsentChanged
            consent={consent}
            refused={startFailed === "consent-outdated" ? "Nothing was started." : undefined}
            onAgreed={() => {
              renewal.agreed();
              setStartFailed(null);
            }}
          />
        )}
      </>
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
