import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import type { ConsentPolicy } from "@/lib/consent/policy";
import type { ConsentStanding } from "@/lib/consent/standing";

import "./consent.css";

export type ConsentKey = "purpose" | "art9" | "noFalse";

/** Every point starts unticked: an earlier agreement never ticks one. */
export const UNCHECKED: Record<ConsentKey, boolean> = {
  purpose: false,
  art9: false,
  noFalse: false,
};

interface ConsentPointsProps {
  policy: ConsentPolicy;
  consents: Record<ConsentKey, boolean>;
  toggle: (key: ConsentKey) => void;
  /** An earlier special-category consent, when there is one to explain. */
  art9Standing?: ConsentStanding;
}

function Kv({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="kv-row">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ConsentRow({
  id,
  checked,
  onToggle,
  title,
  optional = false,
  children,
}: {
  id: string;
  checked: boolean;
  onToggle: () => void;
  title: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="consent-row" data-checked={checked}>
      <Checkbox id={id} checked={checked} onCheckedChange={onToggle} />
      <label className="consent-text" htmlFor={id}>
        <span className="consent-t">
          {title}
          {optional && <span className="consent-opt"> (optional)</span>}
        </span>
        <span className="consent-d">{children}</span>
      </label>
    </div>
  );
}

/** One version of the consent text with its three points. The caller records what was ticked. */
export function ConsentPoints({
  policy,
  consents,
  toggle,
  art9Standing = "none",
}: ConsentPointsProps) {
  return (
    <>
      <dl className="kv">
        <Kv k="Purpose">{policy.kv.purpose}</Kv>
        <Kv k="Data">{policy.kv.data}</Kv>
        {policy.kv.recipients && <Kv k="Shared with">{policy.kv.recipients}</Kv>}
        {policy.kv.retention && <Kv k="Kept for">{policy.kv.retention}</Kv>}
        <Kv k="Withdraw">{policy.kv.withdraw}</Kv>
        {policy.kv.deletion && <Kv k="If you delete your account">{policy.kv.deletion}</Kv>}
      </dl>
      <fieldset className="consents">
        <legend className="sr-only">Consents — two required, one optional</legend>
        <ConsentRow
          id="c-purpose"
          checked={consents.purpose}
          onToggle={() => toggle("purpose")}
          title={policy.selfAudit.title}
        >
          {policy.selfAudit.body}
        </ConsentRow>
        {art9Standing === "current" ? (
          <p className="consent-note">
            You have already agreed to the current special-category consent.
          </p>
        ) : (
          <ConsentRow
            id="c-art9"
            checked={consents.art9}
            onToggle={() => toggle("art9")}
            title={policy.art9.title}
            optional
          >
            {art9Standing === "outdated" && (
              <b className="consent-renew">
                You agreed to this under an earlier text. That does not cover new audits.{" "}
              </b>
            )}
            {policy.art9.body} {policy.art9.declinedNote}
          </ConsentRow>
        )}
        <ConsentRow
          id="c-nofalse"
          checked={consents.noFalse}
          onToggle={() => toggle("noFalse")}
          title={policy.noFalseSafety.title}
        >
          {policy.noFalseSafety.body}
        </ConsentRow>
      </fieldset>
      <Alert className="mt-4">
        <Icon name="shield-check" size={16} />
        <AlertTitle>{policy.alert.title}</AlertTitle>
        <AlertDescription>{policy.alert.body}</AlertDescription>
      </Alert>
    </>
  );
}
