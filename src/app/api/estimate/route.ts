import { NextResponse } from "next/server";
import { currentPlans } from "../../../lib/plans";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const plans = await currentPlans();
  const keyReady = (process.env.BLOCKWORKS_API_KEY ?? "").trim() !== "";
  return NextResponse.json(
    { ...plans, keyReady },
    { headers: { "cache-control": "no-store" } },
  );
}
