import { getTrustBenchmark } from "@/lib/data/trust";

import { TrustScreen, type TrustViewState } from "./_components/trust-screen";

const STATES = new Set<TrustViewState>(["loaded", "loading", "empty", "error"]);

function normalizeState(state: string | undefined): TrustViewState {
  return STATES.has(state as TrustViewState) ? (state as TrustViewState) : "loaded";
}

export default async function TrustPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  const { state } = await searchParams;
  const { bench, calib, live } = await getTrustBenchmark();
  // ?state= is the demo/E2E harness. Live data decides its own state: an empty benchmark is
  // the real "no eval has run yet".
  let initialState = normalizeState(state);
  if (live) initialState = bench.length === 0 ? "empty" : "loaded";
  return <TrustScreen initialState={initialState} bench={bench} calib={calib} live={live} />;
}
