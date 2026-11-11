import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireIdentity } from "../../../../cursor/identity.js";
import { sql } from "../../../lib/db";
import { executeTarget, RunError } from "../../../lib/execute";
import { blockworksKey } from "../../../lib/key";
import { isTargetId } from "../../../lib/targets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const ATTEMPTS_PER_HOUR = 8;
const SUCCESSES_PER_DAY = 2;

type CountRow = { n: number | string };

export async function POST(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (identity.stage === "preview") {
    return NextResponse.json(
      { error: "Previews do not spend the grant. Open the published app." },
      { status: 403 },
    );
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (request.headers.get("x-grant-meter") !== "1") {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const target = body && typeof body === "object" && "target" in body ? body.target : null;
  const confirm = body && typeof body === "object" && "confirm" in body ? body.confirm : false;
  if (!isTargetId(target) || confirm !== true) {
    return NextResponse.json({ error: "Choose a series and confirm the spend." }, { status: 400 });
  }

  const key = blockworksKey();
  if (key === "") {
    return NextResponse.json(
      {
        error: "The Blockworks API key is not on this server yet. Paste it into blockworks-api-key.txt after BLOCKWORKS_API_KEY=, then reload.",
        code: "missing_key",
      },
      { status: 409 },
    );
  }

  await sql(
    `update runs
     set status = 'failed', error = 'The run stopped before it finished.', finished_at = now()
     where owner_sub = $1 and status = 'running' and started_at < now() - interval '3 minutes'`,
    [identity.sub],
  );

  const attempts = await sql<CountRow>(
    `select count(*)::int as n from runs
     where owner_sub = $1 and started_at > now() - interval '1 hour'`,
    [identity.sub],
  );
  if (Number(attempts[0]?.n ?? 0) >= ATTEMPTS_PER_HOUR) {
    return NextResponse.json(
      { error: "This hour already has eight attempts. Wait, then try again." },
      { status: 429 },
    );
  }
  const successes = await sql<CountRow>(
    `select count(*)::int as n from runs
     where owner_sub = $1 and status = 'done' and started_at > now() - interval '24 hours'`,
    [identity.sub],
  );
  if (Number(successes[0]?.n ?? 0) >= SUCCESSES_PER_DAY) {
    return NextResponse.json(
      { error: "Two finished runs are already stored for the last day." },
      { status: 429 },
    );
  }

  const id = randomUUID();
  try {
    await sql(
      `insert into runs (id, owner_sub, target, status) values ($1, $2, $3, 'running')`,
      [id, identity.sub, target],
    );
  } catch (error) {
    if (isUnique(error)) {
      return NextResponse.json({ error: "A run is already in progress." }, { status: 409 });
    }
    throw error;
  }

  try {
    const summary = await executeTarget(target, key);
    await sql(
      `update runs
       set status = 'done', summary = $2::jsonb, finished_at = now(), error = null
       where id = $1`,
      [id, JSON.stringify(summary)],
    );
    return NextResponse.json({ id, summary }, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof RunError || error instanceof Error ? error.message : "The run failed.";
    const status = error instanceof RunError ? error.status : 500;
    await sql(
      `update runs set status = 'failed', error = $2, finished_at = now() where id = $1`,
      [id, message.slice(0, 500)],
    );
    return NextResponse.json({ error: message, id }, { status: status >= 400 && status < 600 ? status : 500 });
  }
}

function isUnique(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && error.code === "23505";
}
