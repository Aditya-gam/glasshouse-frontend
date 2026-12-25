/** What to offer after an upload was not accepted. */
export type UploadRemedy =
  /** Send the same file again. Safe: it carries the same key, so it is never imported twice. */
  | "resend"
  | "choose"
  /** Never agreed, or withdrawn: the consent step. */
  | "consent"
  /** Agreed to an earlier text: the new text, on this screen, so the chosen file is kept. */
  | "renew-consent";

export interface UploadProblem {
  title: string;
  message: string;
  remedy: UploadRemedy;
}

/** The connection dropped, or nothing behind our proxy answered: it may have arrived. */
export const UPLOAD_UNCONFIRMED: UploadProblem = {
  title: "We could not confirm the upload",
  message: "We did not get a clear answer. Try again: the same upload is not imported twice.",
  remedy: "resend",
};

/**
 * Every refusal of `POST /v1/imports`, each with its own cause and way on. `type` is the RFC 9457
 * problem type: the two consent refusals share a status.
 */
export function uploadProblem(
  status: number,
  retryAfter: string | null,
  type?: string,
): UploadProblem {
  switch (status) {
    case 400:
      return {
        title: "The upload took too long",
        message: "Nothing was imported. Check your connection and try again.",
        remedy: "resend",
      };
    case 401:
      return {
        title: "Your session expired",
        message: "Nothing was imported. Sign in again, then choose the export again.",
        remedy: "choose",
      };
    case 403:
      if (type?.endsWith("/consent-outdated")) {
        return {
          title: "The consent text has changed",
          message: "Nothing was imported.",
          remedy: "renew-consent",
        };
      }
      return {
        title: "Consent is needed first",
        message: "Uploading needs the self-audit consent. Nothing was imported.",
        remedy: "consent",
      };
    case 413:
      return {
        title: "That export is too large",
        message: "It is over the size limit. Nothing was imported.",
        remedy: "choose",
      };
    case 422:
      return {
        title: "We could not read that export",
        message:
          "The file is damaged, or it is not a Reddit export or X archive. Nothing was imported.",
        remedy: "choose",
      };
    case 501:
      return {
        title: "Uploading is not available yet",
        message: "Nothing was imported.",
        remedy: "choose",
      };
    case 502:
      return UPLOAD_UNCONFIRMED;
    case 503: {
      const seconds = Number(retryAfter);
      // Retry-After marks "busy": the server is full, or this user has another upload running.
      return seconds > 0
        ? {
            title: "Another upload is still running",
            message: `It may be one of yours. This file was not imported. Try again in ${seconds} seconds.`,
            remedy: "resend",
          }
        : {
            title: "Uploading is unavailable right now",
            message: "Nothing was imported. Try again later.",
            remedy: "resend",
          };
    }
    default:
      // A crash or a gateway timeout can follow an upload that was already accepted.
      if (status >= 500) return UPLOAD_UNCONFIRMED;
      return {
        title: "The upload was not accepted",
        message: "Nothing was imported. Try again, or download a new copy of the export.",
        remedy: "resend",
      };
  }
}
