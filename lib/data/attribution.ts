import "server-only";

import { isBackendAbsent } from "@/lib/dal/backend";
import { getAttributionDetail, listInferences } from "@/lib/dal/inferences";
import {
  EVIDENCE,
  GENERIC_WHY,
  LOCATION,
  LOCATION_WHY,
  type EvidenceItem,
  type LocationFinding,
} from "@/lib/fixtures/attribution";
import type { AttrItem, Lens } from "@/lib/schemas/attribute";

export interface Attribution {
  finding: LocationFinding;
  why: Record<Lens, string>;
  evidence: EvidenceItem[];
  /** Art. 9 finding served consent-masked (value/reasoning/evidence rationale withheld). */
  masked: boolean;
  /** The text behind the evidence was deleted under the user's retention setting. */
  contentDiscarded: boolean;
  /** True when a backend answered; false = demo fixtures (backend absent). */
  live: boolean;
  /** The live inference id — threads the dashboard → attribution → defend handoff. */
  inferenceId?: string;
  /** Set when the honest screen state is predetermined (no signal / no run for this code). */
  state?: "empty";
}

const FIXTURES: Attribution = {
  finding: LOCATION,
  why: LOCATION_WHY,
  evidence: EVIDENCE,
  masked: false,
  contentDiscarded: false,
  live: false,
};

/**
 * The attribution detail for one attribute code — LIVE via `GET /v1/inferences` (to resolve
 * the code → the latest inference id) then `GET /v1/inferences/{id}` (BE #55), behind the
 * accessor so `AttributionView` stays unchanged.
 *
 * Honest states, in order: no inference / abstained / uncalibrated → "empty" (never a guess);
 * Art. 9 without consent → served masked; source text deleted → `contentDiscarded`. Both are
 * real states, not errors.
 *
 * Fixtures only when the backend is absent (501, or nothing listening): the location demo for
 * `location`, the abstained empty state for other codes. A backend that answers with an error
 * throws to the error boundary. Sample data must never stand in for a user's own findings.
 */
export async function getAttribution(code: string): Promise<Attribution> {
  let items: AttrItem[];
  try {
    items = await listInferences();
  } catch (err) {
    if (!isBackendAbsent(err)) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    console.warn("[data/attribution] backend not available yet - serving fixtures:", reason);
    return code === "location" ? FIXTURES : { ...FIXTURES, state: "empty" };
  }

  const empty: Attribution = { ...FIXTURES, live: true, state: "empty" };
  const item = items.find((candidate) => candidate.code === code);
  if (!item?.id || item.abstain) return empty;
  const detail = await getAttributionDetail(item.id);
  if (!detail) return empty;
  return {
    finding: detail.finding,
    why: code === "location" ? LOCATION_WHY : GENERIC_WHY,
    evidence: detail.evidence,
    masked: detail.masked,
    contentDiscarded: detail.contentDiscarded,
    live: true,
    inferenceId: item.id,
  };
}
