import crypto from "node:crypto";
import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  carts,
  confirmations,
  dishes,
  highValueAcks,
  orderEvents,
  orderItems,
  orders,
  restaurants,
} from "@/db/schema";
import { isDishSafeForAllergens, normalizeAllergens } from "./allergens";
import { computeCartHash, viewCart } from "./cart";
import {
  CONFIRMATION_TTL_MS,
  DELIVERY_FEE_RUPEES,
  HIGH_VALUE_ACK_TTL_MS,
  HIGH_VALUE_THRESHOLD_RUPEES,
  ORDER_STATUS_PROGRESSION,
  OrderStatus,
} from "./constants";
import { DietType, isDishAllowedForDiet } from "./diet";
import { DomainError } from "./errors";
import { computeEtaMinutes } from "./eta";
import { isRestaurantOpenAt } from "./hours";
import { getUserProfileOrThrow, sanitizeName } from "./restaurants";

export interface PreviewOrderResult {
  requiresHighValueAck: boolean;
  highValueAckToken: string | null;
  warning: string | null;
  confirmationId: string | null;
  expiresAt: string | null;
  restaurantId: string;
  restaurantName: string;
  items: Array<{
    dishId: string;
    name: string;
    price: number;
    quantity: number;
    lineTotal: number;
  }>;
  subtotal: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number;
}

async function validateCartSafety(
  userId: string,
  now: Date,
  extraAllergens: readonly string[]
) {
  const profile = await getUserProfileOrThrow(userId);
  const combinedAllergens = normalizeAllergens([
    ...(profile.allergens ?? []),
    ...extraAllergens,
  ]);
  const diet = profile.diet as DietType;

  const cart = await viewCart(userId);
  if (!cart.cartId || !cart.restaurant || cart.items.length === 0) {
    throw new DomainError(
      "EMPTY_CART",
      "Your cart is empty.",
      "Add at least one dish to your cart before previewing an order.",
      400
    );
  }

  if (!isRestaurantOpenAt(cart.restaurant, now)) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${cart.restaurant.name} is currently closed.`,
      "Clear your cart and order from an open restaurant.",
      400
    );
  }

  // Re-verify every dish in the cart against diet and allergens
  const dishIds = cart.items.map((i) => i.dishId);
  const dishRows = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.id, dishIds));
  const dishMap = new Map(dishRows.map((d) => [d.id, d]));

  for (const item of cart.items) {
    const d = dishMap.get(item.dishId);
    if (!d) {
      throw new DomainError(
        "DISH_NOT_FOUND",
        `Dish ${item.dishId} is no longer available.`,
        "Remove unavailable items from your cart.",
        400
      );
    }
    if (!isDishAllowedForDiet(d, diet)) {
      throw new DomainError(
        "DIET_VIOLATION",
        `${sanitizeName(d.name)} violates your ${diet} diet.`,
        "Remove this dish from your cart.",
        400
      );
    }
    if (!isDishSafeForAllergens(d.allergens, d.vegType, combinedAllergens)) {
      throw new DomainError(
        "ALLERGEN_VIOLATION",
        `${sanitizeName(d.name)} contains or may contain one of your allergens.`,
        "Remove this dish from your cart.",
        400
      );
    }
  }

  void dishIds;
  return { profile, cart };
}

export async function previewOrder(
  userId: string,
  opts: {
    maxTotal?: number;
    highValueAck?: string;
    now?: Date;
    extraAllergens?: readonly string[];
  } = {}
): Promise<PreviewOrderResult> {
  const now = opts.now ?? new Date();
  const { profile, cart } = await validateCartSafety(
    userId,
    now,
    opts.extraAllergens ?? []
  );

  // Budget check applies FIRST (before ₹2,000 high-value check)
  const effectiveBudget = opts.maxTotal ?? profile.defaultBudget;
  if (effectiveBudget != null && cart.total > effectiveBudget) {
    throw new DomainError(
      "BUDGET_EXCEEDED",
      `Order total ₹${cart.total} (including ₹${cart.deliveryFee} delivery fee) exceeds your budget of ₹${effectiveBudget}.`,
      "Remove items or reduce quantities to stay within your budget.",
      400
    );
  }

  // Above ₹2,000: first preview creates a high_value_acks token and NO confirmation_id
  if (cart.total > HIGH_VALUE_THRESHOLD_RUPEES) {
    if (!opts.highValueAck) {
      const ackToken = `hva_${crypto.randomBytes(16).toString("hex")}`;
      const expiresAt = new Date(now.getTime() + HIGH_VALUE_ACK_TTL_MS);
      await db.insert(highValueAcks).values({
        id: ackToken,
        userId,
        cartHash: cart.cartHash,
        expiresAt,
      });

      return {
        requiresHighValueAck: true,
        highValueAckToken: ackToken,
        warning: `This order totals ₹${cart.total}, which is above ₹${HIGH_VALUE_THRESHOLD_RUPEES}. Please confirm you want to proceed with this high-value order.`,
        confirmationId: null,
        expiresAt: null,
        restaurantId: cart.restaurant!.id,
        restaurantName: cart.restaurant!.name,
        items: cart.items.map((i) => ({
          dishId: i.dishId,
          name: i.name,
          price: i.price,
          quantity: i.quantity,
          lineTotal: i.lineTotal,
        })),
        subtotal: cart.subtotal,
        deliveryFee: cart.deliveryFee,
        total: cart.total,
        etaMinutes: cart.etaMinutes!,
      };
    }

    // Consume highValueAck atomically
    const [consumedAck] = await db
      .update(highValueAcks)
      .set({ usedAt: now })
      .where(
        and(
          eq(highValueAcks.id, opts.highValueAck),
          eq(highValueAcks.userId, userId),
          eq(highValueAcks.cartHash, cart.cartHash),
          isNull(highValueAcks.usedAt),
          gt(highValueAcks.expiresAt, now)
        )
      )
      .returning();

    if (!consumedAck) {
      throw new DomainError(
        "INVALID_HIGH_VALUE_ACK",
        "High-value acknowledgement token is invalid, expired, already used, or cart changed.",
        "Call preview_order again to get a fresh high-value acknowledgement.",
        400
      );
    }
  }

  const confirmationId = `conf_${crypto.randomBytes(16).toString("hex")}`;
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

  await db.insert(confirmations).values({
    id: confirmationId,
    userId,
    cartHash: cart.cartHash,
    totalAmount: cart.total,
    expiresAt,
  });

  return {
    requiresHighValueAck: false,
    highValueAckToken: null,
    warning: null,
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    restaurantId: cart.restaurant!.id,
    restaurantName: cart.restaurant!.name,
    items: cart.items.map((i) => ({
      dishId: i.dishId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      lineTotal: i.lineTotal,
    })),
    subtotal: cart.subtotal,
    deliveryFee: cart.deliveryFee,
    total: cart.total,
    etaMinutes: cart.etaMinutes!,
  };
}

export async function placeOrder(
  userId: string,
  confirmationId: string,
  opts: {
    now?: Date;
    extraAllergens?: readonly string[];
  } = {}
) {
  const now = opts.now ?? new Date();
  const profile = await getUserProfileOrThrow(userId);
  const combinedAllergens = normalizeAllergens([
    ...(profile.allergens ?? []),
    ...extraAllergensOrEmpty(opts.extraAllergens),
  ]);
  const diet = profile.diet as DietType;

  return db.transaction(async (tx) => {
    // Atomically consume confirmation in one UPDATE
    const [consumed] = await tx
      .update(confirmations)
      .set({ usedAt: now })
      .where(
        and(
          eq(confirmations.id, confirmationId),
          eq(confirmations.userId, userId),
          isNull(confirmations.usedAt),
          gt(confirmations.expiresAt, now)
        )
      )
      .returning();

    if (!consumed) {
      const [existing] = await tx
        .select()
        .from(confirmations)
        .where(eq(confirmations.id, confirmationId));

      if (!existing || existing.userId !== userId) {
        throw new DomainError(
          "INVALID_CONFIRMATION",
          "Confirmation ID is invalid.",
          "Call preview_order first to get a valid confirmation ID.",
          400
        );
      }
      if (existing.usedAt) {
        throw new DomainError(
          "CONFIRMATION_ALREADY_USED",
          "This confirmation ID has already been used.",
          "Call preview_order again if you want to place a new order.",
          409
        );
      }
      throw new DomainError(
        "CONFIRMATION_EXPIRED",
        "This confirmation ID has expired.",
        "Call preview_order again to get a fresh confirmation ID.",
        400
      );
    }

    // Load current cart inside transaction
    const [cart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, userId));

    if (!cart || !cart.restaurantId) {
      throw new DomainError(
        "EMPTY_CART",
        "Your cart is empty.",
        "Add dishes and call preview_order again.",
        400
      );
    }

    const items = await tx
      .select({
        dishId: dishes.id,
        name: dishes.name,
        price: dishes.price,
        quantity: cartItems.quantity,
        vegType: dishes.vegType,
        jainFriendly: dishes.jainFriendly,
        allergens: dishes.allergens,
        prepMinutes: dishes.prepMinutes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (items.length === 0) {
      throw new DomainError(
        "EMPTY_CART",
        "Your cart is empty.",
        "Add dishes and call preview_order again.",
        400
      );
    }

    const currentHash = computeCartHash(
      cart.restaurantId,
      items.map((i) => ({ dishId: i.dishId, quantity: i.quantity }))
    );
    const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
    const deliveryFee = DELIVERY_FEE_RUPEES;
    const total = subtotal + deliveryFee;

    if (
      currentHash !== consumed.cartHash ||
      total !== consumed.totalAmount
    ) {
      throw new DomainError(
        "CART_CHANGED",
        "Your cart changed after preview_order was called.",
        "Call preview_order again to confirm the updated cart.",
        409
      );
    }

    const [restaurant] = await tx
      .select({
        id: restaurants.id,
        name: restaurants.name,
        openHours: restaurants.openHours,
        isOpen: restaurants.isOpen,
        lat: restaurants.lat,
        lng: restaurants.lng,
      })
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId));

    if (!restaurant || !isRestaurantOpenAt(restaurant, now)) {
      throw new DomainError(
        "RESTAURANT_CLOSED",
        `${restaurant ? sanitizeName(restaurant.name) : "Restaurant"} is currently closed.`,
        "Clear your cart and order from an open restaurant.",
        400
      );
    }

    for (const item of items) {
      if (!isDishAllowedForDiet(item, diet)) {
        throw new DomainError(
          "DIET_VIOLATION",
          `${sanitizeName(item.name)} violates your ${diet} diet.`,
          "Remove this dish and preview again.",
          400
        );
      }
      if (
        !isDishSafeForAllergens(item.allergens, item.vegType, combinedAllergens)
      ) {
        throw new DomainError(
          "ALLERGEN_VIOLATION",
          `${sanitizeName(item.name)} contains one of your allergens.`,
          "Remove this dish and preview again.",
          400
        );
      }
    }

    const maxPrep = Math.max(...items.map((i) => i.prepMinutes));
    const etaMinutes = computeEtaMinutes(
      maxPrep,
      { lat: profile.lat, lng: profile.lng },
      { lat: restaurant.lat, lng: restaurant.lng }
    );

    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        restaurantId: restaurant.id,
        status: "PLACED",
        subtotal,
        deliveryFee,
        total,
        etaMinutes,
        placedAt: now,
      })
      .returning();

    await Promise.all([
      tx.insert(orderItems).values(
        items.map((i) => ({
          orderId: order.id,
          dishId: i.dishId,
          dishName: sanitizeName(i.name),
          unitPrice: i.price,
          quantity: i.quantity,
        }))
      ),
      tx.insert(orderEvents).values({
        orderId: order.id,
        status: "PLACED",
        occurredAt: now,
      }),
      tx.delete(cartItems).where(eq(cartItems.cartId, cart.id)),
      tx
        .update(carts)
        .set({ restaurantId: null, updatedAt: now })
        .where(eq(carts.id, cart.id)),
    ]);

    return {
      orderId: order.id,
      status: order.status as OrderStatus,
      restaurantId: restaurant.id,
      restaurantName: sanitizeName(restaurant.name),
      subtotal,
      deliveryFee,
      total,
      etaMinutes,
      placedAt: order.placedAt.toISOString(),
    };
  });
}

function extraAllergensOrEmpty(v?: readonly string[]): readonly string[] {
  return v ?? [];
}

export function computeSimulatedStatus(
  placedAt: Date,
  currentStatus: string,
  now: Date
): OrderStatus {
  if (currentStatus === "CANCELLED") {
    return "CANCELLED";
  }
  const elapsedMs = Math.max(0, now.getTime() - placedAt.getTime());
  let computed: OrderStatus = "PLACED";
  for (const step of ORDER_STATUS_PROGRESSION) {
    if (elapsedMs >= step.minElapsedMs) {
      computed = step.status;
    }
  }
  return computed;
}

export async function trackOrder(
  userId: string,
  orderId: string,
  now: Date = new Date()
) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));

  if (!order) {
    throw new DomainError(
      "ORDER_NOT_FOUND",
      `Order ${orderId} not found.`,
      "Check the order ID and try again.",
      404
    );
  }

  const nextStatus = computeSimulatedStatus(order.placedAt, order.status, now);

  if (order.status !== "CANCELLED" && nextStatus !== order.status) {
    const elapsedMs = Math.max(0, now.getTime() - order.placedAt.getTime());
    const reachedSteps = ORDER_STATUS_PROGRESSION.filter(
      (s) => elapsedMs >= s.minElapsedMs
    );

    await Promise.all([
      db
        .update(orders)
        .set({ status: nextStatus })
        .where(eq(orders.id, order.id)),
      db
        .insert(orderEvents)
        .values(
          reachedSteps.map((step) => ({
            orderId: order.id,
            status: step.status,
            occurredAt: new Date(order.placedAt.getTime() + step.minElapsedMs),
          }))
        )
        .onConflictDoNothing(),
    ]);
  }

  const [[restaurant], items, events] = await Promise.all([
    db
      .select({ id: restaurants.id, name: restaurants.name })
      .from(restaurants)
      .where(eq(restaurants.id, order.restaurantId)),
    db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
    db
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, order.id))
      .orderBy(asc(orderEvents.occurredAt)),
  ]);

  return {
    orderId: order.id,
    status: nextStatus,
    restaurantId: order.restaurantId,
    restaurantName: restaurant ? sanitizeName(restaurant.name) : order.restaurantId,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    etaMinutes: order.etaMinutes,
    placedAt: order.placedAt.toISOString(),
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    items: items.map((i) => ({
      dishId: i.dishId,
      dishName: i.dishName,
      unitPrice: i.unitPrice,
      quantity: i.quantity,
    })),
    events: events.map((e) => ({
      status: e.status as OrderStatus,
      occurredAt: e.occurredAt.toISOString(),
    })),
  };
}

export async function cancelOrder(
  userId: string,
  orderId: string,
  now: Date = new Date()
) {
  const current = await trackOrder(userId, orderId, now);

  if (current.status === "CANCELLED") {
    return current;
  }

  if (current.status !== "PLACED" && current.status !== "ACCEPTED") {
    throw new DomainError(
      "CANNOT_CANCEL",
      `Order cannot be cancelled once it is ${current.status}.`,
      "Orders can only be cancelled while PLACED or ACCEPTED.",
      400
    );
  }

  await db
    .update(orders)
    .set({ status: "CANCELLED", cancelledAt: now })
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));

  await db
    .insert(orderEvents)
    .values({
      orderId,
      status: "CANCELLED",
      occurredAt: now,
    })
    .onConflictDoNothing();

  return trackOrder(userId, orderId, now);
}
