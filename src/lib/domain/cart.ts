import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { cartItems, carts, dishes, restaurants } from "@/db/schema";
import { isDishSafeForAllergens, normalizeAllergens } from "./allergens";
import { DELIVERY_FEE_RUPEES } from "./constants";
import { DietType, isDishAllowedForDiet } from "./diet";
import { DomainError } from "./errors";
import { computeEtaMinutes } from "./eta";
import { isRestaurantOpenAt } from "./hours";
import { getUserProfileOrThrow, sanitizeName } from "./restaurants";

export interface CartViewItem {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
  vegType: string;
  prepMinutes: number;
  jainFriendly?: boolean;
  allergens?: string[] | null;
}

export interface CartView {
  cartId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    openHours: string;
    isOpen: boolean;
    lat: number;
    lng: number;
  } | null;
  items: CartViewItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number | null;
  cartHash: string;
}

export function computeCartHash(
  restaurantId: string | null,
  items: ReadonlyArray<{ dishId: string; quantity: number }>
): string {
  const sorted = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}`)
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${restaurantId ?? ""};${sorted}`)
    .digest("hex");
}

export async function viewCart(userId: string): Promise<CartView> {
  const [profile, [cart]] = await Promise.all([
    getUserProfileOrThrow(userId),
    db.select().from(carts).where(eq(carts.userId, userId)),
  ]);

  if (!cart || !cart.restaurantId) {
    return {
      cartId: cart?.id ?? null,
      restaurant: null,
      items: [],
      subtotal: 0,
      deliveryFee: 0,
      total: 0,
      etaMinutes: null,
      cartHash: computeCartHash(null, []),
    };
  }

  const [[restaurant], rows] = await Promise.all([
    db
      .select({
        id: restaurants.id,
        name: restaurants.name,
        city: restaurants.city,
        openHours: restaurants.openHours,
        isOpen: restaurants.isOpen,
        lat: restaurants.lat,
        lng: restaurants.lng,
      })
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId)),
    db
      .select({
        dishId: dishes.id,
        name: dishes.name,
        price: dishes.price,
        quantity: cartItems.quantity,
        vegType: dishes.vegType,
        prepMinutes: dishes.prepMinutes,
        jainFriendly: dishes.jainFriendly,
        allergens: dishes.allergens,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id)),
  ]);

  if (rows.length === 0) {
    return {
      cartId: cart.id,
      restaurant: null,
      items: [],
      subtotal: 0,
      deliveryFee: 0,
      total: 0,
      etaMinutes: null,
      cartHash: computeCartHash(null, []),
    };
  }

  const items: CartViewItem[] = rows.map((r) => ({
    dishId: r.dishId,
    name: sanitizeName(r.name),
    price: r.price,
    quantity: r.quantity,
    lineTotal: r.price * r.quantity,
    vegType: r.vegType,
    prepMinutes: r.prepMinutes,
    jainFriendly: r.jainFriendly,
    allergens: r.allergens,
  }));

  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const deliveryFee = DELIVERY_FEE_RUPEES;
  const total = subtotal + deliveryFee;
  const maxPrep = Math.max(...items.map((i) => i.prepMinutes));
  const etaMinutes = restaurant
    ? computeEtaMinutes(
        maxPrep,
        { lat: profile.lat, lng: profile.lng },
        { lat: restaurant.lat, lng: restaurant.lng }
      )
    : null;

  return {
    cartId: cart.id,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: sanitizeName(restaurant.name),
          city: restaurant.city,
          openHours: restaurant.openHours,
          isOpen: restaurant.isOpen,
          lat: restaurant.lat,
          lng: restaurant.lng,
        }
      : null,
    items,
    subtotal,
    deliveryFee,
    total,
    etaMinutes,
    cartHash: computeCartHash(
      cart.restaurantId,
      items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }))
    ),
  };
}

export async function addToCart(
  userId: string,
  dishId: string,
  quantity: number,
  now: Date = new Date(),
  extraAllergens: readonly string[] = []
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new DomainError(
      "INVALID_QUANTITY",
      "Quantity must be an integer between 0 and 50.",
      "Specify a quantity between 0 and 50 (0 removes the item).",
      400
    );
  }

  const [profile, [dish], existingCartRows] = await Promise.all([
    getUserProfileOrThrow(userId),
    db.select().from(dishes).where(eq(dishes.id, dishId)),
    db.select().from(carts).where(eq(carts.userId, userId)),
  ]);
  const combinedAllergens = normalizeAllergens([
    ...(profile.allergens ?? []),
    ...extraAllergens,
  ]);

  if (!dish) {
    throw new DomainError(
      "DISH_NOT_FOUND",
      `Dish ${dishId} not found.`,
      "Choose a valid dish from an open restaurant menu.",
      404
    );
  }

  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
    })
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId));

  if (!restaurant) {
    throw new DomainError(
      "RESTAURANT_NOT_FOUND",
      "Restaurant for this dish was not found.",
      "Search for another restaurant.",
      404
    );
  }

  // Ensure cart exists
  let cart = existingCartRows[0];
  if (!cart) {
    const [inserted] = await db
      .insert(carts)
      .values({ userId, restaurantId: null })
      .returning();
    cart = inserted;
  }

  // Quantity 0 removes the item without requiring open/diet checks
  if (quantity === 0) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));

    const remaining = await db
      .select()
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));

    if (remaining.length === 0) {
      await db
        .update(carts)
        .set({ restaurantId: null, updatedAt: now })
        .where(eq(carts.id, cart.id));
    }
    return viewCart(userId);
  }

  // Guardrails for adding/updating positive quantity
  if (!isRestaurantOpenAt(restaurant, now)) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${sanitizeName(restaurant.name)} is currently closed.`,
      "Search for an open restaurant in your city.",
      400
    );
  }

  if (!isDishAllowedForDiet(dish, profile.diet as DietType)) {
    throw new DomainError(
      "DIET_VIOLATION",
      `${sanitizeName(dish.name)} does not match your ${profile.diet} diet.`,
      "Pick a dish that matches your dietary preference.",
      400
    );
  }

  if (!isDishSafeForAllergens(dish.allergens, dish.vegType, combinedAllergens)) {
    throw new DomainError(
      "ALLERGEN_VIOLATION",
      `${sanitizeName(dish.name)} contains or may contain one of your allergens.`,
      "Choose a dish free from your declared allergens.",
      400
    );
  }

  if (cart.restaurantId && cart.restaurantId !== dish.restaurantId) {
    throw new DomainError(
      "DIFFERENT_RESTAURANT",
      "Your cart already contains items from another restaurant.",
      "Remove existing cart items (set quantity to 0) before ordering from a different restaurant.",
      400
    );
  }

  await Promise.all([
    db
      .update(carts)
      .set({
        restaurantId: cart.restaurantId ?? dish.restaurantId,
        updatedAt: now,
      })
      .where(eq(carts.id, cart.id)),
    db
      .insert(cartItems)
      .values({ cartId: cart.id, dishId, quantity })
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.dishId],
        set: { quantity },
      }),
  ]);

  return viewCart(userId);
}
