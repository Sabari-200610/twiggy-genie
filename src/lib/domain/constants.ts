export const DELIVERY_FEE_RUPEES = 40;
export const TRAVEL_SPEED_KM_PER_HOUR = 24; // 0.4 km/min
export const HIGH_VALUE_THRESHOLD_RUPEES = 2000;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const HIGH_VALUE_ACK_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_NAME_LENGTH = 80;

export const CITY_CENTROIDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871 },
  Chennai: { lat: 13.06893, lng: 80.27467 },
  Delhi: { lat: 28.62248, lng: 77.21457 },
  Hyderabad: { lat: 17.38923, lng: 78.48036 },
  Mumbai: { lat: 19.05897, lng: 72.87822 },
  Pune: { lat: 18.51159, lng: 73.87447 },
};

export const ORDER_STATUS_PROGRESSION = [
  { status: "PLACED", minElapsedMs: 0 },
  { status: "ACCEPTED", minElapsedMs: 30 * 1000 },
  { status: "PREPARING", minElapsedMs: 90 * 1000 },
  { status: "OUT_FOR_DELIVERY", minElapsedMs: 180 * 1000 },
  { status: "DELIVERED", minElapsedMs: 300 * 1000 },
] as const;

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";
