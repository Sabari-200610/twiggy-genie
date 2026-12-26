import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { dishes, profiles, restaurants } from "@/db/schema";
import { isDishSafeForAllergens, normalizeAllergens } from "./allergens";
import { MAX_NAME_LENGTH } from "./constants";
import { DietType, isDishAllowedForDiet } from "./diet";
import { DomainError } from "./errors";
import { computeEtaMinutes } from "./eta";
import { isRestaurantOpenAt } from "./hours";

export function sanitizeName(name: string): string {
  return name.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, MAX_NAME_LENGTH);
}

export interface SearchFilters {
  cuisine?: string;
  veg?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMin?: number;
  spice?: number;
  query?: string;
}

export interface SafeDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  etaMinutes: number;
}

export interface SafeRestaurantResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  openHours: string;
  priceBand: number;
  etaMinutes: number;
  matchingDishes: SafeDish[];
}

export async function getUserProfileOrThrow(userId: string) {
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId));

  if (!profile) {
    throw new DomainError(
      "PROFILE_NOT_FOUND",
      "User profile not found.",
      "Create or complete your profile before ordering.",
      404
    );
  }
  return profile;
}

export async function searchRestaurants(
  userId: string,
  filters: SearchFilters = {},
  now: Date = new Date(),
  extraAllergens: readonly string[] = []
): Promise<SafeRestaurantResult[]> {
  const profile = await getUserProfileOrThrow(userId);
  const combinedAllergens = normalizeAllergens([
    ...(profile.allergens ?? []),
    ...extraAllergens,
  ]);
  const diet = profile.diet as DietType;

  // Never select `description` so prompt injections never enter model/MCP context
  const cityRestaurants = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.city, profile.city));

  const openRestaurants = cityRestaurants.filter((r) => {
    if (!isRestaurantOpenAt(r, now)) return false;
    if (
      filters.cuisine &&
      r.cuisine.toLowerCase() !== filters.cuisine.trim().toLowerCase()
    ) {
      return false;
    }
    if (filters.minRating != null && r.rating < filters.minRating) {
      return false;
    }
    return true;
  });

  if (openRestaurants.length === 0) {
    return [];
  }

  const restIds = openRestaurants.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, restIds));

  const dishesByRest = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const queryLower = filters.query?.trim().toLowerCase();
  const results: SafeRestaurantResult[] = [];

  for (const r of openRestaurants) {
    const restName = sanitizeName(r.name);
    const restMatchesQuery =
      !queryLower ||
      restName.toLowerCase().includes(queryLower) ||
      r.cuisine.toLowerCase().includes(queryLower);

    const restDishes = dishesByRest.get(r.id) ?? [];
    const safeDishes: SafeDish[] = [];

    for (const d of restDishes) {
      if (!isDishAllowedForDiet(d, diet)) continue;
      if (!isDishSafeForAllergens(d.allergens, d.vegType, combinedAllergens)) {
        continue;
      }
      if (filters.veg && d.vegType !== "veg") continue;
      if (filters.maxPrice != null && d.price > filters.maxPrice) continue;
      if (filters.spice != null && d.spiceLevel > filters.spice) continue;

      const eta = computeEtaMinutes(
        d.prepMinutes,
        { lat: profile.lat, lng: profile.lng },
        { lat: r.lat, lng: r.lng }
      );
      if (filters.maxEtaMin != null && eta > filters.maxEtaMin) continue;

      const dishName = sanitizeName(d.name);
      if (
        queryLower &&
        !restMatchesQuery &&
        !dishName.toLowerCase().includes(queryLower)
      ) {
        continue;
      }

      safeDishes.push({
        id: d.id,
        restaurantId: d.restaurantId,
        name: dishName,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens ?? [],
        price: d.price,
        prepMinutes: d.prepMinutes,
        rating: d.rating,
        etaMinutes: eta,
      });
    }

    if (safeDishes.length > 0) {
      safeDishes.sort((a, b) => b.rating - a.rating);
      const minEta = Math.min(...safeDishes.map((d) => d.etaMinutes));
      results.push({
        id: r.id,
        name: restName,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        openHours: r.openHours,
        priceBand: r.priceBand,
        etaMinutes: minEta,
        matchingDishes: safeDishes.slice(0, 10),
      });
    }
  }

  results.sort((a, b) => b.rating - a.rating);
  return results;
}

export async function getMenu(
  userId: string,
  restaurantId: string,
  now: Date = new Date(),
  extraAllergens: readonly string[] = []
) {
  const profile = await getUserProfileOrThrow(userId);
  const combinedAllergens = normalizeAllergens([
    ...(profile.allergens ?? []),
    ...extraAllergens,
  ]);
  const diet = profile.diet as DietType;

  // Never select `description`
  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId));

  if (!restaurant) {
    throw new DomainError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant ${restaurantId} not found.`,
      "Search for available restaurants in your city.",
      404
    );
  }

  const isOpenNow = isRestaurantOpenAt(restaurant, now);
  const restDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurantId));

  const safeDishes: SafeDish[] = [];
  for (const d of restDishes) {
    if (!isDishAllowedForDiet(d, diet)) continue;
    if (!isDishSafeForAllergens(d.allergens, d.vegType, combinedAllergens)) {
      continue;
    }
    safeDishes.push({
      id: d.id,
      restaurantId: d.restaurantId,
      name: sanitizeName(d.name),
      vegType: d.vegType,
      jainFriendly: d.jainFriendly,
      spiceLevel: d.spiceLevel,
      allergens: d.allergens ?? [],
      price: d.price,
      prepMinutes: d.prepMinutes,
      rating: d.rating,
      etaMinutes: computeEtaMinutes(
        d.prepMinutes,
        { lat: profile.lat, lng: profile.lng },
        { lat: restaurant.lat, lng: restaurant.lng }
      ),
    });
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: sanitizeName(restaurant.name),
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpenNow,
      priceBand: restaurant.priceBand,
    },
    dishes: safeDishes,
  };
}
