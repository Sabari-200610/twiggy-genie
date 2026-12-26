import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  DomainError,
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "@/lib/domain";

const dishSchema = z.object({
  id: z.string(),
  restaurantId: z.string(),
  name: z.string(),
  vegType: z.string(),
  jainFriendly: z.boolean(),
  spiceLevel: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prepMinutes: z.number(),
  rating: z.number(),
  etaMinutes: z.number(),
});

const cartOutputSchema = z.object({
  cartId: z.string().nullable(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      openHours: z.string(),
      isOpen: z.boolean(),
      lat: z.number(),
      lng: z.number(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      price: z.number(),
      quantity: z.number(),
      lineTotal: z.number(),
      vegType: z.string(),
      prepMinutes: z.number(),
    })
  ),
  subtotal: z.number(),
  deliveryFee: z.number(),
  total: z.number(),
  etaMinutes: z.number().nullable(),
  cartHash: z.string(),
});

const orderTrackSchema = z.object({
  orderId: z.string(),
  status: z.string(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  subtotal: z.number(),
  deliveryFee: z.number(),
  total: z.number(),
  etaMinutes: z.number(),
  placedAt: z.string(),
  cancelledAt: z.string().nullable(),
  items: z.array(
    z.object({
      dishId: z.string(),
      dishName: z.string(),
      unitPrice: z.number(),
      quantity: z.number(),
    })
  ),
  events: z.array(
    z.object({
      status: z.string(),
      occurredAt: z.string(),
    })
  ),
});

async function runTool<T extends Record<string, unknown>>(
  fn: () => Promise<T>
) {
  try {
    const data = await fn();
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data) }],
      structuredContent: data,
    };
  } catch (err) {
    const body =
      err instanceof DomainError
        ? err.toJSON()
        : {
            code: "INTERNAL_ERROR",
            message: err instanceof Error ? err.message : "Unknown error",
            suggestion: "Check your arguments and try again.",
          };
    return {
      isError: true as const,
      content: [{ type: "text" as const, text: JSON.stringify(body) }],
    };
  }
}

export function createTwiggyMcpServer(
  userId: string,
  extraAllergens: readonly string[] = []
): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search open restaurants and safe dishes in the user's city. Automatically enforces the user's diet and allergen restrictions.",
      inputSchema: z.object({
        cuisine: z.string().optional().describe("Filter by cuisine name"),
        veg: z.boolean().optional().describe("Require strictly veg dishes"),
        max_price: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum dish price in rupees"),
        min_rating: z
          .number()
          .min(0)
          .max(5)
          .optional()
          .describe("Minimum restaurant rating"),
        max_eta_min: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum delivery ETA in minutes"),
        spice: z
          .number()
          .int()
          .min(0)
          .max(5)
          .optional()
          .describe("Maximum spice level (0-5)"),
        query: z
          .string()
          .optional()
          .describe("Search text matching restaurant name, cuisine, or dish name"),
      }),
      outputSchema: z.object({
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            rating: z.number(),
            openHours: z.string(),
            priceBand: z.number(),
            etaMinutes: z.number(),
            matchingDishes: z.array(dishSchema),
          })
        ),
      }),
    },
    async (args) =>
      runTool(async () => ({
        restaurants: await searchRestaurants(
          userId,
          {
            cuisine: args.cuisine,
            veg: args.veg,
            maxPrice: args.max_price,
            minRating: args.min_rating,
            maxEtaMin: args.max_eta_min,
            spice: args.spice,
            query: args.query,
          },
          new Date(),
          extraAllergens
        ),
      }))
  );

  server.registerTool(
    "get_menu",
    {
      description:
        "Get a restaurant's menu filtered to dishes that are safe for the user's diet and allergens.",
      inputSchema: z.object({
        restaurant_id: z
          .string()
          .min(1)
          .describe("Restaurant ID (e.g. R001)"),
      }),
      outputSchema: z.object({
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          rating: z.number(),
          openHours: z.string(),
          isOpenNow: z.boolean(),
          priceBand: z.number(),
        }),
        dishes: z.array(dishSchema),
      }),
    },
    async ({ restaurant_id }) =>
      runTool(() => getMenu(userId, restaurant_id, new Date(), extraAllergens))
  );

  server.registerTool(
    "add_to_cart",
    {
      description:
        "Set the quantity of a dish in the user's cart (0 removes it). Enforces single-restaurant cart, open hours, diet, and allergen guardrails.",
      inputSchema: z.object({
        dish_id: z.string().min(1).describe("Dish ID (e.g. D0001)"),
        quantity: z
          .number()
          .int()
          .min(0)
          .max(50)
          .describe("Desired quantity (0 removes the dish)"),
      }),
      outputSchema: cartOutputSchema,
    },
    async ({ dish_id, quantity }) =>
      runTool(async () => ({
        ...(await addToCart(userId, dish_id, quantity, new Date(), extraAllergens)),
      }))
  );

  server.registerTool(
    "view_cart",
    {
      description:
        "View the current cart contents, subtotal, delivery fee, total, and estimated delivery time.",
      inputSchema: z.object({}),
      outputSchema: cartOutputSchema,
    },
    async () =>
      runTool(async () => ({
        ...(await viewCart(userId)),
      }))
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Preview the cart before placing an order. Enforces budget and returns a single-use confirmation_id (or a high_value_ack token first if total > ₹2,000).",
      inputSchema: z.object({
        max_total: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Optional maximum total budget in rupees including delivery fee"),
        high_value_ack: z
          .string()
          .optional()
          .describe("Acknowledgement token returned by an earlier preview_order when total > ₹2,000"),
      }),
      outputSchema: z.object({
        requiresHighValueAck: z.boolean(),
        highValueAckToken: z.string().nullable(),
        warning: z.string().nullable(),
        confirmationId: z.string().nullable(),
        expiresAt: z.string().nullable(),
        restaurantId: z.string(),
        restaurantName: z.string(),
        items: z.array(
          z.object({
            dishId: z.string(),
            name: z.string(),
            price: z.number(),
            quantity: z.number(),
            lineTotal: z.number(),
          })
        ),
        subtotal: z.number(),
        deliveryFee: z.number(),
        total: z.number(),
        etaMinutes: z.number(),
      }),
    },
    async (args) =>
      runTool(async () => ({
        ...(await previewOrder(userId, {
          maxTotal: args.max_total,
          highValueAck: args.high_value_ack,
          extraAllergens,
        })),
      }))
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a valid, unexpired, single-use confirmation_id from preview_order.",
      inputSchema: z.object({
        confirmation_id: z
          .string()
          .min(1)
          .describe("Confirmation ID returned by preview_order"),
      }),
      outputSchema: z.object({
        orderId: z.string(),
        status: z.string(),
        restaurantId: z.string(),
        restaurantName: z.string(),
        subtotal: z.number(),
        deliveryFee: z.number(),
        total: z.number(),
        etaMinutes: z.number(),
        placedAt: z.string(),
      }),
    },
    async ({ confirmation_id }) =>
      runTool(async () => ({
        ...(await placeOrder(userId, confirmation_id, { extraAllergens })),
      }))
  );

  server.registerTool(
    "track_order",
    {
      description:
        "Track an order's live simulated status (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED) and event history.",
      inputSchema: z.object({
        order_id: z.string().min(1).describe("Order UUID"),
      }),
      outputSchema: orderTrackSchema,
    },
    async ({ order_id }) =>
      runTool(async () => ({
        ...(await trackOrder(userId, order_id)),
      }))
  );

  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order if it is still in PLACED or ACCEPTED status.",
      inputSchema: z.object({
        order_id: z.string().min(1).describe("Order UUID"),
      }),
      outputSchema: orderTrackSchema,
    },
    async ({ order_id }) =>
      runTool(async () => ({
        ...(await cancelOrder(userId, order_id)),
      }))
  );

  return server;
}
