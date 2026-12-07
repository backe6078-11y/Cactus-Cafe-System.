const cleanOrderId = (value, { allowSpaces = false } = {}) => {
  if (typeof value !== "string") return null;

  const orderId = value.trim();
  if (
    !orderId
    || /[/\\]/.test(orderId)
    || Array.from(orderId).some((character) => {
      const codePoint = character.codePointAt(0);
      return codePoint < 32 || codePoint === 127;
    })
    || (!allowSpaces && /\s/.test(orderId))
  ) {
    return null;
  }
  return orderId;
};

const getOrderIdFromUrl = (value) => {
  let url;
  try {
    url = new URL(value, "https://cactus-cafe.invalid");
  } catch {
    return null;
  }

  const queryOrderId = cleanOrderId(
    url.searchParams.get("orderId"),
    { allowSpaces: true },
  );
  if (queryOrderId) return queryOrderId;

  const pathSegments = url.pathname.split("/").filter(Boolean);
  const myOrdersIndex = pathSegments.lastIndexOf("my-orders");
  if (myOrdersIndex < 0 || !pathSegments[myOrdersIndex + 1]) return null;

  try {
    return cleanOrderId(
      decodeURIComponent(pathSegments[myOrdersIndex + 1]),
      { allowSpaces: true },
    );
  } catch {
    return null;
  }
};

export function buildOrderQrValue(orderId) {
  const cleanId = cleanOrderId(String(orderId ?? ""), { allowSpaces: true });
  if (!cleanId) {
    throw new TypeError("A valid order ID is required to build its QR value.");
  }

  return `${window.location.origin}/my-orders?orderId=${encodeURIComponent(cleanId)}`;
}

export function parseOrderQrValue(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) return null;
  const value = rawText.trim();

  if (value.startsWith("{") || value.startsWith("[")) {
    try {
      const parsed = JSON.parse(value);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return null;
      }

      return cleanOrderId(parsed.orderId, { allowSpaces: true })
        || cleanOrderId(parsed.id, { allowSpaces: true });
    } catch {
      return null;
    }
  }

  if (
    /^[a-z][a-z\d+.-]*:\/\//i.test(value)
    || value.startsWith("/")
    || /(?:[?&])orderId=/i.test(value)
    || /(?:^|\/)my-orders\//.test(value)
  ) {
    return getOrderIdFromUrl(value);
  }

  return cleanOrderId(value);
}
