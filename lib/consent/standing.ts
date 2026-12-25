import type { AccountInfo, ConsentState } from "@/lib/schemas/account";

/**
 * Where a consent stands against the text in force. The backend keeps `granted` true after the
 * text changes, so `granted` alone cannot say whether anything new may start:
 * - `none`: never agreed, or withdrawn.
 * - `outdated`: agreed to an earlier text. Existing results stay available; nothing new starts.
 * - `current`: agreed to the text in force.
 */
export type ConsentStanding = "none" | "outdated" | "current";

export function consentStanding(
  state: ConsentState,
  currentPolicyVersion: string,
): ConsentStanding {
  if (!state.granted) return "none";
  return state.policyVersion === currentPolicyVersion ? "current" : "outdated";
}

/** What a screen that starts audits or uploads needs to know. */
export interface ConsentCheck {
  selfAudit: ConsentStanding;
  art9: ConsentStanding;
  /** The text in force; a grant must name it. */
  policyVersion: string;
}

export function checkConsent(account: AccountInfo): ConsentCheck {
  const policyVersion = account.currentPolicyVersion;
  return {
    selfAudit: consentStanding(account.selfAudit, policyVersion),
    art9: consentStanding(account.art9, policyVersion),
    policyVersion,
  };
}
