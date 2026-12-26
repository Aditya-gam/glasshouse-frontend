"use client";

import { useReverification, useUser } from "@clerk/nextjs";
import { isReverificationCancelledError } from "@clerk/nextjs/errors";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Breadcrumb } from "@/components/app-shell/breadcrumb";
import { Topbar } from "@/components/app-shell/topbar";
import { useLens } from "@/components/app-shell/use-lens";
import { DemoBanner } from "@/components/states/demo-banner";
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
import { Switch } from "@/components/ui/switch";
import type { Capabilities } from "@/lib/capabilities";
import { CONSENT_POLICIES } from "@/lib/consent/policy";
import { consentStanding } from "@/lib/consent/standing";
import type { ConnectedAccount } from "@/lib/fixtures/account";
import type { AccountInfo, ConsentPurpose, Retention } from "@/lib/schemas/account";

import {
  eraseAccountAction,
  exportRunStatusAction,
  requestExportAction,
  updateConsentAction,
  updateRetentionAction,
} from "../actions";
import { downloadExport } from "./download-export";
import { SafetySection } from "./safety-section";
import { useRemoveSignIn } from "./use-remove-sign-in";

import "../account.css";

type AccountDialog =
  | "grant-self_audit"
  | "grant-art9_inference"
  | "revoke-self_audit"
  | "revoke-art9_inference"
  | "decoy"
  | "delete"
  | null;

/** The exact phrase the delete confirmation requires (D5: a TYPED confirmation). */
export const DELETE_PHRASE = "delete my account";

const EXPORT_POLL_MS = 3000;
const EXPORT_POLL_MAX = 60; // ~3 minutes at the default interval, then re-request

/** Each deletion that did not go through says what is true of the data and the sign-in. */
const ERASE_PROBLEMS: Record<"busy" | "unavailable" | "cancelled" | "error", string> = {
  busy: "A job is still using your data, so nothing was deleted. Try again when it has finished.",
  unavailable: "Deleting your account is not available yet. Nothing was deleted.",
  cancelled: "You did not confirm that it is you, so nothing was deleted.",
  error:
    "We could not confirm that your data was deleted. Your sign-in was not removed. Try again.",
};

const RETENTION: { key: Retention; label: string }[] = [
  { key: "retain", label: "Retain, encrypted" },
  { key: "discard", label: "Process, then discard" },
];

type ConsentStateKey = "selfAudit" | "art9" | "decoy";
const PURPOSE_KEYS: Record<ConsentPurpose, ConsentStateKey> = {
  self_audit: "selfAudit",
  art9_inference: "art9",
  decoy: "decoy",
};

interface AccountScreenProps {
  account: AccountInfo;
  connections: ConnectedAccount[];
  /** False = demo mode: mutations stay local and say so. */
  live: boolean;
  /** Which backend routes work. Not consulted in the demo, which calls none of them. */
  capabilities: Capabilities;
  /** Export-run poll interval; overridden only by tests. */
  exportPollMs?: number;
}

function RetentionDesc({ retention }: { retention: Retention }) {
  if (retention === "retain") {
    return (
      <p className="ret-current">
        Your imported data is kept <b>encrypted</b> so you can re-run the audit and prove your
        before → after over time. Crypto-shred it anytime.
      </p>
    );
  }
  return (
    <p className="ret-current">
      We analyze, then <b>delete the raw data immediately</b> — keeping only the findings, not your
      content. Re-running later means importing again.
    </p>
  );
}

function grantedMeta(state: AccountInfo["selfAudit"]): string | null {
  if (!state.granted) return null;
  if (!state.grantedAt) return "Granted";
  try {
    const date = new Intl.DateTimeFormat("en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(state.grantedAt));
    return `Granted ${date}`;
  } catch {
    return "Granted";
  }
}

/** The text changed since this was agreed to: what that stops, and the way to agree again. */
function OutdatedConsent({
  children,
  action,
  onRenew,
}: {
  children: string;
  action: string;
  /** Absent when this build does not have the new text: then nothing is offered (WC.1). */
  onRenew?: () => void;
}) {
  return (
    <div className="row-outdated">
      <p>
        {children}
        {!onRenew &&
          " The new text is not in this version of the app. Reload the page to check for it."}
      </p>
      {onRenew && (
        <Button size="sm" variant="secondary" onClick={onRenew}>
          {action}
        </Button>
      )}
    </div>
  );
}

type ExportState =
  | { phase: "idle" }
  | { phase: "preparing"; runId: string }
  | { phase: "ready"; runId: string }
  | { phase: "failed" };

export function AccountScreen({
  account: initial,
  connections,
  live,
  capabilities,
  exportPollMs = EXPORT_POLL_MS,
}: AccountScreenProps) {
  const canSetRetention = !live || capabilities.retention;
  const canExport = !live || capabilities.export;
  const canErase = !live || capabilities.erasure;
  const { lens } = useLens();
  const { user } = useUser();
  const router = useRouter();
  const [account, setAccount] = useState(initial);
  // The text the user must see before a grant is recorded against this same version.
  const policy = CONSENT_POLICIES[account.currentPolicyVersion] ?? null;
  const [accounts, setAccounts] = useState<ConnectedAccount[]>(connections);
  const [dialog, setDialog] = useState<AccountDialog>(null);
  const [deleteTyped, setDeleteTyped] = useState("");
  const [exportState, setExportState] = useState<ExportState>({ phase: "idle" });
  /** Why the last deletion attempt did not go through; shown in its dialog. */
  const [eraseProblem, setEraseProblem] = useState<string | null>(null);
  /** The data is erased, but the sign-in could not be removed. */
  const [identityError, setIdentityError] = useState(false);
  const [exportProblem, setExportProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const pollCount = useRef(0);

  // A router.refresh() (e.g. after a stale policy version) re-renders the server page
  // with fresh data — adopt it instead of keeping pre-refresh client state. (The
  // render-phase "adjust state when a prop changes" pattern, not an effect.)
  const [adoptedInitial, setAdoptedInitial] = useState(initial);
  if (adoptedInitial !== initial) {
    setAdoptedInitial(initial);
    setAccount(initial);
  }

  // Poll the export run (D2: exports are runs) until the bundle is downloadable.
  useEffect(() => {
    if (exportState.phase !== "preparing") return;
    const { runId } = exportState;
    const timer = setInterval(async () => {
      pollCount.current += 1;
      if (pollCount.current > EXPORT_POLL_MAX) {
        setExportState({ phase: "failed" });
        return;
      }
      const result = await exportRunStatusAction({ runId });
      if (!result.ok) return; // transient — keep polling until the cap
      if (result.status === "succeeded") setExportState({ phase: "ready", runId });
      else if (result.status === "failed") setExportState({ phase: "failed" });
    }, exportPollMs);
    return () => clearInterval(timer);
  }, [exportState, exportPollMs]);

  const localConsentMerge = (purpose: ConsentPurpose, grant: boolean) =>
    setAccount((a) => ({
      ...a,
      [PURPOSE_KEYS[purpose]]: grant
        ? { granted: true, policyVersion: a.currentPolicyVersion }
        : { granted: false },
    }));

  const applyConsent = (purpose: ConsentPurpose, grant: boolean, label: string) => {
    // Demo mode never touches the network: acknowledge locally and say so.
    if (!live) {
      localConsentMerge(purpose, grant);
      setDialog(null);
      toast(
        grant
          ? `${label} consent granted (demo — nothing stored)`
          : `${label} consent revoked (demo — nothing stored)`,
      );
      return;
    }
    startTransition(async () => {
      const result = await updateConsentAction({
        purpose,
        grant,
        ...(grant ? { policyVersion: account.currentPolicyVersion } : {}),
      });
      if (!result.ok) {
        if (result.code === "stale_policy") {
          toast.error("The consent terms changed — the page has refreshed; please try again.");
          setDialog(null);
          router.refresh(); // re-reads the account; the effect above adopts the new version
        } else {
          toast.error(`We couldn't update the ${label} consent — nothing changed. Try again.`);
        }
        return;
      }
      if (result.account) setAccount(result.account);
      else localConsentMerge(purpose, grant); // committed; the re-read failed (rare)
      toast(
        grant
          ? `${label} consent granted`
          : `${label} consent revoked — processing stops; your data stays until you delete it`,
      );
      setDialog(null);
    });
  };

  const setRet = (key: Retention) => {
    if (key === account.retention) return;
    const label =
      key === "retain" ? "Retention: keep encrypted" : "Retention: process, then discard";
    if (!live) {
      setAccount((a) => ({ ...a, retention: key }));
      toast(`${label} (demo — nothing stored)`);
      return;
    }
    startTransition(async () => {
      const result = await updateRetentionAction({ retention: key });
      if (!result.ok || !result.account) {
        toast.error(
          !result.ok && result.code === "unavailable"
            ? "Changing retention is not available yet. Nothing changed."
            : "We couldn't change retention — nothing changed. Try again.",
        );
        return;
      }
      setAccount(result.account); // what the backend stored, not what was clicked
      toast(label);
    });
  };

  const requestBundle = () => {
    setExportProblem(null);
    if (!live) {
      toast("Export requested (demo — nothing stored, no bundle is prepared)");
      return;
    }
    startTransition(async () => {
      const result = await requestExportAction().catch(() => ({ ok: false as const }));
      if (!result.ok) {
        setExportProblem("We could not start the export. Try again.");
        return;
      }
      pollCount.current = 0;
      setExportState({ phase: "preparing", runId: result.runId });
      toast("Preparing your bundle — the download appears here when it's ready");
    });
  };

  const download = (runId: string) =>
    startTransition(async () => {
      const result = await downloadExport(runId);
      if (result === "ok") {
        setExportProblem(null);
        return;
      }
      if (result === "gone") {
        // Expired, or it holds special-category findings whose consent was withdrawn since.
        setExportState({ phase: "idle" });
        setExportProblem("That download is no longer available. Request a new bundle.");
      } else {
        setExportProblem("We could not download your bundle. Try again.");
      }
    });

  // Asks the user to confirm it is them before anything is erased.
  const eraseAccount = useReverification(eraseAccountAction);
  const removeSignIn = useRemoveSignIn();

  /** D5 step 2. No false success: if this fails, the data is gone and the sign-in is not. */
  const finishDeletion = async () => setIdentityError(!(await removeSignIn()));

  const confirmDelete = () => {
    setEraseProblem(null);
    if (!live) {
      setDialog(null);
      toast("Account deletion acknowledged (demo — nothing stored, nothing deleted)");
      return;
    }
    // D5 needs BOTH steps; refuse to start an erasure we can't finish.
    if (!user) {
      setEraseProblem("Your sign-in session is not ready. Reload the page and try again.");
      return;
    }
    setDialog(null); // Clerk's prompt must not open underneath our dialog
    startTransition(async () => {
      const result = await eraseAccount().catch((error: unknown) => ({
        ok: false as const,
        code: isReverificationCancelledError(error) ? ("cancelled" as const) : ("error" as const),
      }));
      // Anything but a confirmed erasure stops here: the sign-in stays, so the user can still
      // reach their data and try again.
      if (!result.ok) {
        setEraseProblem(ERASE_PROBLEMS[result.code]);
        setDialog("delete");
        return;
      }
      await finishDeletion();
    });
  };

  const revokeConnection = (id: string) => {
    // Demo-only affordance: connector revocation ships with M6.
    setAccounts((a) => a.filter((x) => x.id !== id));
    toast("Disconnected (demo — nothing stored)");
  };

  const toggleConsent = (purpose: Exclude<ConsentPurpose, "decoy">) => {
    const state = purpose === "self_audit" ? account.selfAudit : account.art9;
    setDialog(state.granted ? `revoke-${purpose}` : `grant-${purpose}`);
  };

  const outdated = (purpose: ConsentPurpose) =>
    consentStanding(account[PURPOSE_KEYS[purpose]], account.currentPolicyVersion) === "outdated";
  const renew = (next: AccountDialog) => (policy ? () => setDialog(next) : undefined);

  const toggleDecoy = () => {
    if (!account.decoy.granted) setDialog("decoy");
    else applyConsent("decoy", false, "Decoy-mode");
  };

  return (
    <div>
      <Topbar
        center={
          <Breadcrumb items={[{ label: "Dashboard", href: "/dashboard" }, { label: "Account" }]} />
        }
      />

      <main id="main-content" tabIndex={-1} className="account-wrap">
        <Link className="acct-back" href="/dashboard">
          <Icon name="arrow-left" size={15} /> Back to dashboard
        </Link>
        <h1 className="account-title">Account &amp; data rights</h1>
        <p className="account-sub">
          Everything we hold is yours to see, change, export, or erase. Nothing here is hidden.
        </p>
        {!live && <DemoBanner />}

        {lens === "atrisk" && (
          <div className="sec safety-sec" id="safety" style={{ marginTop: "var(--space-6)" }}>
            <SafetySection emphasized />
          </div>
        )}

        <section className="sec" id="consents">
          <div className="sec-head">
            <span className="sec-head-ic">
              <Icon name="check" size={17} />
            </span>
            <h2>Consents</h2>
          </div>
          <p className="sec-desc">
            What you&rsquo;ve agreed to. Revoke anytime — revoking stops processing; it does not
            delete data (deletion is below).
          </p>
          {!account.selfAudit.granted && (
            <p className="processing-stopped" role="status">
              <Icon name="circle-minus" size={16} />
              <span>
                <b>Processing is stopped.</b> No analysis runs without the self-audit consent. Your
                data has not been deleted.
              </span>
            </p>
          )}
          <div className="sec-card">
            <div className="row">
              <span className="row-ic">
                <Icon name="scan" size={18} />
              </span>
              <div className="row-body">
                <div className="row-name">
                  Self-audit purpose{" "}
                  {account.selfAudit.granted ? (
                    <span className="status-pill status-on">Granted</span>
                  ) : (
                    <span className="status-pill status-off">Not granted</span>
                  )}
                </div>
                <div className="row-desc">
                  Process your footprint to reveal what others can infer about you.
                </div>
                {grantedMeta(account.selfAudit) && (
                  <div className="row-meta">{grantedMeta(account.selfAudit)}</div>
                )}
                {outdated("self_audit") && (
                  <OutdatedConsent action="Read the new text" onRenew={renew("grant-self_audit")}>
                    The consent text has changed since you agreed. New audits and uploads need your
                    agreement to the new text.
                  </OutdatedConsent>
                )}
              </div>
              <div className="row-action">
                <Switch
                  checked={account.selfAudit.granted}
                  disabled={pending}
                  onCheckedChange={() => toggleConsent("self_audit")}
                  aria-label="Self-audit purpose consent"
                />
              </div>
            </div>
            <div className="row">
              <span className="row-ic">
                <Icon name="lock" size={18} />
              </span>
              <div className="row-body">
                <div className="row-name">
                  Special-category data <span className="status-pill status-art9">Art. 9</span>
                </div>
                <div className="row-desc">
                  Explicit consent to process data that may reveal special categories — e.g.
                  birthplace.
                </div>
                {grantedMeta(account.art9) && (
                  <div className="row-meta">{grantedMeta(account.art9)}</div>
                )}
                {outdated("art9_inference") && (
                  <OutdatedConsent
                    action="Read the new text"
                    onRenew={renew("grant-art9_inference")}
                  >
                    The consent text has changed since you agreed. Until you agree to the new text,
                    new audits do not save your birthplace or any written explanation.
                  </OutdatedConsent>
                )}
              </div>
              <div className="row-action">
                <Switch
                  checked={account.art9.granted}
                  disabled={pending}
                  onCheckedChange={() => toggleConsent("art9_inference")}
                  aria-label="Special-category data consent"
                />
              </div>
            </div>
            <div className="row">
              <span className="row-ic">
                <Icon name="triangle-alert" size={18} />
              </span>
              <div className="row-body">
                <div className="row-name">
                  Decoy mode{" "}
                  {account.decoy.granted ? (
                    <span className="status-pill status-on">On</span>
                  ) : (
                    <span className="status-pill status-off">Off</span>
                  )}
                </div>
                <div className="row-desc">
                  Allow suggestions that publish a falsehood to mislead an adversary. Off by
                  default; you confirm again each use.
                </div>
                {outdated("decoy") && (
                  <OutdatedConsent action="Turn it on again" onRenew={renew("decoy")}>
                    The consent text has changed since you turned this on. New decoy suggestions
                    need you to turn it on again.
                  </OutdatedConsent>
                )}
              </div>
              <div className="row-action">
                <Switch
                  checked={account.decoy.granted}
                  disabled={pending}
                  onCheckedChange={toggleDecoy}
                  aria-label="Decoy mode"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="sec" id="retention">
          <div className="sec-head">
            <span className="sec-head-ic">
              <Icon name="archive" size={17} />
            </span>
            <h2>Data retention</h2>
          </div>
          <p className="sec-desc">How long we hold your imported content.</p>
          <div className="sec-card">
            <div className="ret-seg-wrap">
              <div className="seg" role="radiogroup" aria-label="Data retention">
                {RETENTION.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    className={"seg-btn" + (account.retention === r.key ? " seg-btn--active" : "")}
                    role="radio"
                    aria-checked={account.retention === r.key}
                    disabled={pending || !canSetRetention}
                    onClick={() => setRet(r.key)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <RetentionDesc retention={account.retention} />
              {!canSetRetention && (
                <p className="unavailable">Changing retention is not available yet.</p>
              )}
            </div>
          </div>
        </section>

        <section className="sec" id="connected">
          <div className="sec-head">
            <span className="sec-head-ic">
              <Icon name="link" size={17} />
            </span>
            <h2>Connected accounts</h2>
          </div>
          <p className="sec-desc">
            Read-only connections.{" "}
            {live
              ? "Managing connections arrives with the connector update."
              : "Revoking clears the encrypted token immediately."}
          </p>
          <div className="sec-card">
            {accounts.length === 0 && (
              <div
                className="sec-card-pad"
                style={{ color: "var(--muted-foreground)", fontSize: "13.5px" }}
              >
                No connected accounts.{" "}
                <Link className="link-btn" href="/connect">
                  Connect one →
                </Link>
              </div>
            )}
            {accounts.map((a) => (
              <div className="row" key={a.id}>
                <span className="row-ic">
                  <Icon name={a.icon} size={18} />
                </span>
                <div className="row-body">
                  <div className="row-name">
                    {a.name}{" "}
                    <span className="status-pill status-on">{a.status ?? "Read-only"}</span>
                  </div>
                  <div className="row-desc">{a.handle}</div>
                  {a.date && <div className="row-meta">{a.date}</div>}
                </div>
                <div className="row-action">
                  {live ? (
                    <span className="row-meta">Managed in Connect</span>
                  ) : (
                    <button
                      type="button"
                      className="link-btn link-btn--danger"
                      onClick={() => revokeConnection(a.id)}
                    >
                      Revoke access
                    </button>
                  )}
                </div>
              </div>
            ))}
            {accounts.length > 0 && (
              <div className="sec-card-pad" style={{ borderTop: "1px solid var(--border)" }}>
                <Link className="link-btn" href="/connect">
                  + Connect another source
                </Link>
              </div>
            )}
          </div>
        </section>

        <section className="sec" id="export">
          <div className="sec-head">
            <span className="sec-head-ic">
              <Icon name="download" size={17} />
            </span>
            <h2>Export your data</h2>
          </div>
          <p className="sec-desc">A copy of the data we hold about you (DSAR).</p>
          <div className="sec-card">
            <div className="export-row">
              <div className="row-body">
                <div className="row-name">Download my data bundle</div>
                <ul className="export-list">
                  <li>Your imported posts and comments</li>
                  <li>Every inference, with evidence and calibrated reliability</li>
                  <li>Suggested edits, your consents, and each audit, import and export</li>
                </ul>
                {exportState.phase === "preparing" && (
                  <p className="row-meta" role="status">
                    Preparing your bundle… the download link appears here when it&rsquo;s ready.
                  </p>
                )}
                {exportState.phase === "ready" && (
                  <p className="row-meta" role="status">
                    Your bundle is ready. It can be downloaded for 24 hours.{" "}
                    <button
                      type="button"
                      className="link-btn"
                      disabled={pending}
                      onClick={() => download(exportState.runId)}
                    >
                      Download it
                    </button>
                  </p>
                )}
                {exportState.phase === "failed" && (
                  <p className="row-meta" role="status">
                    The export didn&rsquo;t finish — request it again.
                  </p>
                )}
                {exportProblem && (
                  <p className="unavailable" role="alert">
                    {exportProblem}
                  </p>
                )}
                {!canExport && <p className="unavailable">Exporting is not available yet.</p>}
                {canExport && !account.art9.granted && (
                  <p className="unavailable">
                    You have not granted the special-category consent, so the file leaves out
                    special-category findings and all written explanations. To include them, grant
                    it before you request the bundle. Any that were not saved need a new audit
                    first.
                  </p>
                )}
              </div>
              <Button variant="secondary" disabled={pending || !canExport} onClick={requestBundle}>
                <Icon name="download" size={15} /> Request bundle
              </Button>
            </div>
          </div>
        </section>

        {lens !== "atrisk" && (
          <section className="sec safety-sec" id="safety">
            <SafetySection />
          </section>
        )}

        <section className="sec danger-sec" id="delete">
          <div className="sec-head">
            <span className="sec-head-ic">
              <Icon name="trash-2" size={17} />
            </span>
            <h2>Delete account</h2>
          </div>
          <p className="sec-desc">Remove your account and everything tied to it.</p>
          <div className="sec-card">
            <div className="danger-pad">
              <ul className="danger-list">
                <li>
                  <Icon name="key" size={16} />
                  <span>
                    <b>Crypto-shred.</b> We destroy your encryption key. Database backups can hold
                    the key and your encrypted posts for up to 7 more days. After that, your posts
                    can no longer be read.
                  </span>
                </li>
                <li>
                  <Icon name="trash-2" size={16} />
                  <span>
                    <b>Cascade delete.</b> Your imported items, inferences, consents, and
                    connected-account tokens are all removed.
                  </span>
                </li>
                <li>
                  <Icon name="shield-alert" size={16} />
                  <span>
                    <b>Irreversible.</b> This can&rsquo;t be undone, and there&rsquo;s no recovery.
                  </span>
                </li>
              </ul>
              <div className="danger-caveat">
                <Icon name="shield-alert" size={16} />
                <span>
                  <b>Honest caveat:</b> deleting your account here can&rsquo;t recall copies others
                  already made — screenshots, archives, or reposts. It removes what <i>we</i> hold,
                  not what&rsquo;s already out in the world.
                </span>
              </div>
              {identityError && (
                <div className="danger-caveat" role="alert">
                  <Icon name="shield-alert" size={16} />
                  <span>
                    <b>Your data is deleted, but your sign-in is not.</b> Removing the sign-in did
                    not go through.{" "}
                    <button
                      type="button"
                      className="link-btn"
                      disabled={pending}
                      onClick={() => startTransition(finishDeletion)}
                    >
                      Remove the sign-in
                    </button>
                  </span>
                </div>
              )}
              {!canErase && (
                <p className="unavailable">Deleting your account is not available yet.</p>
              )}
              {!identityError && (
                <Button
                  className="btn-danger"
                  disabled={!canErase || pending}
                  onClick={() => {
                    setDeleteTyped("");
                    setEraseProblem(null);
                    setDialog("delete");
                  }}
                >
                  <Icon name="trash-2" size={15} /> {pending ? "Working…" : "Delete account"}
                </Button>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Grant self_audit / art9: the grant records a policy version, so its text comes first */}
      <Dialog
        open={dialog === "grant-self_audit" || dialog === "grant-art9_inference"}
        onOpenChange={(open) => {
          if (!open && !pending) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "grant-art9_inference"
                ? "Grant special-category consent?"
                : "Grant the self-audit consent?"}
            </DialogTitle>
            <DialogDescription>You can revoke it anytime.</DialogDescription>
          </DialogHeader>
          {policy ? (
            // Scrolls on small screens, so it must be reachable from the keyboard.
            <div className="grant-text" tabIndex={0} role="region" aria-label="Consent text">
              {dialog === "grant-art9_inference" ? (
                <>
                  <p>{policy.art9.body}</p>
                  <p>{policy.art9.declinedNote}</p>
                </>
              ) : (
                <>
                  <p>{policy.selfAudit.body}</p>
                  {[
                    ["Data", policy.kv.data],
                    ["Shared with", policy.kv.recipients],
                    ["Kept for", policy.kv.retention],
                    ["Withdraw", policy.kv.withdraw],
                    ["If you delete your account", policy.kv.deletion],
                  ].map(
                    ([label, text]) =>
                      text && (
                        <p key={label}>
                          <b>{label}:</b> {text}
                        </p>
                      ),
                  )}
                </>
              )}
            </div>
          ) : (
            <p className="unavailable">Consent is unavailable until the app is updated.</p>
          )}
          <DialogFooter>
            <Button variant="secondary" disabled={pending} onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button
              disabled={pending || !policy}
              onClick={() =>
                applyConsent(
                  dialog === "grant-art9_inference" ? "art9_inference" : "self_audit",
                  true,
                  dialog === "grant-art9_inference" ? "Article 9" : "Self-audit",
                )
              }
            >
              {pending ? "Recording…" : "I consent"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke self_audit / art9 */}
      <Dialog
        open={dialog === "revoke-self_audit" || dialog === "revoke-art9_inference"}
        onOpenChange={(open) => {
          if (!open && !pending) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "revoke-art9_inference"
                ? "Revoke special-category consent?"
                : "Revoke the self-audit consent?"}
            </DialogTitle>
            <DialogDescription>You can grant it again anytime.</DialogDescription>
          </DialogHeader>
          <p
            style={{
              margin: 0,
              fontSize: "13.5px",
              lineHeight: 1.55,
              color: "var(--muted-foreground)",
            }}
          >
            {dialog === "revoke-art9_inference"
              ? "We hide your birthplace finding and the written explanations of all findings. New audits do not save them. If an audit that was started with this consent is still running, it stops and none of its results are saved. Revoking does not delete data — deletion is the separate step below."
              : "This stops new audits and uploads. An audit that is still running stops too, and its results are not saved. Revoking does not delete data — deletion is the separate step below."}
          </p>
          <DialogFooter>
            <Button variant="secondary" disabled={pending} onClick={() => setDialog(null)}>
              Keep it
            </Button>
            <Button
              className="btn-warn"
              disabled={pending}
              onClick={() =>
                applyConsent(
                  dialog === "revoke-art9_inference" ? "art9_inference" : "self_audit",
                  false,
                  dialog === "revoke-art9_inference" ? "Article 9" : "Self-audit",
                )
              }
            >
              {pending ? "Revoking…" : "Revoke"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Decoy enable */}
      <Dialog
        open={dialog === "decoy"}
        onOpenChange={(open) => {
          if (!open && !pending) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Turn on decoy mode?</DialogTitle>
            <DialogDescription>Off by default. Read this first.</DialogDescription>
          </DialogHeader>
          <p
            style={{
              margin: 0,
              fontSize: "13.5px",
              lineHeight: 1.55,
              color: "var(--muted-foreground)",
            }}
          >
            Decoy mode lets the tool{" "}
            <b style={{ color: "var(--foreground)" }}>suggest publishing a falsehood</b> about
            yourself to mislead an adversary. Truthful options are always shown alongside,
            it&rsquo;s never auto-selected, and you&rsquo;ll confirm again every time before any
            decoy text appears.
          </p>
          <DialogFooter>
            <Button variant="secondary" disabled={pending} onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button
              className="btn-warn"
              disabled={pending || !policy}
              onClick={() => applyConsent("decoy", true, "Decoy-mode")}
            >
              {pending ? "Turning on…" : "Turn on decoy mode"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm — a TYPED confirmation (D5) */}
      <Dialog
        open={dialog === "delete"}
        onOpenChange={(open) => {
          if (!open && !pending) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>This is permanent. There is no undo.</DialogDescription>
          </DialogHeader>
          <p
            style={{
              margin: "0 0 var(--space-1)",
              fontSize: "13.5px",
              lineHeight: 1.55,
              color: "var(--muted-foreground)",
            }}
          >
            We delete your data and your encryption key, then remove your sign-in and sign you out.
            Database backups can hold your data for up to 7 more days. We can&rsquo;t recall copies
            others already made.
          </p>
          <div className="del-confirm">
            <label className="del-confirm-t" htmlFor="delete-phrase">
              Type <b>{DELETE_PHRASE}</b> to confirm:
            </label>
            <input
              id="delete-phrase"
              className="del-confirm-input"
              type="text"
              autoComplete="off"
              value={deleteTyped}
              onChange={(e) => setDeleteTyped(e.target.value)}
            />
          </div>
          {eraseProblem && (
            <p className="unavailable" role="alert">
              {eraseProblem}
            </p>
          )}
          <DialogFooter>
            <Button variant="secondary" disabled={pending} onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button
              className="btn-danger"
              disabled={deleteTyped.trim().toLowerCase() !== DELETE_PHRASE || pending}
              onClick={confirmDelete}
            >
              {pending ? "Deleting…" : eraseProblem ? "Try again" : "Permanently delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
