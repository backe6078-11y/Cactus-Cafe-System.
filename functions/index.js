import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/v2/https";

import { aggregateMenuItemOrderCounts } from "./menuSales.js";

initializeApp();

const db = getFirestore();
const menuOrderCountsCacheDurationMs = 30_000;
let cachedItemOrderCounts = null;
let cacheExpiresAt = 0;

export const getMenuItemOrderCounts = onCall(
  { region: "asia-southeast1", maxInstances: 5 },
  async () => {
    if (cachedItemOrderCounts && Date.now() < cacheExpiresAt) {
      return { itemOrderCounts: cachedItemOrderCounts };
    }

    const ordersSnapshot = await db.collection("orders").get();
    cachedItemOrderCounts = aggregateMenuItemOrderCounts(
      ordersSnapshot.docs.map((orderDocument) => orderDocument.data())
    );
    cacheExpiresAt = Date.now() + menuOrderCountsCacheDurationMs;

    return { itemOrderCounts: cachedItemOrderCounts };
  }
);
