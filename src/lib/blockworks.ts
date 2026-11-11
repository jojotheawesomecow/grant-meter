export type BwResult = {
  status: number;
  bytes: number;
  headers: Record<string, string>;
  body: unknown;
  error: string | null;
};

export type ModelPrice = {
  rate: number;
  intervals: string[];
};

const FALLBACK_TIMESERIES: Record<string, ModelPrice> = {
  exchanges: { rate: 5, intervals: ["5m", "1h", "1d", "1w"] },
  bqen: { rate: 5, intervals: ["5m", "1h", "1d", "1w"] },
  blockchains: { rate: 20, intervals: ["1d", "1w"] },
};

const FALLBACK_TABULAR: Record<string, number> = {
  markets: 5,
  blockchains: 2,
};

let catalogCache:
  | { at: number; timeseries: Map<string, ModelPrice>; tabular: Map<string, number> }
  | undefined;

export async function blockworksGet(
  path: string,
  params: Record<string, string>,
  key: string | null,
): Promise<BwResult> {
  const url = new URL(path, "https://api.blockworks.com");
  for (const [name, value] of Object.entries(params)) {
    if (value !== "") url.searchParams.set(name, value);
  }
  const headers: Record<string, string> = { accept: "application/json" };
  if (key) headers["X-Blockworks-API-Key"] = key;
  const response = await fetch(url, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    body = null;
  }
  const envelopeError =
    body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : null;
  return {
    status: response.status,
    bytes: Buffer.byteLength(text),
    headers: interestingHeaders(response.headers),
    body,
    error: envelopeError ?? (response.ok ? null : `HTTP ${response.status}`),
  };
}

export function interestingHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    const credit = /credit|quota|billed|consumption|balance/i.test(key) && !/ratelimit/i.test(key);
    if (credit || /^x-ratelimit-/i.test(key) || /^retry-after$/i.test(key)) out[key] = value;
  });
  return out;
}

export function creditRemaining(headers: Record<string, string>): number | null {
  for (const [key, value] of Object.entries(headers)) {
    if (/ratelimit/i.test(key)) continue;
    if (!/credit|quota|balance/i.test(key) || !/remain|left|available/i.test(key)) continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export async function loadPrices(): Promise<{
  source: "catalog" | "fallback";
  timeseries: Map<string, ModelPrice>;
  tabular: Map<string, number>;
}> {
  if (catalogCache && Date.now() - catalogCache.at < 10 * 60 * 1000) {
    return { source: "catalog", timeseries: catalogCache.timeseries, tabular: catalogCache.tabular };
  }
  try {
    const [timeseriesResult, tabularResult] = await Promise.all([
      blockworksGet("/query/timeseries/catalog", { publicOnly: "true" }, null),
      blockworksGet("/query/tabular/catalog", { publicOnly: "true" }, null),
    ]);
    const timeseries = parseTimeseries(timeseriesResult.body);
    const tabular = parseTabular(tabularResult.body);
    if (timeseries.size === 0 || tabular.size === 0) throw new Error("catalog empty");
    catalogCache = { at: Date.now(), timeseries, tabular };
    return { source: "catalog", timeseries, tabular };
  } catch {
    return {
      source: "fallback",
      timeseries: new Map(Object.entries(FALLBACK_TIMESERIES)),
      tabular: new Map(Object.entries(FALLBACK_TABULAR)),
    };
  }
}

function parseTimeseries(body: unknown): Map<string, ModelPrice> {
  const models = modelsOf(body);
  const out = new Map<string, ModelPrice>();
  for (const model of models) {
    const slug = stringField(model, "slug");
    const rate = rateOf(model);
    const intervals = Array.isArray(model.intervals)
      ? model.intervals.filter((item): item is string => typeof item === "string")
      : [];
    if (slug && rate != null) out.set(slug, { rate, intervals });
  }
  return out;
}

function parseTabular(body: unknown): Map<string, number> {
  const models = modelsOf(body);
  const out = new Map<string, number>();
  for (const model of models) {
    const slug = stringField(model, "slug");
    const rate = rateOf(model);
    if (slug && rate != null) out.set(slug, rate);
  }
  return out;
}

function modelsOf(body: unknown): Record<string, unknown>[] {
  if (!body || typeof body !== "object" || !("data" in body)) return [];
  const data = body.data;
  const models =
    data && typeof data === "object" && "models" in data
      ? data.models
      : Array.isArray(data)
        ? data
        : null;
  if (!Array.isArray(models)) return [];
  return models.filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
}

function rateOf(model: Record<string, unknown>): number | null {
  const access = model.access;
  if (!access || typeof access !== "object" || !("consumptionPricing" in access)) return null;
  const pricing = access.consumptionPricing;
  if (!pricing || typeof pricing !== "object" || !("ratePerCostKey" in pricing)) return null;
  const rate = pricing.ratePerCostKey;
  return typeof rate === "number" && rate > 0 ? rate : null;
}

function stringField(model: Record<string, unknown>, key: string): string | null {
  const value = model[key];
  return typeof value === "string" && value !== "" ? value : null;
}

export function dataObject(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || !("data" in body)) return null;
  const data = body.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  return data as Record<string, unknown>;
}

export function pointsOf(body: unknown): unknown[][] {
  const data = dataObject(body);
  const points = data?.points;
  if (!Array.isArray(points)) return [];
  return points.filter((point): point is unknown[] => Array.isArray(point));
}

export type PointColumn = { field: string; name: string };

export function schemaOf(body: unknown): PointColumn[] {
  const data = dataObject(body);
  const schema = data?.point_schema;
  if (!Array.isArray(schema)) return [];
  return schema.flatMap((column) => {
    if (!column || typeof column !== "object") return [];
    const field = "field" in column && typeof column.field === "string" ? column.field : "";
    const name = "name" in column && typeof column.name === "string" ? column.name : field;
    return field ? [{ field, name }] : [];
  });
}

export function entityName(body: unknown): string | null {
  const data = dataObject(body);
  const entity = data?.entity;
  if (!entity || typeof entity !== "object" || !("name" in entity)) return null;
  return typeof entity.name === "string" && entity.name !== "" ? entity.name : null;
}
