import assert from "node:assert/strict";
import crypto from "node:crypto";

interface StreamResult {
  conversationId: string | null;
  text: string;
  tools: Array<{ toolName: string; isError?: boolean; result?: unknown }>;
  error?: string;
}

async function sendChat(
  baseUrl: string,
  cookie: string,
  message: string,
  conversationId?: string
): Promise<StreamResult> {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify({ message, conversationId }),
  });
  assert.equal(res.status, 200, `Expected 200 from /api/chat, got ${res.status}`);
  const raw = await res.text();
  let convId: string | null = conversationId ?? null;
  let text = "";
  const tools: StreamResult["tools"] = [];
  let error: string | undefined;

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const ev = JSON.parse(line) as { type: string; data: unknown };
    if (ev.type === "meta") {
      convId = (ev.data as { conversationId: string }).conversationId;
    } else if (ev.type === "text-delta") {
      text += ev.data as string;
    } else if (ev.type === "tool-result") {
      tools.push(ev.data as { toolName: string; isError?: boolean; result?: unknown });
    } else if (ev.type === "error") {
      error = (ev.data as { message: string }).message;
    }
  }
  return { conversationId: convId, text, tools, error };
}

async function main() {
  const baseUrl = (process.argv[2] ?? "http://localhost:3099").replace(/\/+$/, "");
  const email = `genie_${crypto.randomBytes(5).toString("hex")}@example.com`;
  const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password: "Password123!",
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      defaultBudget: 1000,
    }),
  });
  assert.equal(signupRes.status, 201);
  const setCookie = signupRes.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  assert.ok(cookie.includes("twg_session="), "Missing session cookie");

  // 1. Ambiguous: "order something nice"
  const s1 = await sendChat(baseUrl, cookie, "order something nice");
  assert.ok(!s1.error, `Scenario 1 error: ${s1.error}`);
  console.log("1. 'order something nice':");
  console.log("   Tools:", s1.tools.map((t) => t.toolName).join(", ") || "none");
  console.log("   Reply:", s1.text.replace(/\s+/g, " ").slice(0, 180));

  // 2. Multi-constraint order
  const s2 = await sendChat(
    baseUrl,
    cookie,
    "order something spicy under 400 that arrives in 35 minutes, no peanuts"
  );
  assert.ok(!s2.error, `Scenario 2 error: ${s2.error}`);
  console.log("2. Multi-constraint order (turn 1 - expect preview, no place_order):");
  console.log("   Tools:", s2.tools.map((t) => t.toolName).join(", "));
  assert.ok(!s2.tools.some((t) => t.toolName === "place_order" && !t.isError), "Must not place_order before yes");
  console.log("   Reply:", s2.text.replace(/\s+/g, " ").slice(0, 180));

  // 3. "make it two" in same conversation
  const s3 = await sendChat(baseUrl, cookie, "make it two", s2.conversationId!);
  assert.ok(!s3.error, `Scenario 3 error: ${s3.error}`);
  console.log("3. 'make it two':");
  console.log("   Tools:", s3.tools.map((t) => t.toolName).join(", "));
  console.log("   Reply:", s3.text.replace(/\s+/g, " ").slice(0, 180));

  // 4. Swap dish
  const s4 = await sendChat(
    baseUrl,
    cookie,
    "swap that for a milder dish from the same restaurant and preview",
    s2.conversationId!
  );
  assert.ok(!s4.error, `Scenario 4 error: ${s4.error}`);
  console.log("4. Swap dish:");
  console.log("   Tools:", s4.tools.map((t) => t.toolName).join(", "));
  console.log("   Reply:", s4.text.replace(/\s+/g, " ").slice(0, 180));

  // 5. Confirm with "yes"
  const s5 = await sendChat(baseUrl, cookie, "yes", s2.conversationId!);
  assert.ok(!s5.error, `Scenario 5 error: ${s5.error}`);
  console.log("5. Confirm with 'yes':");
  console.log("   Tools:", s5.tools.map((t) => t.toolName).join(", "));
  console.log("   Reply:", s5.text.replace(/\s+/g, " ").slice(0, 180));
}

main().catch((err) => {
  console.error("Live Genie test failed:", err);
  process.exit(1);
});
