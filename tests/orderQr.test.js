import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildOrderQrValue, parseOrderQrValue } from "../src/utils/orderQr.js";

describe("order QR values", () => {
  it("builds a customer order link with an encoded ID", () => {
    const previousWindow = globalThis.window;
    globalThis.window = { location: { origin: "https://cactus.example" } };

    try {
      assert.equal(
        buildOrderQrValue("order-123"),
        "https://cactus.example/my-orders?orderId=order-123",
      );
      assert.equal(
        buildOrderQrValue("order id"),
        "https://cactus.example/my-orders?orderId=order%20id",
      );
      assert.equal(
        parseOrderQrValue(buildOrderQrValue("order id")),
        "order id",
      );
    } finally {
      if (previousWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = previousWindow;
      }
    }
  });

  it("parses supported QR payload formats", () => {
    assert.equal(
      parseOrderQrValue(
        "https://cactus.example/my-orders?orderId=order-123",
      ),
      "order-123",
    );
    assert.equal(
      parseOrderQrValue("/my-orders/order-123"),
      "order-123",
    );
    assert.equal(
      parseOrderQrValue('{"orderId":"order-123"}'),
      "order-123",
    );
    assert.equal(parseOrderQrValue('{"id":"order-123"}'), "order-123");
    assert.equal(parseOrderQrValue("order-123"), "order-123");
  });

  it("returns null for empty, malformed, or unrecognized values", () => {
    assert.equal(parseOrderQrValue(""), null);
    assert.equal(parseOrderQrValue("   "), null);
    assert.equal(parseOrderQrValue('{"other":"value"}'), null);
    assert.equal(parseOrderQrValue("{malformed json"), null);
    assert.equal(parseOrderQrValue("https://cactus.example/menu"), null);
    assert.equal(parseOrderQrValue("order id with spaces"), null);
  });
});
