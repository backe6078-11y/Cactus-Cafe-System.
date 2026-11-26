import { getManilaDayState } from "./manilaDay.js";

export function isDeliveryAvailable(settings, date = new Date()) {
  if (settings?.deliveryEnabled === false) return false;

  return !(
    settings?.disableSundayDelivery === true
    && getManilaDayState(date).isSunday
  );
}
