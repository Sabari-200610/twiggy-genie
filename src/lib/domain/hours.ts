function parseMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.trim().split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    return -1;
  }
  return h * 60 + m;
}

export function getKolkataMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return (hour % 24) * 60 + minute;
}

/**
 * Checks whether a restaurant is open at `now` (Asia/Kolkata time).
 * Supports hours that cross midnight (e.g. "18:00-02:00").
 */
export function isRestaurantOpenAt(
  restaurant: { isOpen: boolean; openHours: string },
  now: Date = new Date()
): boolean {
  if (!restaurant.isOpen) {
    return false;
  }
  const [openStr, closeStr] = restaurant.openHours.split("-");
  if (!openStr || !closeStr) {
    return false;
  }
  const openMin = parseMinutes(openStr);
  const closeMin = parseMinutes(closeStr);
  if (openMin < 0 || closeMin < 0) {
    return false;
  }

  const currentMin = getKolkataMinutes(now);

  if (openMin < closeMin) {
    return currentMin >= openMin && currentMin < closeMin;
  }
  if (openMin > closeMin) {
    // Crosses midnight (e.g. 18:00-02:00)
    return currentMin >= openMin || currentMin < closeMin;
  }
  return true;
}
