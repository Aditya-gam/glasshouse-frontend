import { consentStanding } from "@/lib/consent/standing";
import { getAttribution } from "@/lib/data/attribution";
import { requireSelfAuditConsent } from "@/lib/data/consent";
import { DISCARDED_EVIDENCE } from "@/lib/fixtures/attribution";

import { AttributionView, type AttributionViewState } from "./_components/attribution-view";

const STATES = new Set<AttributionViewState>(["loaded", "loading", "empty", "error"]);

function normalizeState(state: string | undefined): AttributionViewState {
  return STATES.has(state as AttributionViewState) ? (state as AttributionViewState) : "loaded";
}

export default async function AttributionPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ state?: string }>;
}) {
  const account = await requireSelfAuditConsent();
  const { code } = await params;
  const { state } = await searchParams;
  const attribution = await getAttribution(code);
  // An audit run after the consent text changed saves no explanations until the special-category
  // consent is renewed. What an earlier audit saved is still shown.
  const art9 = account && consentStanding(account.art9, account.currentPolicyVersion);
  const explanationsWithheld =
    art9 === "none" ||
    (art9 === "outdated" && !attribution.contentDiscarded && !attribution.finding.reasoning);
  // ?state= is the demo/E2E harness. Live data ignores it: a crafted link must not be able to
  // tell someone their content was deleted, or that nothing was found.
  const demoState = attribution.live ? undefined : state;
  const demoDiscarded = demoState === "discarded";
  return (
    <AttributionView
      code={code}
      initialState={
        demoState !== undefined ? normalizeState(demoState) : (attribution.state ?? "loaded")
      }
      finding={attribution.finding}
      why={attribution.why}
      evidence={demoDiscarded ? DISCARDED_EVIDENCE : attribution.evidence}
      masked={attribution.masked}
      contentDiscarded={demoDiscarded || attribution.contentDiscarded}
      explanationsWithheld={explanationsWithheld}
      live={attribution.live}
      inferenceId={attribution.inferenceId}
    />
  );
}
