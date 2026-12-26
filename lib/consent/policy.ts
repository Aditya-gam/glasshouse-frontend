/**
 * Consent policy copy, keyed by `policy_version` (write-paths plan, WC.1): the backend's
 * `current_policy_version` names the text the user must be shown, and the grant echoes
 * that version back. If the backend announces a version this module has no text for, the
 * UI must NOT offer the grant — a consent the user can't read isn't consent.
 *
 * Adding or changing consent wording = a NEW version key here, never an edit in place,
 * so a recorded `policy_version` always names exactly what the user saw.
 */

export interface ConsentPointCopy {
  title: string;
  body: string;
}

export interface ConsentPolicy {
  /** The plain-language summary rows above the checkboxes. */
  kv: {
    purpose: string;
    data: string;
    /** Who else receives the content. Absent before 2026-10-12. */
    recipients?: string;
    /** How long content and findings are kept. Absent before 2026-10-12. */
    retention?: string;
    withdraw: string;
    /** What remains after the account is deleted. Absent before 2026-12-22. */
    deletion?: string;
  };
  /** Required: the self-audit purpose (wire purpose `self_audit`). */
  selfAudit: ConsentPointCopy;
  /** Optional, separate and explicit (GDPR Art. 9; wire purpose `art9_inference`). */
  art9: ConsentPointCopy & { declinedNote: string };
  /** Required acknowledgement — product honesty, not a wire purpose. */
  noFalseSafety: ConsentPointCopy;
  alert: { title: string; body: string };
}

const POLICY_2026_10_11: ConsentPolicy = {
  kv: {
    purpose: "Self-audit — reveal what others can infer about you",
    data: "Your own footprint, encrypted; content is never logged",
    withdraw:
      "Anytime, from Account — revoking stops processing; deleting your account is the separate step that crypto-shreds your data",
  },
  selfAudit: {
    title: "I'm auditing my own footprint",
    body: "I understand this processes data I control to show what others could infer about me.",
  },
  art9: {
    title: "I explicitly consent to special-category data",
    body:
      "Some inferences — like birthplace, which can relate to ethnic origin — fall under GDPR " +
      "Article 9. This consent is explicit, optional, and reversible.",
    declinedNote:
      "Leave this unchecked and special-category findings stay sealed until you grant it in Account.",
  },
  noFalseSafety: {
    title: "I understand this can't recall existing copies",
    body:
      "Reducing exposure later can't pull back screenshots, archives, or reposts others have " +
      "already made.",
  },
  alert: {
    title: "No false safety",
    body:
      "Even after you act, we'll only say a specific adversary can no longer recover an " +
      "attribute — never that it's “safe.”",
  },
};

/**
 * Adds the two disclosures decided on 2026-10-12 (write-paths plan, D4): an AI model provider
 * receives the content, and content is deleted after 180 days while findings stay. The public
 * deploy needs a further version that names the actual providers.
 */
const POLICY_2026_10_12: ConsentPolicy = {
  ...POLICY_2026_10_11,
  kv: {
    ...POLICY_2026_10_11.kv,
    recipients: "An AI model provider receives your content to run the analysis",
    retention:
      "Your imported content is deleted after 180 days; findings are kept until you delete your account",
  },
  selfAudit: {
    title: "I'm auditing my own footprint",
    body:
      "I understand this processes data I control to show what others could infer about me, and " +
      "that an AI model provider receives it to run the analysis.",
  },
};

/**
 * Approved by Aditya on 2026-12-23. Names Anthropic, says what stays after a deletion, and what is
 * not saved without special-category consent. Every sentence states what the backend does, so a
 * change there (recipients, 180 days, 30 days, backups) needs a new version here first.
 *
 * `withdraw` was reworded in place on 2026-12-25, with Aditya's approval: no user had been shown
 * this version yet. Once anyone has, the rule at the top of this file applies.
 */
const POLICY_2026_12_22: ConsentPolicy = {
  kv: {
    purpose: "Show you what others could work out about you from what you have posted.",
    data:
      "The posts and comments you import. We store the posts encrypted. Quotes, suggested edits " +
      "and findings made from them do not get that extra encryption. We do not write your content " +
      "to our logs.",
    recipients:
      "Anthropic, the company that makes the Claude AI models, receives your posts to run the " +
      "analysis. It deletes them within 30 days, or keeps them longer if its usage policy or the " +
      "law requires it.",
    retention:
      "Your posts, and the quotes, explanations and suggested edits made from them, are deleted " +
      "180 days after you import them. Importing a post again restarts the 180 days. Findings are " +
      "kept until you delete your account.",
    withdraw:
      "Anytime, in Account. This stops new audits and uploads. An audit that is still running " +
      "stops too, and its results are not saved. Withdrawing does not delete anything.",
    deletion:
      "We delete your data and your encryption key. We still keep a coded record of the deleted " +
      "login for 30 days, so that a late message cannot recreate the account. We also keep log " +
      "entries of consent changes, exports and the deletion, which no longer point to you. " +
      "Database backups can hold your data for up to 7 more days.",
  },
  selfAudit: {
    title: "I'm auditing my own footprint",
    body:
      "I understand that this processes posts I control to show what others could infer about me, " +
      "and that Anthropic receives them to run the analysis.",
  },
  art9: {
    title: "I explicitly consent to special-category data",
    body:
      "Your posts may reveal your birthplace, which can relate to ethnic origin. GDPR Article 9 " +
      "gives this kind of data extra protection. If you tick this, we save and show the birthplace " +
      "the audit works out, and the written explanations for all findings. You can withdraw this " +
      "in Account: that hides them but does not delete them.",
    declinedNote:
      "If you leave it unticked, Anthropic still receives the same posts, and its model may still " +
      "work out your birthplace. We do not save that, or any written explanation. To get them " +
      "later, grant this in Account and run a new audit.",
  },
  noFalseSafety: POLICY_2026_10_11.noFalseSafety,
  alert: {
    title: "No false safety",
    body:
      "Even after you act, we only say how often a second Claude model could still work out the " +
      "answer. We never say that it is “safe”.",
  },
};

export const CONSENT_POLICIES: Record<string, ConsentPolicy> = {
  "2026-10-11": POLICY_2026_10_11,
  "2026-10-12": POLICY_2026_10_12,
  "2026-12-22": POLICY_2026_12_22,
};

/**
 * The newest version this build ships text for. The backend must be configured with it.
 *
 * RELEASE CONDITION: do not take consent from real users under 2026-12-22 until everything it says
 * is true of the deployment. The list is in the README's deploy steps.
 */
export const LATEST_POLICY_VERSION = "2026-12-22";
