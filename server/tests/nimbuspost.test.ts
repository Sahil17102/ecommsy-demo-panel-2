import { test } from "node:test";
import assert from "node:assert/strict";
import { hasNimbusPostRate } from "../src/services/providers/NimbusPostProvider.js";

test("NimbusPost exposes only couriers with a positive live rate", () => {
  assert.equal(hasNimbusPostRate({ total_charges: 72, freight_charges: 72 }), true);
  assert.equal(hasNimbusPostRate({ total_charges: "60", freight_charges: "0" }), true);
  assert.equal(hasNimbusPostRate({ total_charges: 0, freight_charges: 58 }), true);
  assert.equal(hasNimbusPostRate({ total_charges: 0, freight_charges: 0 }), false);
  assert.equal(hasNimbusPostRate({ total_charges: "", freight_charges: null }), false);
  assert.equal(hasNimbusPostRate({}), false);
});
