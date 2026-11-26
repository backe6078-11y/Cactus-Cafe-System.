export const STANDARD_OPERATING_HOURS = "8:00 AM – 7:00 PM";

export const DEFAULT_ORDERING_STATUS = Object.freeze({
  dineInEnabled: true,
  deliveryEnabled: true,
  takeoutEnabled: true,
  reservationsEnabled: true,
  closedMessage: "",
  operatingHours: STANDARD_OPERATING_HOURS,
});

export function normalizeOrderingStatus(settings = {}) {
  const normalized = { ...DEFAULT_ORDERING_STATUS };

  for (const key of [
    "dineInEnabled",
    "deliveryEnabled",
    "takeoutEnabled",
    "reservationsEnabled",
  ]) {
    if (settings[key] === undefined) continue;
    if (typeof settings[key] !== "boolean") {
      throw new Error(`The saved ${key} setting is invalid.`);
    }
    normalized[key] = settings[key];
  }

  if (settings.closedMessage !== undefined) {
    if (
      typeof settings.closedMessage !== "string"
      || settings.closedMessage.length > 150
    ) {
      throw new Error("The saved closed notice is invalid.");
    }
    normalized.closedMessage = settings.closedMessage.trim();
  }

  if (settings.operatingHours !== undefined) {
    if (
      typeof settings.operatingHours !== "string"
      || settings.operatingHours !== STANDARD_OPERATING_HOURS
    ) {
      throw new Error("The saved operating hours are invalid.");
    }
    normalized.operatingHours = settings.operatingHours;
  }

  return normalized;
}

export function getReservationDateString(value) {
  if (typeof value === "string") return value;
  if (value && typeof value.toDate === "function") {
    const date = value.toDate();
    return Number.isNaN(date.getTime())
      ? ""
      : date.toISOString().slice(0, 10);
  }
  return "";
}

export function getReservationDateTimestamp(dateString, Timestamp) {
  if (
    typeof dateString !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)
  ) {
    throw new TypeError("A valid reservation date is required.");
  }

  const date = new Date(`${dateString}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime())
    || date.toISOString().slice(0, 10) !== dateString
  ) {
    throw new TypeError("A valid reservation date is required.");
  }

  return Timestamp.fromDate(date);
}
