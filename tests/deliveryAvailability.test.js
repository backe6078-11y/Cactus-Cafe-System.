import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isDeliveryAvailable } from "../src/utils/deliveryAvailability.js";

const manilaSunday = new Date("2024-05-26T04:00:00.000Z");
const manilaSaturday = new Date("2024-05-25T15:59:00.000Z");

describe("delivery availability", () => {
  it("disables Delivery on every day when deliveryEnabled is false", () => {
    const settings = {
      deliveryEnabled: false,
      disableSundayDelivery: false,
    };

    assert.equal(isDeliveryAvailable(settings, manilaSaturday), false);
    assert.equal(isDeliveryAvailable(settings, manilaSunday), false);
  });

  it("applies the existing Sunday schedule in Asia/Manila", () => {
    const settings = {
      deliveryEnabled: true,
      disableSundayDelivery: true,
    };

    assert.equal(isDeliveryAvailable(settings, manilaSaturday), true);
    assert.equal(isDeliveryAvailable(settings, manilaSunday), false);
  });

  it("defaults missing deliveryEnabled to enabled", () => {
    assert.equal(
      isDeliveryAvailable({ disableSundayDelivery: false }, manilaSunday),
      true,
    );
    assert.equal(isDeliveryAvailable({}, manilaSunday), true);
  });
});
