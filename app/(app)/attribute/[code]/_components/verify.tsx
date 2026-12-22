"use client";

import { useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";

import { confirmInferenceAction } from "../actions";

interface VerifyProps {
  /** The guess being answered. Absent in the demo, where nothing is sent or stored. */
  target?: { inferenceId: string; candidateId: string };
  /** The answer on record when the page loaded; null when there is none. */
  recorded?: boolean | null;
}

/** The stored answer, or null when the save could not be confirmed. */
async function save(target: VerifyProps["target"], confirmed: boolean): Promise<boolean | null> {
  if (!target) return confirmed;
  try {
    const result = await confirmInferenceAction({ ...target, confirmed });
    return result.ok ? result.confirmed : null;
  } catch {
    return null; // The action itself was unreachable (offline, or a new deployment).
  }
}

/**
 * Confirm/deny the inference. The answer feeds calibration/drift only: it never changes what
 * others can infer (stated plainly). An answer reads as recorded only once it is; pressing
 * the other button changes it.
 */
export function Verify({ target, recorded = null }: VerifyProps) {
  /** The answer saved since the page loaded. */
  const [saved, setSaved] = useState<boolean | null>(null);
  /** The answer whose save could not be confirmed. A lost response may still have been stored,
   *  so the message claims neither. Kept while a retry runs, so the button keeps focus. */
  const [failed, setFailed] = useState<boolean | null>(null);
  const [pending, startTransition] = useTransition();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const denyRef = useRef<HTMLButtonElement>(null);

  const answer = saved ?? recorded;
  const demoNote = target ? "" : " (demo — nothing stored)";

  const submit = (confirmed: boolean, isRetry = false) => {
    if (pending || (failed === null && confirmed === answer)) return;
    startTransition(async () => {
      const result = await save(target, confirmed);
      if (result === null) {
        setFailed(confirmed);
        return;
      }
      setSaved(result);
      setFailed(null);
      // "Try again" is gone now; hand its focus to the answer it saved.
      if (isRetry) (confirmed ? confirmRef : denyRef).current?.focus();
    });
  };

  return (
    <div>
      <div className="verify-q" id="verify-q">
        Is this right?
      </div>
      <p className="verify-note">
        Verifying helps us calibrate and catch drift. It won&rsquo;t change what others can infer.
      </p>
      <div className="verify-actions" role="group" aria-labelledby="verify-q">
        <Button
          ref={confirmRef}
          variant="outline"
          aria-pressed={answer === true}
          disabled={pending}
          focusableWhenDisabled
          onClick={() => submit(true)}
        >
          <Icon name="check" size={15} /> Confirm
        </Button>
        <Button
          ref={denyRef}
          variant="outline"
          aria-pressed={answer === false}
          disabled={pending}
          focusableWhenDisabled
          onClick={() => submit(false)}
        >
          <Icon name="x" size={15} /> Not right
        </Button>
      </div>

      <div aria-live="polite">
        {pending ? (
          <p className="verify-result">Saving…</p>
        ) : failed !== null ? (
          <p className="verify-result verify-result--failed">
            <Icon name="circle-alert" size={16} />
            <span>
              {answer === null
                ? "We could not confirm that your answer was saved."
                : `We could not confirm that your change was saved. The last confirmed answer is: ${answer ? "right" : "not right"}.`}
            </span>
          </p>
        ) : (
          answer !== null && (
            <p className={`verify-result verify-result--${answer ? "ok" : "no"}`}>
              <Icon name={answer ? "check" : "circle-minus"} size={16} />
              <span>
                {answer
                  ? `Recorded as right${demoNote}.`
                  : `Recorded as not right${demoNote}. To reduce what others can infer, break this inference.`}
              </span>
            </p>
          )
        )}
      </div>
      {failed !== null && (
        <Button
          variant="secondary"
          className="verify-retry"
          disabled={pending}
          focusableWhenDisabled
          onClick={() => submit(failed, true)}
        >
          <Icon name="rotate-cw" size={15} /> Try again
        </Button>
      )}
    </div>
  );
}
