// Minimal Jest-style expect() on top of node:assert, so the suite reads like Jest
// but runs on Node's built-in test runner (the MongoDB 7 driver does not work inside Jest's VM sandbox).
const assert = require("node:assert/strict");
module.exports = function expect(actual) {
  const m = {
    toBe: (v) => assert.strictEqual(actual, v),
    toEqual: (v) => assert.deepStrictEqual(actual, v),
    toMatch: (re) => assert.match(String(actual), re),
    toBeGreaterThan: (v) => assert.ok(actual > v, `${actual} > ${v}`),
    toBeLessThanOrEqual: (v) => assert.ok(actual <= v, `${actual} <= ${v}`),
  };
  m.not = {
    toBe: (v) => assert.notStrictEqual(actual, v),
    toMatch: (re) => assert.doesNotMatch(String(actual), re),
  };
  return m;
};
