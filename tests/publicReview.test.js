import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { toPublicReview } from "../src/utils/publicReview.js";

describe("public review projection", () => {
  it("restores valid feedback without exposing customer identifiers", () => {
    const createdAt = { toDate: () => new Date("2026-01-01T00:00:00.000Z") };
    const publicReview = toPublicReview({
      customerId: "private-customer-id",
      customerEmail: "customer@example.com",
      customerName: "Taylor Customer",
      rating: 5,
      comment: "Wonderful coffee.",
      createdAt,
      photoURL: "https://example.com/avatar.png",
      status: "Hidden",
    });

    assert.deepEqual(publicReview, {
      rating: 5,
      comment: "Wonderful coffee.",
      createdAt,
      displayName: "Tayl****",
      photoURL: "https://example.com/avatar.png",
    });
  });

  it("does not publish malformed review content", () => {
    assert.equal(
      toPublicReview({
        rating: 6,
        comment: "Invalid rating.",
        createdAt: { toDate: () => new Date() },
      }),
      null,
    );
    assert.equal(
      toPublicReview({
        rating: 5,
        comment: "No timestamp.",
      }),
      null,
    );
  });
});
