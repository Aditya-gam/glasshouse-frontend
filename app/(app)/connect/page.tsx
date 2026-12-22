import { isDemoMode } from "@/lib/dal/backend";
import { CAPABILITIES } from "@/lib/capabilities";
import { requireSelfAuditConsent } from "@/lib/data/consent";

import { ConnectScreen } from "./_components/connect-screen";

export default async function ConnectPage() {
  await requireSelfAuditConsent();
  // Demo mode simulates the upload; the extraction runs for real, so file errors are honest.
  return <ConnectScreen live={!isDemoMode()} uploadAvailable={CAPABILITIES.upload} />;
}
