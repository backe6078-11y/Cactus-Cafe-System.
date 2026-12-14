import assert from "node:assert/strict";
import test from "node:test";

import {
  getOrderFulfillmentType,
  getOrderQrInstruction,
  getOrderTypeLabel,
} from "../src/utils/orderQr.js";

test("order QR instructions use normalized fulfillment types", () => {
  assert.equal(getOrderQrInstruction("DELIVERY"), "Present this QR to your rider at delivery drop-off.");
  assert.equal(getOrderQrInstruction("take_out"), "Present this QR to café staff at pickup counter.");
  assert.equal(getOrderQrInstruction("takeout"), "Present this QR to café staff at pickup counter.");
  assert.equal(getOrderQrInstruction("dine_in"), "Present this QR to café staff at the counter or table.");
  assert.equal(getOrderQrInstruction("dinein"), "Present this QR to café staff at the counter or table.");
});

test("order QR metadata falls back through fulfillment fields and defaults safely", () => {
  assert.equal(
    getOrderFulfillmentType({ orderType: "unknown", fulfillmentType: "take_out" }),
    "takeout",
  );
  assert.equal(getOrderTypeLabel({ order_type: "dine_in" }), "Dine-In");
  assert.equal(getOrderQrInstruction("unrecognized"), "Present this QR to your rider at delivery drop-off.");
});
