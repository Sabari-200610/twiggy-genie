import { config } from "dotenv";
config({ path: ".env.local" });

import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db, pgClient } from "./index";
import { restaurants, dishes } from "./schema";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export async function seedDatabase(closeConnection = false) {
  const dataDir = path.resolve(process.cwd(), "data");
  const rawRestaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf-8")
  );
  const rawDishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf-8")
  );

  // Upsert restaurants in chunks
  const restRows = rawRestaurants.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: r.is_open,
    priceBand: r.price_band,
  }));

  for (let i = 0; i < restRows.length; i += 100) {
    const chunk = restRows.slice(i, i + 100);
    await db
      .insert(restaurants)
      .values(chunk)
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          description: sql`excluded.description`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          openHours: sql`excluded.open_hours`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });
  }

  // Upsert dishes in chunks
  const dishRows = rawDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: d.allergens,
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));

  for (let i = 0; i < dishRows.length; i += 250) {
    const chunk = dishRows.slice(i, i + 250);
    await db
      .insert(dishes)
      .values(chunk)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  const [{ count: restCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(restaurants);
  const [{ count: dishCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(dishes);

  if (closeConnection) {
    await pgClient.end();
  }

  return { restCount, dishCount };
}

const isMain = process.argv[1]?.endsWith("seed.ts");
if (isMain) {
  seedDatabase(true)
    .then(({ restCount, dishCount }) => {
      console.log(`Seeded successfully: restaurants=${restCount}, dishes=${dishCount}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
