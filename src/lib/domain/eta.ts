import { TRAVEL_SPEED_KM_PER_HOUR } from "./constants";

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function computeEtaMinutes(
  prepMinutes: number,
  userLoc: { lat: number; lng: number },
  restLoc: { lat: number; lng: number }
): number {
  const distKm = haversineKm(userLoc.lat, userLoc.lng, restLoc.lat, restLoc.lng);
  const travelMinutes = Math.ceil((distKm / TRAVEL_SPEED_KM_PER_HOUR) * 60);
  return prepMinutes + travelMinutes;
}
