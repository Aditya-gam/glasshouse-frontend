import "server-only";

import { LATEST_POLICY_VERSION } from "@/lib/consent/policy";
import { getAccount } from "@/lib/dal/account";
import { BackendError, isDemoMode, requireSignIn } from "@/lib/dal/backend";
import { CONNECTED_ACCOUNTS, type ConnectedAccount } from "@/lib/fixtures/account";
import type { IconName } from "@/lib/icons";
import type { AccountInfo } from "@/lib/schemas/account";

export interface AccountOverview {
  account: AccountInfo;
  /** The connections in the shape the screen renders (icon + display name). */
  connections: ConnectedAccount[];
  /** True when `account` came from the backend; false = demo mode. */
  live: boolean;
}

const PLATFORM_ICONS: Record<string, IconName> = {
  reddit: "message-square",
  mastodon: "at-sign",
  x: "upload",
};

function toConnection(info: AccountInfo["connectedAccounts"][number]): ConnectedAccount {
  const platform = info.platform.toLowerCase();
  return {
    id: info.id,
    icon: PLATFORM_ICONS[platform] ?? "link",
    name: platform.charAt(0).toUpperCase() + platform.slice(1),
    handle: info.handle ?? "",
    status: info.status,
  };
}

/** The standing the demo shows: a user mid-journey. */
const DEMO_ACCOUNT: AccountInfo = {
  selfAudit: {
    granted: true,
    grantedAt: "2026-06-25T09:00:00Z",
    policyVersion: LATEST_POLICY_VERSION,
  },
  art9: { granted: true, grantedAt: "2026-06-25T09:00:00Z", policyVersion: LATEST_POLICY_VERSION },
  decoy: { granted: false },
  retention: "retain",
  currentPolicyVersion: LATEST_POLICY_VERSION,
  connectedAccounts: [],
};

/**
 * The Account screen's data (`GET /v1/account`, W1), or the demo standing in demo mode. Needs a
 * signed-in user but no `self_audit` consent: data rights do not depend on consent.
 *
 * Null when the backend accepts the sign-in but has no such user (erased, or not created yet).
 */
export async function getAccountOverview(): Promise<AccountOverview | null> {
  if (isDemoMode()) {
    return { account: DEMO_ACCOUNT, connections: CONNECTED_ACCOUNTS, live: false };
  }
  await requireSignIn();
  const account = await getAccount().catch((error: unknown) => {
    // The other 401s mean a bad token, which says nothing about whether we hold data.
    if (error instanceof BackendError && error.status === 401 && error.message === "unknown user") {
      return null;
    }
    throw error;
  });
  if (!account) return null;
  return { account, connections: account.connectedAccounts.map(toConnection), live: true };
}
