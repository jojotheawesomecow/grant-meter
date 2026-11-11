import { NextResponse } from "next/server";
import { requireIdentity } from "../../../../cursor/identity.js";
import { sql } from "../../../lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RunRow = {
  id: string;
  target: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  summary: unknown;
  error: string | null;
};

export async function GET(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  const rows = await sql<RunRow>(
    `select id, target, status, started_at, finished_at, summary, error
     from runs
     where owner_sub = $1
     order by started_at desc
     limit 5`,
    [identity.sub],
  );
  return NextResponse.json(
    { runs: rows.map(publicRun) },
    { headers: { "cache-control": "private, no-store" } },
  );
}

function publicRun(row: RunRow) {
  return {
    id: row.id,
    target: row.target,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    summary: row.summary ?? {},
    error: row.error,
  };
}
