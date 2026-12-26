"use client";

import { useState, useTransition } from "react";

import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";

import { useRemoveSignIn } from "./use-remove-sign-in";

/**
 * Signed in, but the backend has no such user: the data was erased and the sign-in was not, or a
 * new sign-up has not reached the backend yet. The two look the same from here, so say both.
 */
export function NoAccount() {
  const removeSignIn = useRemoveSignIn();
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <ErrorState
      icon="user"
      title="There is no account for this sign-in"
      description="If you deleted your account, your data is deleted and only the sign-in is left: remove it to finish. If you have just signed up, your account is still being set up: reload this page."
    >
      <Button
        disabled={pending}
        onClick={() => startTransition(async () => setFailed(!(await removeSignIn())))}
      >
        Remove the sign-in
      </Button>
      <Button variant="outline" disabled={pending} onClick={() => window.location.reload()}>
        Reload
      </Button>
      {failed && (
        <p role="alert" className="w-full text-sm">
          The sign-in was not removed. Try again.
        </p>
      )}
    </ErrorState>
  );
}
