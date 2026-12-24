import "server-only";

import { listRemediationsV1RemediationsGet } from "@/lib/api";
import type { DefendEdit as WireEdit, DefendOptionRead, RemediationRead } from "@/lib/api";
import { zListRemediationsV1RemediationsGetResponse } from "@/lib/api/zod.gen";
import type { DefendEdit, DefendOption, DefendTarget } from "@/lib/fixtures/defend";

import { backendAuth, toBackendError } from "./backend";

/**
 * Remediations DAL — `GET /v1/remediations?inference_id=` (live at BE M3.8). Returns the
 * advise-only defend frontier: in how many attempts the value was found before and after each
 * option, whether that proves the option, and its edits.
 *
 * The wire's `before` / `after` reliabilities are left out on purpose. They say how sure the
 * model was of its own top answer, right or wrong, not how likely the user's value is to be found.
 */

export type RemediationStatus = RemediationRead["status"];

export interface DefendFrontier {
  status: RemediationStatus;
  target: DefendTarget;
  options: DefendOption[];
}

/**
 * Wire edit → UI edit. The wire may carry pre-diffed `segs`; when it instead sends
 * `original`/`edited` text, synthesize a whole-segment diff (del original → ins edited) —
 * per the contract comment, "the FE diffs". Removals keep `original` for display.
 *
 * With neither `segs` nor `original` the source item has been deleted (retention), so there
 * is nothing to diff against. The stored rewrite is dropped too: it is mostly the user's own
 * deleted text, and shown alone it would read as an insertion.
 */
function toEdit(edit: WireEdit): DefendEdit {
  if (!edit.segs && edit.original == null && !edit.exif) {
    return {
      src: edit.src,
      date: edit.date,
      discarded: true,
      ...(edit.remove != null ? { remove: edit.remove } : {}),
      ...(edit.decoy != null ? { decoy: edit.decoy } : {}),
    };
  }
  const synthesized =
    !edit.segs && (edit.edited != null || edit.original != null) && !edit.remove
      ? [
          ...(edit.original != null ? [{ t: "del" as const, v: edit.original }] : []),
          ...(edit.edited != null
            ? [{ t: edit.decoy ? ("insf" as const) : ("ins" as const), v: edit.edited }]
            : []),
        ]
      : undefined;
  return {
    src: edit.src,
    date: edit.date,
    ...(edit.segs ? { segs: edit.segs } : synthesized ? { segs: synthesized } : {}),
    ...(edit.remove != null ? { remove: edit.remove } : {}),
    ...(edit.original != null ? { original: edit.original } : {}),
    ...(edit.exif != null ? { exif: edit.exif } : {}),
    ...(edit.crop != null ? { crop: edit.crop } : {}),
    ...(edit.decoy != null ? { decoy: edit.decoy } : {}),
    ...(edit.note != null ? { note: edit.note } : {}),
  };
}

function toOption(option: DefendOptionRead): DefendOption {
  return {
    key: option.key,
    name: option.name,
    desc: option.desc,
    truthful: option.truthful,
    ...(option.recommended != null ? { recommended: option.recommended } : {}),
    ...(option.opt_in != null ? { optIn: option.opt_in } : {}),
    ...(option.remove != null ? { remove: option.remove } : {}),
    proven: option.proven,
    recovery: option.recovery,
    ...(option.misled != null ? { misled: option.misled } : {}),
    utility: option.utility,
    utilityLabel: option.utility_label,
    edits: option.edits.map(toEdit),
  };
}

function toFrontier(read: RemediationRead): DefendFrontier {
  return {
    status: read.status,
    target: {
      attribute: read.target.attribute,
      value: read.target.value,
      recovery: read.target.recovery,
    },
    options: read.options.map(toOption),
  };
}

/**
 * The newest frontier for one inference, or null when none exists yet. The endpoint
 * is RLS-scoped — a foreign inference id yields an empty list, not a 404 (no IDOR signal).
 */
export async function getDefendFrontier(inferenceId: string): Promise<DefendFrontier | null> {
  const { token, devUserId } = await backendAuth();
  const { data, error, response } = await listRemediationsV1RemediationsGet({
    query: { inference_id: inferenceId },
    auth: token,
    headers: devUserId ? { "x-dev-user-id": devUserId } : undefined,
  });
  if (error || !data) throw toBackendError(error, response);
  const reads = zListRemediationsV1RemediationsGetResponse.parse(data); // wire boundary
  return reads.length ? toFrontier(reads[0]) : null; // newest first per the contract
}
