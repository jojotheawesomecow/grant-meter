import { NextResponse } from "next/server";
import { blockworksKey } from "../../../lib/key";
import { currentPlans } from "../../../lib/plans";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const plans = await currentPlans();
  const keyReady = blockworksKey() !== "";
  return NextResponse.json(
    { ...plans, keyReady },
    { headers: { "cache-control": "no-store" } },
  );
}
