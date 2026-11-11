import assert from "node:assert/strict";
import test from "node:test";
import { pointsForBudget, pointsFromRemaining, windowForPoints } from "./budget.ts";

test("Binance plan stays under the grant at 5 credits a point", () => {
  const points = pointsForBudget(15, 5);
  assert.equal(points, 1977);
  assert.ok(15 + points * 5 <= 9900);
});

test("Ethereum plan stays under the grant at 20 credits a point", () => {
  const points = pointsForBudget(42, 20);
  assert.equal(points, 492);
  assert.ok(42 + points * 20 <= 9900);
});

test("no points when the rate is missing or the budget is spent", () => {
  assert.equal(pointsForBudget(0, 0), 0);
  assert.equal(pointsForBudget(9900, 5), 0);
  assert.equal(pointsForBudget(0, 20_000), 0);
});

test("a reported balance can only shrink the plan", () => {
  assert.equal(pointsFromRemaining(500, 5, 1977), 80);
  assert.equal(pointsFromRemaining(50_000, 5, 1977), 1977);
  assert.equal(pointsFromRemaining(100, 5, 1977), 0);
});

test("windows are aligned and half-open", () => {
  const step = 300;
  const now = 1_700_000_100;
  const window = windowForPoints(4, step, now);
  assert.equal(window.end % step, 0);
  assert.equal(window.end - window.start, 4 * step);
  assert.ok(window.end <= now);
});
