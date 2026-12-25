import type { RefObject } from "react";

import { EmptyState } from "@/components/states/empty-state";
import type { ConsentPolicy } from "@/lib/consent/policy";

import { ConsentPoints, type ConsentKey } from "../../_components/consent-points";

interface ConsentProps {
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Null ⇒ this build has no text for the backend's current policy version. */
  policy: ConsentPolicy | null;
  consents: Record<ConsentKey, boolean>;
  toggle: (key: ConsentKey) => void;
}

export function Consent({ headingRef, policy, consents, toggle }: ConsentProps) {
  if (policy === null) {
    // WC.1: never offer a grant against text the user can't read.
    return (
      <div className="step-anim">
        <p className="eyebrow">Your consent</p>
        <h1 className="step-title" ref={headingRef} tabIndex={-1}>
          Nothing runs until you agree
        </h1>
        <EmptyState
          icon="circle-minus"
          title="This app needs updating"
          message="The consent terms were updated on the server, and this version of the app doesn't include their text yet. We won't ask you to agree to terms you can't read."
          message2="Update or reload the app, then come back to this step."
        />
      </div>
    );
  }

  return (
    <div className="step-anim">
      <p className="eyebrow">Your consent</p>
      <h1 className="step-title" ref={headingRef} tabIndex={-1}>
        Nothing runs until you agree
      </h1>
      <p className="lede">
        We process your footprint only for this self-audit. Please confirm the two required points
        below — the special-category consent is optional.
      </p>
      <ConsentPoints policy={policy} consents={consents} toggle={toggle} />
    </div>
  );
}
