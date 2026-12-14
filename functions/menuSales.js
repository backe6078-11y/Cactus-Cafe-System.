const excludedOrderStatuses = new Set([
  "cancelled",
  "canceled",
  "rejected",
  "unreachable",
  "void",
]);

export const aggregateMenuItemOrderCounts = (orders) => {
  const itemOrderCounts = new Map();

  orders.forEach((order) => {
    const status = String(order.status || "").trim().toLowerCase();
    if (excludedOrderStatuses.has(status) || !Array.isArray(order.items)) return;

    order.items.forEach((item) => {
      const itemId = [item?.id, item?.itemId, item?.menuItemId]
        .find((candidate) => (
          typeof candidate === "string" && candidate.trim().length > 0
        ))
        ?.trim();
      if (!itemId) return;

      const requestedQuantity = Number(item.quantity);
      const quantity = Number.isSafeInteger(requestedQuantity)
        && requestedQuantity > 0
        ? requestedQuantity
        : 1;
      itemOrderCounts.set(
        itemId,
        (itemOrderCounts.get(itemId) || 0) + quantity
      );
    });
  });

  return Object.fromEntries(itemOrderCounts);
};
