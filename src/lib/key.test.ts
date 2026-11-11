import assert from "node:assert/strict";
import test from "node:test";
import { keyFromText } from "./key.ts";

test("an empty assignment is not a key", () => {
  assert.equal(keyFromText("BLOCKWORKS_API_KEY=\n"), "");
});

test("the value after the equals sign is the key", () => {
  assert.equal(keyFromText("BLOCKWORKS_API_KEY=bw_live_123\n"), "bw_live_123");
});

test("a file that is only the key is accepted", () => {
  assert.equal(keyFromText("bw_live_123\n"), "bw_live_123");
});
