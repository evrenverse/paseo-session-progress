import { test } from "node:test";
import assert from "node:assert/strict";
import { faint } from "../client/tint.ts";

test("faint adds an alpha to a hex colour", () => {
  assert.equal(faint("#34c47c", 0.12), "#34c47c1f");
  assert.equal(faint("#ABC", 0.5), "#aabbcc80");
});

test("faint gives null for colours it cannot tint", () => {
  assert.equal(faint("rgb(1, 2, 3)", 0.1), null);
  assert.equal(faint("#34c47c80", 0.1), null);
});
