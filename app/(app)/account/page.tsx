import { CAPABILITIES } from "@/lib/capabilities";
import { getAccountOverview } from "@/lib/data/account";

import { AccountScreen } from "./_components/account-screen";
import { NoAccount } from "./_components/no-account";

export default async function AccountPage() {
  // Sign-in only, unlike the other screens: export and deletion must stay reachable for someone
  // who has withdrawn consent. So this page must never show findings or imported content.
  const overview = await getAccountOverview();
  if (!overview) return <NoAccount />;
  const { account, connections, live } = overview;
  return (
    <AccountScreen
      account={account}
      connections={connections}
      live={live}
      capabilities={CAPABILITIES}
    />
  );
}
