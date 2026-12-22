import { isDemoMode } from "@/lib/dal/backend";
import { CAPABILITIES } from "@/lib/capabilities";
import { listImports } from "@/lib/dal/imports";
import { requireSelfAuditConsent } from "@/lib/data/consent";

import { ConnectScreen } from "./_components/connect-screen";

export default async function ConnectPage() {
  await requireSelfAuditConsent();
  // Demo mode simulates the upload; the extraction runs for real, so file errors are honest.
  if (isDemoMode()) return <ConnectScreen live={false} />;
  return (
    <ConnectScreen
      live
      uploadAvailable={CAPABILITIES.upload}
      retentionAvailable={CAPABILITIES.retention}
      history={await listImports({ limit: 5 })}
    />
  );
}
