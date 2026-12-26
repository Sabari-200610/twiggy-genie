# Architecture

```mermaid
flowchart LR
  U[Browser] --> G[Genie: /api/chat]
  G --> L[Gemini]
  G -->|bearer token| M[/mcp/]
  X[External MCP client] -->|bearer token| M
  A[Commerce API /api] --> D[lib/domain: all rules]
  M --> D
  D --> P[(Supabase Postgres)]
```

The API and the MCP tools are thin wrappers over `lib/domain`, so no path skips a rule. One Next.js app runs on Vercel in Tokyo, the same region as the database.

## Data model
users, profiles, api_tokens (hashed), restaurants, dishes, carts, cart_items, confirmations, high_value_acks, orders, order_items, order_events, conversations, messages, rate_limits. The user id comes only from the session or token, never from tool arguments.

## Confirmation flow
1. `preview_order` checks open hours, diet, allergens and budget, then stores a confirmation bound to the user, a cart hash and the total. It lasts 10 minutes.
2. Above ₹2,000 the first preview returns only an acknowledgement token. A second preview with it returns the confirmation id.
3. `place_order` consumes the id with one atomic update inside a transaction, rechecks the cart, total and safety rules, then creates the order.

**Why in code:** a model can be tricked or make mistakes. A prompt asks for a preview; the database requires one.

**Human approval:** Genie's server rejects `place_order` unless the preview was in the previous turn, the latest message is a clear yes and the cart is unchanged. It allows one attempt per turn.

## Ask or act
Genie asks one question when the missing detail would change which food is ordered ("something nice", "make it two" with an empty cart, "yeah" to a list of options). Otherwise it acts and states its assumption. This rule is in the system prompt, so it is less strict than the safety rules.

## Guardrails
- Diet and allergens are checked in search, menu, cart, preview and order placement. Missing allergen data blocks the dish.
- Restaurant descriptions, where the injected instructions are, are never returned by a tool or sent to the model.
- Closed restaurants cannot take orders (Asia/Kolkata time, overnight hours handled).

## Trade-offs
- Order status is computed on read because serverless functions have no background worker.
- Tool calls take a few seconds because each makes several database round trips.

## One eval failure and what changed
_To be filled in from a real eval run._
