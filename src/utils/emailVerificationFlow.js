const PENDING_RETURN_KEY = "cactus-cafe.pending-email-verification";
const SAFE_CUSTOMER_PATHS = new Set([
  "/menu",
  "/customer",
  "/checkout",
  "/my-orders",
  "/favorites",
  "/reservations",
  "/my-reservations",
  "/my-reviews",
]);

export function getSafeCustomerReturnTo(candidate) {
  if (
    typeof candidate !== "string"
    || !candidate.startsWith("/")
    || candidate.startsWith("//")
  ) {
    return "/menu";
  }

  try {
    const parsed = new URL(candidate, "https://cactus-cafe.invalid");
    if (
      parsed.origin !== "https://cactus-cafe.invalid"
      || !SAFE_CUSTOMER_PATHS.has(parsed.pathname)
    ) {
      return "/menu";
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/menu";
  }
}

export function savePendingEmailVerificationReturnTo(uid, returnTo) {
  if (typeof uid !== "string" || !uid) return;

  window.sessionStorage.setItem(
    PENDING_RETURN_KEY,
    JSON.stringify({
      uid,
      returnTo: getSafeCustomerReturnTo(returnTo),
    }),
  );
}

export function getPendingEmailVerificationReturnTo(uid, routeState) {
  const routeFlow = routeState?.emailVerification;
  if (
    typeof uid === "string"
    && routeFlow?.uid === uid
    && typeof routeFlow.returnTo === "string"
  ) {
    return getSafeCustomerReturnTo(routeFlow.returnTo);
  }

  if (typeof uid !== "string" || !uid) return "/menu";

  const storedValue = window.sessionStorage.getItem(PENDING_RETURN_KEY);
  if (!storedValue) return "/menu";

  let pending;
  try {
    pending = JSON.parse(storedValue);
  } catch {
    window.sessionStorage.removeItem(PENDING_RETURN_KEY);
    return "/menu";
  }

  if (pending?.uid !== uid) {
    window.sessionStorage.removeItem(PENDING_RETURN_KEY);
    return "/menu";
  }

  return getSafeCustomerReturnTo(pending.returnTo);
}

export function clearPendingEmailVerificationReturnTo() {
  window.sessionStorage.removeItem(PENDING_RETURN_KEY);
}
