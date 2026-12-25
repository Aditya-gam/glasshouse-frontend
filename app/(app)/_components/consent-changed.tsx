"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { CONSENT_POLICIES } from "@/lib/consent/policy";
import type { ConsentCheck } from "@/lib/consent/standing";

import { grantConsents } from "../onboarding/actions";
import { ConsentPoints, UNCHECKED, type ConsentKey } from "./consent-points";

/**
 * Whether this screen may start anything new. `report` is for a refusal the page did not foresee
 * (the text changed while it was open); it re-reads the account, so the text shown is the new one.
 */
export function useOutdatedConsent(consent: ConsentCheck | undefined) {
  const router = useRouter();
  const [reported, setReported] = useState(false);
  const [agreedTo, setAgreedTo] = useState<string | null>(null);
  const outdated =
    consent !== undefined &&
    (reported || (consent.selfAudit === "outdated" && agreedTo !== consent.policyVersion));
  return {
    outdated,
    report: () => {
      setReported(true);
      router.refresh();
    },
    /** The grant is recorded; the refreshed account confirms it a moment later. */
    agreed: () => {
      setReported(false);
      setAgreedTo(consent?.policyVersion ?? null);
    },
  };
}

interface ConsentChangedProps {
  consent: ConsentCheck;
  /** What the refusal left undone, when something was refused: "Nothing was imported." */
  refused?: string;
  onAgreed: () => void;
  id?: string;
}

/**
 * Says that the consent text changed since the user agreed, and lets them read and agree to the
 * new one without leaving the screen. Never offers a text this build does not have (WC.1).
 */
export function ConsentChanged({ consent, refused, onAgreed, id }: ConsentChangedProps) {
  const router = useRouter();
  const { policyVersion, art9 } = consent;
  const policy = CONSENT_POLICIES[policyVersion] ?? null;
  const [open, setOpen] = useState(false);
  const [consents, setConsents] = useState(UNCHECKED);
  const [problem, setProblem] = useState<"stale_policy" | "error" | null>(null);
  const [pending, startTransition] = useTransition();
  const helpId = useId();

  // A tick belongs to the text it was made under: when the text changes, every tick goes.
  const [shownVersion, setShownVersion] = useState(policyVersion);
  if (shownVersion !== policyVersion) {
    setShownVersion(policyVersion);
    setConsents(UNCHECKED);
  }

  const show = () => {
    setConsents(UNCHECKED);
    setProblem(null);
    setOpen(true);
  };

  const agree = () => {
    setProblem(null);
    startTransition(async () => {
      const result = await grantConsents({ policyVersion, art9: consents.art9 }).catch(() => ({
        ok: false as const,
        code: "error" as const,
      }));
      if (!result.ok) {
        setProblem(result.code);
        if (result.code === "stale_policy") {
          setConsents(UNCHECKED);
          router.refresh();
        }
        return;
      }
      setOpen(false);
      if (result.art9Error) {
        toast.error(
          "Consent recorded, but not the special-category consent. You can grant it in Account.",
        );
      } else {
        toast("Consent recorded");
      }
      onAgreed();
      router.refresh();
    });
  };

  const ready = consents.purpose && consents.noFalse;
  let help = "Tick both required points at the end of the text to agree.";
  if (problem === "stale_policy") {
    help = "The consent text changed while you were reading. Read the updated text and tick again.";
  } else if (problem === "error") {
    help = "We could not record your consent. Try again.";
  } else if (ready) {
    help = "You can withdraw consent anytime in Account.";
  }

  return (
    <div className="consent-changed" id={id} role={refused ? "alert" : "status"}>
      <Icon name="file-text" size={18} />
      <div>
        <p>
          <b>The consent text has changed since you agreed.</b> {refused && `${refused} `}
          {policy
            ? "New audits and uploads need your agreement to the new text."
            : "This version of the app does not include the new text, so new audits and uploads are unavailable until the app is updated."}
        </p>
        {policy && (
          <Button size="sm" onClick={show}>
            Read the new text
          </Button>
        )}
      </div>

      {policy && (
        <Dialog
          open={open}
          onOpenChange={(next) => {
            if (!next && !pending) setOpen(false);
          }}
        >
          <DialogContent className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>The new consent text</DialogTitle>
              <DialogDescription>
                It replaces the text you agreed to. Results you already have stay available either
                way.
              </DialogDescription>
            </DialogHeader>
            {/* Scrolls, so it must be reachable from the keyboard. */}
            <div
              className="consent-scroll"
              tabIndex={0}
              role="region"
              aria-label="Consent text"
              key={policyVersion}
            >
              <ConsentPoints
                policy={policy}
                consents={consents}
                toggle={(key: ConsentKey) => setConsents((c) => ({ ...c, [key]: !c[key] }))}
                art9Standing={art9}
              />
            </div>
            <p className="consent-help" id={helpId} aria-live="polite">
              {help}
            </p>
            <DialogFooter>
              <Button variant="secondary" disabled={pending} onClick={() => setOpen(false)}>
                Not now
              </Button>
              <Button disabled={!ready || pending} onClick={agree} aria-describedby={helpId}>
                {pending ? "Recording…" : "I consent"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
