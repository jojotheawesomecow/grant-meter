import { CREDIT_USD, creditsForUnits, pointsForBudget } from "./budget";

export type TargetId = "binance" | "ethereum";

export type TargetSpec = {
  id: TargetId;
  title: string;
  detail: string;
  model: string;
  granularity: string;
  stepSeconds: number;
  lookupModel: string;
  probePoints: number;
};

export type TargetPlan = TargetSpec & {
  ratePerPoint: number;
  lookupCredits: number;
  probeCredits: number;
  plannedPoints: number;
  plannedSpanSeconds: number;
  plannedCredits: number;
  plannedDollars: number;
  priceSource: "catalog" | "fallback";
};

export const TARGETS: Record<TargetId, TargetSpec> = {
  binance: {
    id: "binance",
    title: "Binance",
    detail: "The whole exchange: five-minute volume and trade count.",
    model: "exchanges",
    granularity: "5m",
    stepSeconds: 300,
    lookupModel: "markets",
    probePoints: 2,
  },
  ethereum: {
    id: "ethereum",
    title: "Ethereum mainnet",
    detail: "One-day chain metrics, from transactions and fees through TVL and stablecoins.",
    model: "blockchains",
    granularity: "1d",
    stepSeconds: 86_400,
    lookupModel: "blockchains",
    probePoints: 2,
  },
};

export function isTargetId(value: unknown): value is TargetId {
  return value === "binance" || value === "ethereum";
}

export function buildPlan(
  spec: TargetSpec,
  ratePerPoint: number,
  lookupRate: number,
  priceSource: "catalog" | "fallback",
): TargetPlan {
  const lookupCredits = creditsForUnits(1, lookupRate);
  const probeCredits = creditsForUnits(spec.probePoints, ratePerPoint);
  const plannedPoints = pointsForBudget(lookupCredits + probeCredits, ratePerPoint);
  const plannedCredits = lookupCredits + probeCredits + creditsForUnits(plannedPoints, ratePerPoint);
  return {
    ...spec,
    ratePerPoint,
    lookupCredits,
    probeCredits,
    plannedPoints,
    plannedSpanSeconds: plannedPoints * spec.stepSeconds,
    plannedCredits,
    plannedDollars: plannedCredits * CREDIT_USD,
    priceSource,
  };
}
