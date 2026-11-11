"use client";

import { useEffect, useState } from "react";
import { formatBytes, formatLondon, formatNumber, formatSpan, formatUsd } from "../lib/format";

type Plan = {
  id: "binance" | "ethereum";
  title: string;
  detail: string;
  granularity: string;
  ratePerPoint: number;
  plannedPoints: number;
  plannedSpanSeconds: number;
  plannedCredits: number;
  plannedDollars: number;
  priceSource: "catalog" | "fallback";
};

type Estimate = {
  source: "catalog" | "fallback";
  grantCredits: number;
  targetCredits: number;
  keyReady: boolean;
  targets: Plan[];
};

type Summary = {
  entityName: string;
  model: string;
  granularity: string;
  fellBack: boolean;
  ratePerPoint: number;
  creditsEstimated: number;
  dollarsEstimated: number;
  points: number;
  bytes: number;
  seriesBytes: number;
  cells: number;
  spanSeconds: number;
  firstAt: number | null;
  lastAt: number | null;
  headlines: { label: string; value: string }[];
  note: string;
};

type PastRun = {
  id: string;
  target: string;
  status: string;
  startedAt: string;
  summary: Summary;
  error: string | null;
};

export function Runner({
  signedIn,
  viewerName,
  initialEstimate,
}: {
  signedIn: boolean;
  viewerName: string;
  initialEstimate: Estimate;
}) {
  const [estimate, setEstimate] = useState<Estimate | null>(initialEstimate);
  const [target, setTarget] = useState<Plan["id"]>("binance");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [runs, setRuns] = useState<PastRun[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/estimate", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: Estimate) => {
        if (!cancelled) setEstimate(body);
      })
      .catch(() => {
        if (!cancelled) setError("The price list could not be loaded.");
      });
    if (signedIn) {
      void fetch("/api/runs", { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : { runs: [] }))
        .then((body: { runs: PastRun[] }) => {
          if (!cancelled) setRuns(body.runs ?? []);
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  const plan = estimate?.targets.find((item) => item.id === target) ?? null;

  async function spend() {
    if (!plan || busy) return;
    setBusy(true);
    setError("");
    setSummary(null);
    try {
      const response = await fetch("/api/run", {
        method: "POST",
        headers: { "content-type": "application/json", "x-grant-meter": "1" },
        body: JSON.stringify({ target, confirm: true }),
      });
      const body = (await response.json()) as { summary?: Summary; error?: string };
      if (!response.ok || !body.summary) {
        setError(body.error ?? "The run did not finish.");
        return;
      }
      setSummary(body.summary);
      setConfirm(false);
      const again = await fetch("/api/runs", { cache: "no-store" });
      if (again.ok) {
        const listed = (await again.json()) as { runs: PastRun[] };
        setRuns(listed.runs ?? []);
      }
    } catch {
      setError("The phone lost the request before a result came back. Check the runs below, then the Blockworks usage page.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="wrap">
      <p className="kicker">Blockworks grant</p>
      <h1>Grant meter</h1>
      <p className="lead">
        One series, sized to the $100 grant. The page measures the calendar span, the points, and the bytes that come back.
      </p>
      {viewerName ? <p className="status quiet">Signed in as {viewerName}</p> : null}

      <div className="choices" role="group" aria-label="Series">
        {(estimate?.targets ?? fallbackCards()).map((item) => (
          <button
            key={item.id}
            type="button"
            className="choice"
            aria-pressed={item.id === target}
            onClick={() => {
              setTarget(item.id);
              setSummary(null);
              setConfirm(false);
            }}
          >
            <strong>{item.title}</strong>
            <span>{item.detail}</span>
          </button>
        ))}
      </div>

      <section className="card">
        {plan ? (
          <>
            <p className="quiet">
              {plan.priceSource === "catalog" ? "Catalog plan. No credits spent yet." : "Saved catalog rates from 11 Nov 2026. The live price list did not load."}
            </p>
            <p className="figure">{formatSpan(plan.plannedSpanSeconds)}</p>
            <p className="subfig">
              {formatNumber(plan.plannedPoints)} {plan.granularity === "5m" ? "five-minute bars" : "daily points"} at {plan.ratePerPoint} credits each.
            </p>
            <dl className="stats">
              <div>
                <dt>Credits</dt>
                <dd>{formatNumber(plan.plannedCredits)}</dd>
              </div>
              <div>
                <dt>About</dt>
                <dd>{formatUsd(plan.plannedDollars)}</dd>
              </div>
            </dl>
          </>
        ) : (
          <p>Loading the price list.</p>
        )}
      </section>

      {!estimate?.keyReady ? (
        <p className="warn">
          The API key is not on this server yet. Open blockworks-api-key.txt in the project root, paste the key after BLOCKWORKS_API_KEY=, save, and reload. Nothing is downloaded until then.
        </p>
      ) : null}
      {!signedIn ? <p className="warn">Sign in to run this. Publish the app as private so only you can open it.</p> : null}

      <label className="confirm">
        <input
          type="checkbox"
          checked={confirm}
          onChange={(event) => setConfirm(event.target.checked)}
        />
        <span>Spend up to 9,900 of the 10,000 credits on {plan?.title ?? "this series"}.</span>
      </label>
      <button className="go" type="button" disabled={!confirm || busy || !signedIn || !estimate?.keyReady} onClick={() => void spend()}>
        {busy ? "Downloading. Keep this page open." : "Spend the grant"}
      </button>
      {error ? <p className="error">{error}</p> : null}

      {summary ? <Result summary={summary} /> : null}

      {runs.length > 0 ? (
        <section className="card">
          <h2>Recent runs</h2>
          <ul className="past">
            {runs.map((run) => (
              <li key={run.id}>
                <strong>{run.target}</strong> {run.status}
                {run.summary?.spanSeconds ? ` · ${formatSpan(run.summary.spanSeconds)}` : ""}
                {run.summary?.creditsEstimated ? ` · ${formatNumber(run.summary.creditsEstimated)} credits` : ""}
                {run.error ? ` · ${run.error}` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="note">
        The catalog charges per point: time plus the series id. Ten thousand credits are $100. This run leaves a little of the grant unused so one extra point does not get the download rejected. Finer bars cover less calendar time because each bar costs the same.
        {" "}
        <a href="https://app.blockworks.com/account/api">API keys</a>
      </p>
    </main>
  );
}

function Result({ summary }: { summary: Summary }) {
  const unit = summary.granularity === "5m" ? "five-minute bars" : "daily points";
  return (
    <section className="card">
      <p className="quiet">{summary.entityName}</p>
      <p className="figure">{formatSpan(summary.spanSeconds)}</p>
      <p className="subfig">
        {formatNumber(summary.points)} {unit}
        {summary.firstAt != null && summary.lastAt != null
          ? `, ${formatLondon(summary.firstAt)} to ${formatLondon(summary.lastAt)}`
          : ""}
      </p>
      <dl className="stats">
        <div>
          <dt>Credits</dt>
          <dd>{formatNumber(summary.creditsEstimated)}</dd>
        </div>
        <div>
          <dt>About</dt>
          <dd>{formatUsd(summary.dollarsEstimated)}</dd>
        </div>
        <div>
          <dt>Downloaded</dt>
          <dd>{formatBytes(summary.seriesBytes)}</dd>
        </div>
        <div>
          <dt>Values</dt>
          <dd>{formatNumber(summary.cells)}</dd>
        </div>
      </dl>
      {summary.headlines.length > 0 ? (
        <ul className="headlines">
          {summary.headlines.map((line) => (
            <li key={line.label}>
              <span>{line.label}</span>
              <strong>{line.value}</strong>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="note">{summary.note}</p>
    </section>
  );
}

function fallbackCards(): Plan[] {
  return [
    {
      id: "binance",
      title: "Binance",
      detail: "The whole exchange: five-minute volume and trade count.",
      granularity: "5m",
      ratePerPoint: 5,
      plannedPoints: 1977,
      plannedSpanSeconds: 1977 * 300,
      plannedCredits: 9900,
      plannedDollars: 99,
      priceSource: "fallback",
    },
    {
      id: "ethereum",
      title: "Ethereum mainnet",
      detail: "One-day chain metrics, from transactions and fees through TVL and stablecoins.",
      granularity: "1d",
      ratePerPoint: 20,
      plannedPoints: 492,
      plannedSpanSeconds: 492 * 86_400,
      plannedCredits: 9882,
      plannedDollars: 98.82,
      priceSource: "fallback",
    },
  ];
}
