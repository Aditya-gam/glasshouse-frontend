import { requireSelfAuditConsent } from "@/lib/data/consent";
import { getDefendSimulation, type DefendLiveStatus } from "@/lib/data/defend";

import { DefendView, type DefendViewState } from "./_components/defend-view";

const STATES = new Set<DefendViewState>([
  "loaded",
  "loading",
  "unproven",
  "nomeaning",
  "discarded",
  "error",
]);

function normalizeState(state: string | undefined): DefendViewState {
  return STATES.has(state as DefendViewState) ? (state as DefendViewState) : "loaded";
}

/** A live run's honest outcome → the screen state it must show (no-false-safety). */
const LIVE_STATE: Record<DefendLiveStatus, DefendViewState> = {
  proven: "loaded",
  within_noise: "unproven",
  cant_break: "nomeaning",
  discarded: "discarded",
  empty: "empty",
};

export default async function DefendPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ state?: string; inference?: string }>;
}) {
  await requireSelfAuditConsent();
  const { code } = await params;
  const { state, inference } = await searchParams;
  const { liveStatus, ...simulation } = await getDefendSimulation(code, inference);
  // ?state= is the demo/E2E harness. Live data ignores it, so a crafted link cannot show
  // someone an outcome their own run did not have.
  return (
    <DefendView
      {...simulation}
      initialState={liveStatus ? LIVE_STATE[liveStatus] : normalizeState(state)}
      live={liveStatus !== undefined}
    />
  );
}
