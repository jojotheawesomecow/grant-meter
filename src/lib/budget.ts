export const GRANT_CREDITS = 10_000;
export const TARGET_CREDITS = 9_900;
export const MAX_POINTS_PER_REQUEST = 8_900;
export const CREDIT_USD = 0.01;
export const HEADER_SLACK_CREDITS = 100;

export function creditsForUnits(units: number, rate: number): number {
  if (!Number.isFinite(units) || !Number.isFinite(rate) || units <= 0 || rate <= 0) return 0;
  return Math.round(units) * rate;
}

export function pointsForBudget(spent: number, rate: number): number {
  if (!Number.isFinite(spent) || !Number.isFinite(rate) || rate <= 0) return 0;
  const room = TARGET_CREDITS - spent;
  if (room < rate) return 0;
  return Math.min(MAX_POINTS_PER_REQUEST, Math.floor(room / rate));
}

export function pointsFromRemaining(remaining: number, rate: number, planned: number): number {
  if (!Number.isFinite(remaining) || remaining <= HEADER_SLACK_CREDITS || rate <= 0) return 0;
  const fromHeader = Math.floor((remaining - HEADER_SLACK_CREDITS) / rate);
  return Math.max(0, Math.min(planned, fromHeader, MAX_POINTS_PER_REQUEST));
}

export function windowForPoints(
  points: number,
  stepSeconds: number,
  nowSeconds: number,
): { start: number; end: number } {
  const safePoints = Math.max(0, Math.floor(points));
  const end = nowSeconds - (nowSeconds % stepSeconds);
  return { start: end - safePoints * stepSeconds, end };
}
