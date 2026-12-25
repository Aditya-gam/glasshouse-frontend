import "server-only";

import { redirect } from "next/navigation";

import { LATEST_POLICY_VERSION } from "@/lib/consent/policy";
import { getAccount } from "@/lib/dal/account";
import { isDemoMode, requireSignIn } from "@/lib/dal/backend";
import type { AccountInfo } from "@/lib/schemas/account";

export interface ConsentContext {
  account: AccountInfo;
  /** True when `account` came from the backend; false = demo mode. */
  live: boolean;
}

const UNGRANTED = { granted: false } as const;

/** The demo standing: nothing granted, this build's policy text. */
const DEMO_ACCOUNT: AccountInfo = {
  selfAudit: UNGRANTED,
  art9: UNGRANTED,
  decoy: UNGRANTED,
  retention: "retain",
  currentPolicyVersion: LATEST_POLICY_VERSION,
  connectedAccounts: [],
};

/**
 * The consent standing the onboarding flow renders from (`GET /v1/account`, W1). A backend
 * error throws: offering a consent form that cannot record consent would be misleading.
 */
export async function getConsentContext(): Promise<ConsentContext> {
  if (isDemoMode()) return { account: DEMO_ACCOUNT, live: false };
  await requireSignIn();
  return { account: await getAccount(), live: true };
}

/**
 * The F1 route gate: app screens refuse to load without `self_audit` consent, checked
 * server-side here in the data layer (never in middleware/proxy). FAIL CLOSED: only a valid
 * account with `self_audit` granted passes. A consent to an earlier text passes too: existing
 * results stay readable, and the screens that start something check the version
 * (`checkConsent`), as the backend does. No grant leads to the consent step; an account
 * that cannot be read (any error, or a body that fails the Zod boundary) throws, so the
 * screen does not load either. Demo mode has no account and no user data to protect.
 *
 * Returns the account it read (null in demo mode), for screens that depend on another consent.
 */
export async function requireSelfAuditConsent(): Promise<AccountInfo | null> {
  if (isDemoMode()) return null;
  await requireSignIn();
  const account = await getAccount();
  if (!account.selfAudit.granted) redirect("/onboarding");
  return account;
}
