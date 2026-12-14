import { httpsCallable } from "firebase/functions";

import { functions } from "./firebase";

export const fetchMenuItemOrderCounts = async () => {
  const getMenuItemOrderCounts = httpsCallable(
    functions,
    "getMenuItemOrderCounts"
  );
  const response = await getMenuItemOrderCounts();
  const itemOrderCounts = response.data?.itemOrderCounts;

  if (
    !itemOrderCounts
    || typeof itemOrderCounts !== "object"
    || Array.isArray(itemOrderCounts)
  ) {
    throw new Error("The menu sales ranking response is invalid.");
  }

  return Object.fromEntries(
    Object.entries(itemOrderCounts).filter(([itemId, count]) => (
      itemId.length > 0
      && typeof count === "number"
      && Number.isSafeInteger(count)
      && count >= 0
    ))
  );
};
