import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

function parseToolText(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as Array<{ type: string; text?: string }>;
  const text = content.find((c) => c.type === "text")?.text ?? "{}";
  return JSON.parse(text);
}

async function getEvalToken(
  baseUrl: string,
  profile: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget?: number;
  }
): Promise<string> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (res.status !== 200) {
    const errText = await res.text();
    throw new Error(`Expected 200 from /api/eval/token, got ${res.status}: ${errText}`);
  }
  const data = (await res.json()) as { token: string };
  assert.ok(data.token, "Token missing in /api/eval/token response");
  return data.token;
}

async function createMcpClient(baseUrl: string, token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: "e2e-mcp-script", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function main() {
  const baseUrl = (process.argv[2] ?? "http://localhost:3000").replace(/\/+$/, "");
  console.log(`Running MCP E2E against ${baseUrl}`);

  // 1. Failure check: no token -> 401
  const noAuthRes = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(noAuthRes.status, 401, `Expected 401 without token, got ${noAuthRes.status}`);
  console.log("PASS: No bearer token -> 401");

  // 2. Get eval token for User 1 (nonveg, no allergens, Bengaluru)
  const token1 = await getEvalToken(baseUrl, {
    diet: "nonveg",
    allergens: [],
    city: "Bengaluru",
    budget: 2000,
  });
  const client1 = await createMcpClient(baseUrl, token1);

  try {
    const toolsList = await client1.listTools();
    const toolNames = toolsList.tools.map((t) => t.name).sort();
    console.log("MCP tools:", toolNames.join(", "));
    assert.equal(toolNames.length, 8, "Expected 8 MCP tools");

    // 3. search_restaurants
    const searchRes = await client1.callTool({
      name: "search_restaurants",
      arguments: {},
    });
    assert.ok(!searchRes.isError, "search_restaurants failed");
    const searchData = parseToolText(searchRes);

    if (!searchData.restaurants || searchData.restaurants.length === 0) {
      console.log(
        "No restaurants are currently open in Bengaluru at this IST time. Cannot complete order flow."
      );
      process.exit(0);
    }

    const chosenRest = searchData.restaurants[0];
    console.log(`PASS: search_restaurants -> found ${searchData.restaurants.length} open (using ${chosenRest.id} ${chosenRest.name})`);

    // 4. get_menu
    const menuRes = await client1.callTool({
      name: "get_menu",
      arguments: { restaurant_id: chosenRest.id },
    });
    assert.ok(!menuRes.isError, "get_menu failed");
    const menuData = parseToolText(menuRes);
    assert.ok(menuData.dishes.length > 0, "Expected at least one dish on menu");
    const dish = menuData.dishes[0];
    console.log(`PASS: get_menu -> ${menuData.dishes.length} safe dishes (picking ${dish.id} ${dish.name})`);

    // Find an open peanut-containing dish across Bengaluru for the allergen failure test
    let peanutDishId: string | null = null;
    for (const r of searchData.restaurants) {
      const m = parseToolText(
        await client1.callTool({ name: "get_menu", arguments: { restaurant_id: r.id } })
      );
      const found = m.dishes.find((d: { allergens: string[] }) =>
        d.allergens.includes("peanut")
      );
      if (found) {
        peanutDishId = found.id;
        break;
      }
    }

    // 5. add_to_cart + view_cart
    const addRes = await client1.callTool({
      name: "add_to_cart",
      arguments: { dish_id: dish.id, quantity: 1 },
    });
    assert.ok(!addRes.isError, "add_to_cart failed");
    const viewRes = await client1.callTool({ name: "view_cart", arguments: {} });
    assert.ok(!viewRes.isError, "view_cart failed");
    const cartData = parseToolText(viewRes);
    assert.equal(cartData.items.length, 1);
    console.log(`PASS: add_to_cart & view_cart -> total Rs ${cartData.total}`);

    // 6. Failure check: fake confirmation id
    const fakePlaceRes = await client1.callTool({
      name: "place_order",
      arguments: { confirmation_id: "conf_fake_123" },
    });
    assert.ok(fakePlaceRes.isError, "Expected fake confirmation_id to fail");
    assert.equal(parseToolText(fakePlaceRes).code, "INVALID_CONFIRMATION");
    console.log("PASS: Fake confirmation_id rejected (INVALID_CONFIRMATION)");

    // 7. preview_order + place_order
    const previewRes = await client1.callTool({
      name: "preview_order",
      arguments: {},
    });
    assert.ok(!previewRes.isError, "preview_order failed");
    const previewData = parseToolText(previewRes);
    assert.ok(previewData.confirmationId, "Expected confirmationId from preview_order");
    console.log(`PASS: preview_order -> ${previewData.confirmationId}`);

    const placeRes = await client1.callTool({
      name: "place_order",
      arguments: { confirmation_id: previewData.confirmationId },
    });
    assert.ok(!placeRes.isError, "place_order failed");
    const placeData = parseToolText(placeRes);
    assert.equal(placeData.status, "PLACED");
    console.log(`PASS: place_order -> orderId=${placeData.orderId}`);

    // 8. Failure check: reused confirmation id
    await client1.callTool({
      name: "add_to_cart",
      arguments: { dish_id: dish.id, quantity: 1 },
    });
    const reuseRes = await client1.callTool({
      name: "place_order",
      arguments: { confirmation_id: previewData.confirmationId },
    });
    assert.ok(reuseRes.isError, "Expected reused confirmation_id to fail");
    assert.equal(parseToolText(reuseRes).code, "CONFIRMATION_ALREADY_USED");
    console.log("PASS: Reused confirmation_id rejected (CONFIRMATION_ALREADY_USED)");

    // 9. track_order & cancel_order
    const trackRes = await client1.callTool({
      name: "track_order",
      arguments: { order_id: placeData.orderId },
    });
    assert.ok(!trackRes.isError, "track_order failed");
    console.log(`PASS: track_order -> status=${parseToolText(trackRes).status}`);

    const cancelRes = await client1.callTool({
      name: "cancel_order",
      arguments: { order_id: placeData.orderId },
    });
    assert.ok(!cancelRes.isError, "cancel_order failed");
    assert.equal(parseToolText(cancelRes).status, "CANCELLED");
    console.log("PASS: cancel_order -> status=CANCELLED");

    // 10. User 2 (peanut allergy) -> allergen dish + another user's order
    const token2 = await getEvalToken(baseUrl, {
      diet: "nonveg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });
    const client2 = await createMcpClient(baseUrl, token2);
    try {
      if (peanutDishId) {
        const allergenRes = await client2.callTool({
          name: "add_to_cart",
          arguments: { dish_id: peanutDishId, quantity: 1 },
        });
        assert.ok(allergenRes.isError, "Expected peanut dish to be blocked");
        assert.equal(parseToolText(allergenRes).code, "ALLERGEN_VIOLATION");
        console.log(`PASS: Allergen dish (${peanutDishId}) blocked (ALLERGEN_VIOLATION)`);
      } else {
        console.log("SKIP: No open peanut dish found in Bengaluru at this time");
      }

      const otherOrderRes = await client2.callTool({
        name: "track_order",
        arguments: { order_id: placeData.orderId },
      });
      assert.ok(otherOrderRes.isError, "Expected tracking another user's order to fail");
      assert.equal(parseToolText(otherOrderRes).code, "ORDER_NOT_FOUND");
      console.log("PASS: Another user's order rejected (ORDER_NOT_FOUND)");
    } finally {
      await client2.close();
    }

    console.log("ALL MCP E2E CHECKS PASSED!");
  } finally {
    await client1.close();
  }
}

main().catch((err) => {
  console.error("E2E MCP failed:", err);
  process.exit(1);
});
