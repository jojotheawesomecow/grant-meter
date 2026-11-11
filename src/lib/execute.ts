import {
  CREDIT_USD,
  creditsForUnits,
  pointsForBudget,
  pointsFromRemaining,
  windowForPoints,
} from "./budget";
import {
  blockworksGet,
  creditRemaining,
  dataObject,
  entityName,
  loadPrices,
  pointsOf,
  schemaOf,
  type BwResult,
} from "./blockworks";
import { formatCompact, formatNumber, formatUsd } from "./format";
import { TARGETS, type TargetId } from "./targets";

const MARKET_ID = "6057-140-68";
const BUDGET_CREDITS = 9_900;

export type Headline = { label: string; value: string };

export type RequestNote = {
  step: string;
  status: number;
  points: number;
  bytes: number;
  credits: number;
};

export type RunSummary = {
  target: TargetId;
  entityName: string;
  model: string;
  granularity: string;
  seriesKey: string;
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
  headlines: Headline[];
  creditHeaders: Record<string, string>;
  requests: RequestNote[];
  note: string;
};

type SeriesChoice = {
  target: TargetId;
  model: string;
  granularity: string;
  seriesKey: string;
  entity: string;
  fellBack: boolean;
  stepSeconds: number;
};

type Measurement = {
  cells: number;
  firstAt: number | null;
  lastAt: number | null;
  sums: Map<string, number>;
  lasts: Map<string, number>;
  names: Map<string, string>;
};

export class RunError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "RunError";
  }
}

export async function executeTarget(targetId: TargetId, key: string): Promise<RunSummary> {
  const spec = TARGETS[targetId];
  const prices = await loadPrices();
  const seriesPrice = prices.timeseries.get(spec.model);
  const lookupRate = prices.tabular.get(spec.lookupModel);
  if (!seriesPrice || lookupRate == null) {
    throw new RunError("The price list did not include this series.", 502);
  }
  if (!seriesPrice.intervals.includes(spec.granularity)) {
    throw new RunError(`${spec.title} is not published at ${spec.granularity}.`, 502);
  }

  const requests: RequestNote[] = [];
  const creditHeaders: Record<string, string> = {};
  const measured = blankMeasurement();
  const remember = (result: BwResult) => {
    for (const [name, value] of Object.entries(result.headers)) {
      if (!/ratelimit/i.test(name)) creditHeaders[name] = value;
    }
  };
  const rateFor = (model: string) => prices.timeseries.get(model)?.rate ?? seriesPrice.rate;

  const choice =
    targetId === "binance"
      ? await resolveBinance(key, rateFor, lookupRate, requests, remember)
      : await resolveEthereum(key, rateFor("blockchains"), lookupRate, requests, remember);

  const rate = rateFor(choice.model);
  const spent = totalCredits(requests);
  let planned = pointsForBudget(spent, rate);
  const remaining = creditRemaining(creditHeaders);
  if (remaining != null) planned = pointsFromRemaining(remaining, rate, planned);

  if (planned >= 1) {
    const now = Math.floor(Date.now() / 1000);
    const window = windowForPoints(planned, choice.stepSeconds, now);
    const pulled = await pullWindow(
      choice,
      window.start,
      window.end,
      rate,
      key,
      requests,
      remember,
      measured,
      "download",
      true,
    );
    if (!pulled.ok) {
      const half = Math.floor(planned / 2);
      if (half >= 1) {
        const retry = windowForPoints(half, choice.stepSeconds, now);
        await pullWindow(choice, retry.start, retry.end, rate, key, requests, remember, measured, "download-retry", false);
      }
    } else if (measured.firstAt != null) {
      const got = requests.filter((request) => request.step === "download").reduce((sum, request) => sum + request.points, 0);
      const shortfall = planned - got;
      const room = BUDGET_CREDITS - totalCredits(requests);
      if (shortfall > Math.ceil(planned * 0.15) && shortfall * rate <= room) {
        const topUp = Math.min(shortfall, Math.floor(room / rate));
        if (topUp >= 1) {
          await pullWindow(
            choice,
            measured.firstAt - topUp * choice.stepSeconds,
            measured.firstAt,
            rate,
            key,
            requests,
            remember,
            measured,
            "top-up",
            false,
          );
        }
      }
    }
  }

  return summarise(choice, rate, requests, creditHeaders, measured, planned < 1);
}

async function resolveBinance(
  key: string,
  rateFor: (model: string) => number,
  lookupRate: number,
  requests: RequestNote[],
  remember: (result: BwResult) => void,
): Promise<SeriesChoice> {
  const lookup = await blockworksGet(
    `/query/tabular/markets/${MARKET_ID}`,
    {
      selections: "marketID,exchangeID,exchangeName,exchangeSlug,baseAssetSymbol,quoteAssetSymbol",
    },
    key,
  );
  remember(lookup);
  const row = lookup.status === 200 ? dataObject(lookup.body) : null;
  requests.push({
    step: "lookup",
    status: lookup.status,
    points: row ? 1 : 0,
    bytes: lookup.bytes,
    credits: row ? creditsForUnits(1, lookupRate) : 0,
  });
  if (!row) {
    throw new RunError(
      lookup.error ?? "BTC/USDT on Binance could not be looked up.",
      lookup.status >= 400 ? lookup.status : 502,
    );
  }

  const exchangeId = typeof row.exchangeID === "string" ? row.exchangeID : "";
  const exchangeLabel = typeof row.exchangeName === "string" && row.exchangeName !== "" ? row.exchangeName : "Binance";
  if (exchangeId) {
    const probe = await probeSeries(
      "exchanges",
      "5m",
      exchangeId,
      "1d",
      rateFor("exchanges"),
      key,
      requests,
      remember,
      "probe",
    );
    if (probe.points > 0) {
      return {
        target: "binance",
        model: "exchanges",
        granularity: "5m",
        seriesKey: exchangeId,
        entity: probe.entity ?? exchangeLabel,
        fellBack: false,
        stepSeconds: 300,
      };
    }
  }

  const market = await probeSeries("bqen", "5m", MARKET_ID, "1d", rateFor("bqen"), key, requests, remember, "probe-market");
  if (market.points < 1) {
    throw new RunError(
      market.error ?? "Binance did not return a series for this key.",
      market.status >= 400 ? market.status : 502,
    );
  }
  const pair = [row.baseAssetSymbol, row.quoteAssetSymbol].filter((part) => typeof part === "string").join("/");
  return {
    target: "binance",
    model: "bqen",
    granularity: "5m",
    seriesKey: MARKET_ID,
    entity: market.entity ?? (pair ? `${pair} on ${exchangeLabel}` : `${exchangeLabel} BTC/USDT`),
    fellBack: true,
    stepSeconds: 300,
  };
}

async function resolveEthereum(
  key: string,
  seriesRate: number,
  lookupRate: number,
  requests: RequestNote[],
  remember: (result: BwResult) => void,
): Promise<SeriesChoice> {
  const lookup = await blockworksGet(
    "/query/tabular/blockchains/ethereum",
    { selections: "networkID,name,slug" },
    key,
  );
  remember(lookup);
  const row = lookup.status === 200 ? dataObject(lookup.body) : null;
  requests.push({
    step: "lookup",
    status: lookup.status,
    points: row ? 1 : 0,
    bytes: lookup.bytes,
    credits: row ? creditsForUnits(1, lookupRate) : 0,
  });
  if (!row || typeof row.networkID !== "string" || row.networkID === "") {
    throw new RunError(
      lookup.error ?? "Ethereum mainnet could not be looked up.",
      lookup.status >= 400 ? lookup.status : 502,
    );
  }
  const probe = await probeSeries(
    "blockchains",
    "1d",
    row.networkID,
    "7d",
    seriesRate,
    key,
    requests,
    remember,
    "probe",
  );
  if (probe.points < 1) {
    throw new RunError(
      probe.error ?? "Ethereum did not return a series for this key.",
      probe.status >= 400 ? probe.status : 502,
    );
  }
  return {
    target: "ethereum",
    model: "blockchains",
    granularity: "1d",
    seriesKey: row.networkID,
    entity: probe.entity ?? (typeof row.name === "string" ? row.name : "Ethereum"),
    fellBack: false,
    stepSeconds: 86_400,
  };
}

async function probeSeries(
  model: string,
  granularity: string,
  seriesKey: string,
  timeframe: string,
  rate: number,
  key: string,
  requests: RequestNote[],
  remember: (result: BwResult) => void,
  step: string,
): Promise<{ points: number; entity: string | null; error: string | null; status: number }> {
  const result = await blockworksGet(seriesPath(model, granularity, seriesKey), { bounds: "true", timeframe }, key);
  remember(result);
  const points = result.status === 200 ? pointsOf(result.body).length : 0;
  requests.push({
    step,
    status: result.status,
    points,
    bytes: result.bytes,
    credits: creditsForUnits(points, rate),
  });
  return { points, entity: entityName(result.body), error: result.error, status: result.status };
}

async function pullWindow(
  choice: SeriesChoice,
  start: number,
  end: number,
  rate: number,
  key: string,
  requests: RequestNote[],
  remember: (result: BwResult) => void,
  measured: Measurement,
  step: string,
  allowCreditRetry: boolean,
): Promise<{ ok: boolean }> {
  let result = await blockworksGet(seriesPath(choice.model, choice.granularity, choice.seriesKey), {
    start: String(start),
    end: String(end),
  }, key);
  if (result.status === 429) {
    requests.push({ step: `${step}-limited`, status: 429, points: 0, bytes: result.bytes, credits: 0 });
    const wait = Math.min(20, Number(result.headers["retry-after"] ?? "5") || 5);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    result = await blockworksGet(seriesPath(choice.model, choice.granularity, choice.seriesKey), {
      start: String(start),
      end: String(end),
    }, key);
  }
  remember(result);
  const points = result.status === 200 ? pointsOf(result.body) : [];
  if (result.status === 200) absorb(result.body, measured);
  requests.push({
    step,
    status: result.status,
    points: points.length,
    bytes: result.bytes,
    credits: creditsForUnits(points.length, rate),
  });
  if (result.status === 401 || result.status === 403) {
    throw new RunError(result.error ?? "This key cannot read that series.", result.status);
  }
  if (result.status === 200) return { ok: true };
  const creditError = result.status === 402 || /credit|quota|budget|insufficient/i.test(result.error ?? "");
  if (allowCreditRetry && creditError) return { ok: false };
  throw new RunError(result.error ?? "The download was refused.", result.status || 502);
}

function seriesPath(model: string, granularity: string, seriesKey: string): string {
  return `/query/timeseries/${encodeURIComponent(model)}/${granularity}/${encodeURIComponent(seriesKey)}`;
}

function absorb(body: unknown, into: Measurement) {
  const schema = schemaOf(body);
  for (const point of pointsOf(body)) {
    if (typeof point[0] === "number") {
      into.firstAt = into.firstAt == null ? point[0] : Math.min(into.firstAt, point[0]);
      into.lastAt = into.lastAt == null ? point[0] : Math.max(into.lastAt, point[0]);
    }
    schema.forEach((column, index) => {
      if (column.field === "time" || column.field === "id") return;
      const value = point[index];
      if (value == null) return;
      into.cells += 1;
      into.names.set(column.field, column.name);
      if (typeof value === "number" && Number.isFinite(value)) {
        into.sums.set(column.field, (into.sums.get(column.field) ?? 0) + value);
        into.lasts.set(column.field, value);
      }
    });
  }
}

function summarise(
  choice: SeriesChoice,
  rate: number,
  requests: RequestNote[],
  creditHeaders: Record<string, string>,
  measured: Measurement,
  stoppedEarly: boolean,
): RunSummary {
  const downloads = requests.filter((request) => request.step === "download" || request.step === "download-retry" || request.step === "top-up");
  const points = downloads.reduce((sum, request) => sum + request.points, 0);
  const credits = totalCredits(requests);
  const bytes = requests.reduce((sum, request) => sum + request.bytes, 0);
  const seriesBytes = downloads.reduce((sum, request) => sum + request.bytes, 0);
  const spanSeconds =
    measured.firstAt != null && measured.lastAt != null
      ? measured.lastAt - measured.firstAt + choice.stepSeconds
      : points * choice.stepSeconds;
  const early = stoppedEarly
    ? "The run stopped before the main download because the remaining budget was under one point. "
    : "";
  const fallback = choice.fellBack
    ? " The exchange series was empty, so this is BTC/USDT on Binance instead."
    : "";
  const balance = creditRemaining(creditHeaders);
  const balanceNote =
    balance == null
      ? "Blockworks does not send a balance on the response, so credits are the catalog price times the rows and points returned."
      : `A response header reported ${formatNumber(balance)} credits remaining after the run, and the download was sized from that.`;
  return {
    target: choice.target,
    entityName: choice.entity,
    model: choice.model,
    granularity: choice.granularity,
    seriesKey: choice.seriesKey,
    fellBack: choice.fellBack,
    ratePerPoint: rate,
    creditsEstimated: credits,
    dollarsEstimated: credits * CREDIT_USD,
    points,
    bytes,
    seriesBytes,
    cells: measured.cells,
    spanSeconds,
    firstAt: measured.firstAt,
    lastAt: measured.lastAt,
    headlines: headlinesFor(choice.model, measured),
    creditHeaders,
    requests,
    note: `${early}${balanceNote} Estimated spend is ${formatNumber(credits)} credits, ${formatUsd(credits * CREDIT_USD)}. The credit usage page in the Blockworks account is the charge that was recorded.${fallback}`,
  };
}

function headlinesFor(model: string, measured: Measurement): Headline[] {
  if (model === "exchanges") {
    return [sumLine(measured, "volume", "Volume", true), sumLine(measured, "trade-count", "Trades", false)].filter(
      (line): line is Headline => line != null,
    );
  }
  if (model === "bqen") {
    return [
      lastLine(measured, "close-price", "Last price", true),
      sumLine(measured, "volume", "Volume", true),
    ].filter((line): line is Headline => line != null);
  }
  return [
    sumLine(measured, "total-transactions", "Transactions", false),
    sumLine(measured, "transaction-fees-usd", "Transaction fees", true),
    lastLine(measured, "active-addresses", "Active addresses", false),
    lastLine(measured, "tvl-usd", "TVL", true),
  ].filter((line): line is Headline => line != null);
}

function sumLine(measured: Measurement, field: string, label: string, usd: boolean): Headline | null {
  const value = measured.sums.get(field);
  if (value == null) return null;
  return { label: measured.names.get(field) ?? label, value: usd ? money(value) : formatCompact(value) };
}

function lastLine(measured: Measurement, field: string, label: string, usd: boolean): Headline | null {
  const value = measured.lasts.get(field);
  if (value == null) return null;
  return { label: measured.names.get(field) ?? label, value: usd ? money(value) : formatNumber(value) };
}

function money(value: number): string {
  if (Math.abs(value) >= 10_000) return `$${formatCompact(value)}`;
  return formatUsd(value);
}

function totalCredits(requests: RequestNote[]): number {
  return requests.reduce((sum, request) => sum + request.credits, 0);
}

function blankMeasurement(): Measurement {
  return { cells: 0, firstAt: null, lastAt: null, sums: new Map(), lasts: new Map(), names: new Map() };
}
