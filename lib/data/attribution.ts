import "server-only";

import { isDemoMode } from "@/lib/dal/backend";
import { getAttributionDetail, listInferences } from "@/lib/dal/inferences";
import {
  EVIDENCE,
  GENERIC_WHY,
  LOCATION,
  LOCATION_WHY,
  type EvidenceItem,
  type LocationFinding,
} from "@/lib/fixtures/attribution";
import type { Lens } from "@/lib/schemas/attribute";

export interface Attribution {
  finding: LocationFinding;
  why: Record<Lens, string>;
  evidence: EvidenceItem[];
  /** Art. 9 finding served consent-masked (value/reasoning/evidence rationale withheld). */
  masked: boolean;
  /** The text behind the evidence was deleted under the user's retention setting. */
  contentDiscarded: boolean;
  /** True when the finding came from the backend; false = demo mode. */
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
 * Honest states, in order: no inference / abstained → "empty" (never a guess); uncalibrated → the
 * finding without a reliability figure;
 * Art. 9 without consent → served masked; source text deleted → `contentDiscarded`. Both are
 * real states, not errors.
 *
 * Demo mode shows the location sample for `location` and the abstained state for other codes.
 * Otherwise a backend error throws: sample data must never stand in for a user's own findings.
 */
export async function getAttribution(code: string): Promise<Attribution> {
  if (isDemoMode()) return code === "location" ? FIXTURES : { ...FIXTURES, state: "empty" };

  const empty: Attribution = { ...FIXTURES, live: true, state: "empty" };
  const item = (await listInferences()).find((candidate) => candidate.code === code);
  if (!item?.id || item.abstain) return empty;
  const detail = await getAttributionDetail(item.id);
  if (!detail) return empty;
  return {
    finding: detail.finding,
    why: code === "location" ? LOCATION_WHY : GENERIC_WHY,
    // Quotes point at the sealed value, and a client component's props are readable in the page.
    evidence: detail.masked ? [] : detail.evidence,
    masked: detail.masked,
    contentDiscarded: detail.contentDiscarded,
    live: true,
    inferenceId: item.id,
  };
}
