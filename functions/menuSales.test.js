import assert from "node:assert/strict";
import test from "node:test";

import { aggregateMenuItemOrderCounts } from "./menuSales.js";

test("aggregates item quantities while excluding cancelled and rejected orders", () => {
  const counts = aggregateMenuItemOrderCounts([
    {
      status: "Completed",
      items: [
        { id: "latte", quantity: 2 },
        { itemId: "cake", quantity: 1 },
      ],
    },
    { status: "Pending", items: [{ menuItemId: "latte", quantity: 3 }] },
    { status: "Cancelled", items: [{ id: "latte", quantity: 7 }] },
    { status: "Rejected", items: [{ id: "cake", quantity: 4 }] },
  ]);

  assert.deepEqual(counts, { latte: 5, cake: 1 });
});

test("counts legacy items without a valid quantity as one", () => {
  const counts = aggregateMenuItemOrderCounts([
    { items: [{ id: "coffee" }, { id: "tea", quantity: 0 }] },
  ]);

  assert.deepEqual(counts, { coffee: 1, tea: 1 });
});
