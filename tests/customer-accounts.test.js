import assert from "node:assert/strict";
import test from "node:test";

import { deduplicateCustomerAccounts } from "../src/utils/customerAccounts.js";
import { normalizeEmailAddress } from "../src/utils/email.js";

test("normalizes email addresses for account identity", () => {
  assert.equal(normalizeEmailAddress("  Person@Example.COM "), "person@example.com");
  assert.equal(normalizeEmailAddress(null), "");
});

test("deduplicates case-insensitive email records and preserves complete profile data", () => {
  const accounts = deduplicateCustomerAccounts([
    {
      id: "uid-canonical",
      uid: "uid-canonical",
      email: " Person@Example.com ",
      name: "Person Example",
      phoneNumber: "09171234567",
      deliveryAddress: { barangay: "San Jose" },
      createdAt: new Date("2024-01-01T00:00:00.000Z"),
    },
    {
      id: "legacy-email-doc",
      email: "person@example.com",
      firstName: "Person",
      lastName: "Example",
      deliveryAddress: { municipalityCity: "Quezon City" },
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
    },
  ]);

  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].id, "uid-canonical");
  assert.equal(accounts[0].email, "person@example.com");
  assert.equal(accounts[0].phoneNumber, "09171234567");
  assert.deepEqual(accounts[0].deliveryAddress, {
    barangay: "San Jose",
    municipalityCity: "Quezon City",
  });
});

test("prefers the more complete profile when duplicate emails have no canonical uid", () => {
  const accounts = deduplicateCustomerAccounts([
    {
      id: "profile-old",
      email: "shared@example.com",
      name: "Shared Customer",
      phone: "09171234567",
      createdAt: new Date("2024-01-01T00:00:00.000Z"),
    },
    {
      id: "profile-new",
      email: " SHARED@example.com ",
      name: "Shared Customer",
      createdAt: new Date("2025-01-01T00:00:00.000Z"),
    },
  ]);

  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].id, "profile-old");
  assert.equal(accounts[0].phone, "09171234567");
});

test("deduplicates records linked by uid even when emails differ", () => {
  const accounts = deduplicateCustomerAccounts([
    {
      id: "uid-1",
      uid: "uid-1",
      email: "old@example.com",
      name: "Example Customer",
    },
    {
      id: "duplicate-profile",
      uid: "uid-1",
      email: "new@example.com",
      phone: "09171234567",
    },
  ]);

  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].id, "uid-1");
  assert.equal(accounts[0].email, "old@example.com");
  assert.equal(accounts[0].phone, "09171234567");
});
