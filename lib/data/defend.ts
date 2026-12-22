import "server-only";

import { z } from "zod";

import { isBackendAbsent } from "@/lib/dal/backend";
import { getAttributionDetail, listInferences } from "@/lib/dal/inferences";
import { getDefendFrontier, type RemediationStatus } from "@/lib/dal/remediations";
import { ATTRIBUTES } from "@/lib/fixtures/attributes";
import { DECOY_BACKFIRE, OPTIONS, TARGET } from "@/lib/fixtures/defend";
import type { DefendOption, DefendTarget } from "@/lib/fixtures/defend";

/**
 * The outcome of a LIVE read: the run's own status, or one of two states with no tested
 * edit. "discarded" = the source text was deleted, so no edit can be tested; "empty" = there
 * is simply no tested edit for this finding.
 */
export type DefendLiveStatus = RemediationStatus | "discarded" | "empty";

export interface DefendSimulation {
  /** The attribute on screen: its code (for links) and its display label. */
  code: string;
  label: string;
  /** Null when there is no tested edit, so nothing to compare. */
  target: DefendTarget | null;
  options: DefendOption[];
  decoyBackfire: typeof DECOY_BACKFIRE;
  /** Present only for LIVE data — the honest outcome drives the screen state. */
  liveStatus?: DefendLiveStatus;
}

/** The FE taxonomy label for a wire attribute code ("location" → "Current location"). */
function labelFor(code: string): string {
  return ATTRIBUTES.find((attr) => attr.code === code)?.label ?? code;
}

/**
 * The defend frontier — LIVE from `GET /v1/remediations?inference_id=` (BE M3.8), behind the
 * accessor so `DefendView` stays unchanged.
 *
 * The inference id arrives from the attribution screen (`?inference=`). A missing or malformed
 * one is resolved from the attribute code, the way the attribution screen resolves it.
 *
 * Fixtures only when the backend is absent (501, or nothing listening). A backend that answers
 * with an error throws to the error boundary; one that answers "nothing" gets an honest state.
 * `decoyBackfire` is FE-owned persona copy (ethics-and-tone) and always comes from the fixtures.
 */
export async function getDefendSimulation(
  code: string,
  requestedInferenceId?: string,
): Promise<DefendSimulation> {
  let answered = false; // once a backend has answered, a later failure is never "absent"
  try {
    let inferenceId = z.uuid().safeParse(requestedInferenceId).data;
    if (!inferenceId) {
      inferenceId = (await listInferences()).find((item) => item.code === code)?.id;
      answered = true;
    }
    const frontier = inferenceId ? await getDefendFrontier(inferenceId) : null;
    answered = true;

    // The inference, not the URL, decides which attribute this is.
    const attributeCode = frontier?.target.attribute ?? code;
    const label = labelFor(attributeCode);
    if (frontier && frontier.options.length > 0) {
      return {
        code: attributeCode,
        label,
        target: { ...frontier.target, attribute: label },
        options: frontier.options,
        decoyBackfire: DECOY_BACKFIRE,
        liveStatus: frontier.status,
      };
    }
    // No tested edit. The remediation read cannot say why, so ask the finding itself.
    const detail = inferenceId ? await getAttributionDetail(inferenceId) : null;
    return {
      code: attributeCode,
      label,
      target: null,
      options: [],
      decoyBackfire: DECOY_BACKFIRE,
      liveStatus: detail?.contentDiscarded ? "discarded" : "empty",
    };
  } catch (err) {
    if (answered || !isBackendAbsent(err)) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    console.warn("[data/defend] backend not available yet - serving fixtures:", reason);
    // The demo has one finding, so it stands in for whichever code was asked for.
    return {
      code: "location",
      label: TARGET.attribute,
      target: TARGET,
      options: OPTIONS,
      decoyBackfire: DECOY_BACKFIRE,
    };
  }
}
