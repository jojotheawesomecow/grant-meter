import { loadPrices } from "./blockworks";
import { GRANT_CREDITS, TARGET_CREDITS } from "./budget";
import { buildPlan, TARGETS, type TargetPlan } from "./targets";

const FALLBACK_RATES: Record<string, number> = {
  exchanges: 5,
  bqen: 5,
  blockchains: 20,
  markets: 5,
};

export async function currentPlans(): Promise<{
  source: "catalog" | "fallback";
  grantCredits: number;
  targetCredits: number;
  targets: TargetPlan[];
}> {
  const prices = await loadPrices();
  const targets = Object.values(TARGETS).map((spec) => {
    const rate = prices.timeseries.get(spec.model)?.rate ?? FALLBACK_RATES[spec.model] ?? 0;
    const lookup = prices.tabular.get(spec.lookupModel) ?? FALLBACK_RATES[spec.lookupModel] ?? 0;
    return buildPlan(spec, rate, lookup, prices.source);
  });
  return {
    source: prices.source,
    grantCredits: GRANT_CREDITS,
    targetCredits: TARGET_CREDITS,
    targets,
  };
}
