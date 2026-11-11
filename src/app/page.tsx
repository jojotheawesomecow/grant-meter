import { headers } from "next/headers";
import { getIdentity } from "../../cursor/identity.js";
import { blockworksKey } from "../lib/key";
import { currentPlans } from "../lib/plans";
import { Runner } from "./runner";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [identity, plans] = await Promise.all([getIdentity(await headers()), currentPlans()]);
  const estimate = {
    ...plans,
    keyReady: blockworksKey() !== "",
  };
  return (
    <Runner
      signedIn={identity.verified}
      viewerName={identity.verified ? identity.name : ""}
      initialEstimate={estimate}
    />
  );
}
