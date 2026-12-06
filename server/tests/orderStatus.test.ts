import { test } from "node:test";
import assert from "node:assert/strict";
import { isBackwardStatusTransition } from "../src/services/orderStatus.js";

test("older courier scans cannot regress the forward shipment journey", () => {
  assert.equal(isBackwardStatusTransition("pickup_initiated", "booked"), true);
  assert.equal(isBackwardStatusTransition("in_transit", "pickup_initiated"), true);
  assert.equal(isBackwardStatusTransition("pickup_initiated", "in_transit"), false);
});

test("terminal and RTO journeys cannot be reopened by stale scans", () => {
  assert.equal(isBackwardStatusTransition("delivered", "in_transit"), true);
  assert.equal(isBackwardStatusTransition("cancelled", "booked"), true);
  assert.equal(isBackwardStatusTransition("rto_in_transit", "rto_initiated"), true);
  assert.equal(isBackwardStatusTransition("rto_initiated", "rto_delivered"), false);
});
