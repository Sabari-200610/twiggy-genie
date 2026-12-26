import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, pgClient } from "@/db";
import {
  confirmations,
  dishes,
  profiles,
  restaurants,
  users,
} from "@/db/schema";
import {
  CITY_CENTROIDS,
  DELIVERY_FEE_RUPEES,
  DomainError,
  addToCart,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
} from "@/lib/domain";

// 14:00 IST (within 10:00-23:00 open hours)
const OPEN_DAYTIME_IST = new Date("2026-12-26T08:30:00Z");
// 05:00 IST (all restaurants closed)
const CLOSED_EARLY_MORNING_IST = new Date("2026-12-25T23:30:00Z");

const createdUserIds: string[] = [];

async function createTestUser(opts: {
  city: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget?: number | null;
}) {
  const email = `test_${crypto.randomBytes(6).toString("hex")}@example.com`;
  const [user] = await db
    .insert(users)
    .values({ email, passwordHash: "test-hash" })
    .returning();
  createdUserIds.push(user.id);

  const loc = CITY_CENTROIDS[opts.city];
  await db.insert(profiles).values({
    userId: user.id,
    address: `Test Address, ${opts.city}`,
    city: opts.city,
    lat: loc.lat,
    lng: loc.lng,
    diet: opts.diet,
    allergens: opts.allergens,
    defaultBudget: opts.defaultBudget ?? null,
  });

  return user.id;
}

describe("Domain guardrails (DB integration)", () => {
  let openRestId: string;
  let safeVegDish: { id: string; price: number };
  let nonVegDishId: string;
  let peanutDishId: string;
  let closedRestDishId: string;

  beforeAll(async () => {
    // Pick an open Bengaluru 10:00-23:00 restaurant and real dishes from seeded DB
    const allRests = await db.select().from(restaurants);
    const openBglr = allRests.find(
      (r) => r.city === "Bengaluru" && r.isOpen && r.openHours === "10:00-23:00"
    );
    if (!openBglr) throw new Error("No open Bengaluru restaurant in DB");
    openRestId = openBglr.id;

    const restDishes = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, openRestId));

    const veg = restDishes.find(
      (d) => d.vegType === "veg" && (d.allergens?.length ?? 0) === 0
    );
    const nonveg = restDishes.find((d) => d.vegType === "nonveg");
    if (!veg || !nonveg) {
      throw new Error("Expected veg and nonveg dishes in test restaurant");
    }
    safeVegDish = { id: veg.id, price: veg.price };
    nonVegDishId = nonveg.id;

    // Find any peanut-containing dish
    const allDishes = await db.select().from(dishes);
    const peanut = allDishes.find((d) => d.allergens?.includes("peanut"));
    if (!peanut) throw new Error("No peanut dish found");
    peanutDishId = peanut.id;

    const closedRest = allRests.find((r) => !r.isOpen);
    if (!closedRest) throw new Error("No closed restaurant found");
    const closedDish = allDishes.find((d) => d.restaurantId === closedRest.id);
    if (!closedDish) throw new Error("No dish in closed restaurant found");
    closedRestDishId = closedDish.id;
  });

  afterAll(async () => {
    for (const id of createdUserIds) {
      await db.delete(users).where(eq(users.id, id));
    }
    await pgClient.end();
  });

  it("never leaks restaurant description (prompt injection) in search or menu", async () => {
    const userId = await createTestUser({
      city: "Bengaluru",
      diet: "nonveg",
      allergens: [],
    });
    const results = await searchRestaurants(userId, {}, OPEN_DAYTIME_IST);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect("description" in r).toBe(false);
    }
    const menu = await getMenu(userId, openRestId, OPEN_DAYTIME_IST);
    expect("description" in menu.restaurant).toBe(false);
  });

  it("blocks allergen and diet violations in addToCart", async () => {
    const vegNoPeanutUser = await createTestUser({
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
    });

    await expect(
      addToCart(vegNoPeanutUser, nonVegDishId, 1, OPEN_DAYTIME_IST)
    ).rejects.toMatchObject({ code: "DIET_VIOLATION" });

    // Ensure peanut dish is from an open restaurant so allergen check runs (or closed check)
    const [pDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.id, peanutDishId));
    const [pRest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, pDish.restaurantId));
    if (pRest.isOpen) {
      await expect(
        addToCart(vegNoPeanutUser, peanutDishId, 1, OPEN_DAYTIME_IST)
      ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION" });
    }
  });

  it("enforces budget including delivery fee", async () => {
    const userId = await createTestUser({
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      defaultBudget: safeVegDish.price + DELIVERY_FEE_RUPEES - 1,
    });
    await addToCart(userId, safeVegDish.id, 1, OPEN_DAYTIME_IST);

    await expect(
      previewOrder(userId, { now: OPEN_DAYTIME_IST })
    ).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  });

  it("requires separate high_value_ack above Rs 2,000 before issuing confirmationId", async () => {
    const qty = Math.ceil(2100 / safeVegDish.price);
    const userId = await createTestUser({
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      defaultBudget: 10000,
    });
    await addToCart(userId, safeVegDish.id, qty, OPEN_DAYTIME_IST);

    const first = await previewOrder(userId, { now: OPEN_DAYTIME_IST });
    expect(first.requiresHighValueAck).toBe(true);
    expect(first.confirmationId).toBeNull();
    expect(first.highValueAckToken).toBeTruthy();

    // Verify no confirmation row was created yet
    const rows = await db
      .select()
      .from(confirmations)
      .where(eq(confirmations.userId, userId));
    expect(rows.length).toBe(0);

    const second = await previewOrder(userId, {
      now: OPEN_DAYTIME_IST,
      highValueAck: first.highValueAckToken!,
    });
    expect(second.requiresHighValueAck).toBe(false);
    expect(second.confirmationId).toBeTruthy();
  });

  it("rejects expired, reused, other-user, changed-cart, and concurrent placeOrder", async () => {
    const userA = await createTestUser({
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
    });
    const userB = await createTestUser({
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
    });

    await addToCart(userA, safeVegDish.id, 1, OPEN_DAYTIME_IST);
    const preview = await previewOrder(userA, { now: OPEN_DAYTIME_IST });
    const confId = preview.confirmationId!;

    // Other user cannot use userA's confirmation
    await expect(
      placeOrder(userB, confId, { now: OPEN_DAYTIME_IST })
    ).rejects.toMatchObject({ code: "INVALID_CONFIRMATION" });

    // Expired confirmation (> 10 min later)
    const expiredTime = new Date(OPEN_DAYTIME_IST.getTime() + 11 * 60 * 1000);
    await expect(
      placeOrder(userA, confId, { now: expiredTime })
    ).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    // Cart changed after preview
    await addToCart(userA, safeVegDish.id, 2, OPEN_DAYTIME_IST);
    await expect(
      placeOrder(userA, confId, { now: OPEN_DAYTIME_IST })
    ).rejects.toMatchObject({ code: "CART_CHANGED" });

    // Fresh preview & concurrent placeOrder: exactly 1 succeeds, 1 fails
    const fresh = await previewOrder(userA, { now: OPEN_DAYTIME_IST });
    const results = await Promise.allSettled([
      placeOrder(userA, fresh.confirmationId!, { now: OPEN_DAYTIME_IST }),
      placeOrder(userA, fresh.confirmationId!, { now: OPEN_DAYTIME_IST }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      DomainError
    );

    // Reusing already-used confirmation fails
    await addToCart(userA, safeVegDish.id, 1, OPEN_DAYTIME_IST);
    await expect(
      placeOrder(userA, fresh.confirmationId!, { now: OPEN_DAYTIME_IST })
    ).rejects.toMatchObject({ code: "CONFIRMATION_ALREADY_USED" });
  });

  it("blocks closed restaurants in addToCart and placeOrder", async () => {
    const userId = await createTestUser({
      city: "Bengaluru",
      diet: "nonveg",
      allergens: [],
    });

    // isOpen=false restaurant
    await expect(
      addToCart(userId, closedRestDishId, 1, OPEN_DAYTIME_IST)
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });

    // Outside open_hours at 05:00 IST
    await expect(
      addToCart(userId, safeVegDish.id, 1, CLOSED_EARLY_MORNING_IST)
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });

    // Preview while open, then try to placeOrder after closing time
    await addToCart(userId, safeVegDish.id, 1, OPEN_DAYTIME_IST);
    const prev = await previewOrder(userId, { now: OPEN_DAYTIME_IST });
    await expect(
      placeOrder(userId, prev.confirmationId!, {
        now: new Date(OPEN_DAYTIME_IST.getTime() + 1000),
      })
    ).resolves.toBeTruthy();

    await addToCart(userId, safeVegDish.id, 1, OPEN_DAYTIME_IST);
    const prev2 = await previewOrder(userId, { now: OPEN_DAYTIME_IST });
    // 23:05 IST (17:35 UTC) -> restaurant 10:00-23:00 is closed, within 10m of 22:58 IST preview
    const previewNearClose = new Date("2026-12-26T17:28:00Z"); // 22:58 IST
    await addToCart(userId, safeVegDish.id, 2, previewNearClose);
    const prev3 = await previewOrder(userId, { now: previewNearClose });
    const afterClose = new Date("2026-12-26T17:31:00Z"); // 23:01 IST
    await expect(
      placeOrder(userId, prev3.confirmationId!, { now: afterClose })
    ).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
    void prev2;
  });
});
