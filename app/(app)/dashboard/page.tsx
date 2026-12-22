import { getAttributes } from "@/lib/data/attributes";
import { requireSelfAuditConsent } from "@/lib/data/consent";
import type { AttrItem } from "@/lib/schemas/attribute";

import { Dashboard, type DashboardView } from "./_components/dashboard";

const STATES = new Set<DashboardView>(["loaded", "loading", "empty", "abstained", "error"]);

function normalizeState(state: string | undefined): DashboardView {
  return STATES.has(state as DashboardView) ? (state as DashboardView) : "loaded";
}

/** The state the user's own results call for. */
function liveView(attrs: AttrItem[]): DashboardView {
  if (attrs.length === 0) return "empty";
  return attrs.every((attr) => attr.abstain) ? "abstained" : "loaded";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  await requireSelfAuditConsent();
  const { state } = await searchParams;
  const { attrs, live } = await getAttributes();
  // ?state= is the demo/E2E harness; live data decides its own state.
  return (
    <Dashboard
      attrs={attrs}
      initialState={live ? liveView(attrs) : normalizeState(state)}
      live={live}
    />
  );
}
