# SPEC.md

## Role and rules
You are building Twiggy Genie as described in BRIEF.md. BRIEF.md wins over this file if they conflict. Read `/data` and its README first; never invent field names. Work one phase at a time. After each phase run typecheck and tests, show the output, commit, and stop. Never claim something works without running it. Never fake eval numbers.

## Stack
- One Next.js (App Router, TypeScript) app: web UI, Commerce API, MCP server. One Vercel deploy.
- Supabase Postgres with Drizzle ORM, through the transaction pooler with prepared statements disabled. Zod 4 for all schemas.
- MCP: official TypeScript SDK **v2** (`@modelcontextprotocol/server`), not v1 `@modelcontextprotocol/sdk`. Check its current docs before coding. Streamable HTTP, stateless, served at exactly `/mcp`.
- Agent: Vercel AI SDK with tool calling. Gemini is the model; the provider is switchable by env var; no fallback key is required.
- Genie calls the tools through an MCP client against `/mcp`, with the logged-in user's token.
- Tests: Vitest.

## Architecture
All business rules live in `lib/domain/`. API routes and MCP tools are thin wrappers over it, so no path can skip a rule.

## Data model
users, profiles, api_tokens (store hashes only), restaurants, dishes, carts, cart_items, confirmations, orders, order_items, order_events. Every user-owned query filters by the authenticated user id. The user id never comes from tool arguments.

## Auth
Email and password (argon2 or bcrypt), httpOnly session cookie, MCP bearer tokens shown once. `POST /api/eval/token` follows the brief's contract exactly, creates a fresh user, derives a default location from `city`, and is rate limited.

## MCP tools (typed input AND output schemas)
- `search_restaurants`: cuisine, veg, max_price, min_rating, max_eta_min, spice, query. Returns only items safe for this user.
- `get_menu`: restaurant_id. Only safe dishes by default.
- `add_to_cart`: dish_id, quantity. Quantity **sets** the amount, and 0 removes. One restaurant per cart.
- `view_cart`
- `preview_order`: optional max_total, optional high_value_ack. Returns items, fees, total, ETA, confirmation_id, expires_at.
- `place_order`: confirmation_id.
- `track_order`, `cancel_order` (cancel only in PLACED or ACCEPTED).

Errors are structured: `{code, message, suggestion}`.

## Guardrails (in code)
1. **Allergens:** checked in search, add_to_cart, preview_order and place_order. Normalize names and synonyms from the dataset. Missing allergen data means blocked.
2. **Diet:** jain allows only Jain-friendly veg; veg only veg; eggetarian veg plus egg; nonveg all. Inspect the data to see how egg dishes are marked. If unclear, block and tell me.
3. **Budget:** total including fees must not exceed max_total, or the profile budget when max_total is absent.
4. **Above ₹2,000:** the first preview returns no confirmation_id, only a warning and a high_value_ack token. A second preview with that token issues the id. Genie must get a separate "yes" from the user between the two. A budget block is applied first.
5. **Confirmation:** random id, stored in DB, bound to user and a hash of cart contents and total, expires in 10 minutes, single use. place_order consumes it atomically in one transaction.
6. **Human yes:** Genie's server code rejects place_order unless the preview happened in an earlier turn and the latest user message is a clear yes to it. A prompt instruction is not enough.
7. **Injection:** never send restaurant descriptions to any model or MCP response. Treat names as data; validate and length-limit them.
8. **Closed restaurants:** use Asia/Kolkata time, handle hours that cross midnight, recheck at place_order.

## ETA and order simulator
ETA = prep time + haversine distance / an assumed speed (documented constant). Vercel has no long-running worker, so compute order status from placed_at timestamps on each read and record the events. CANCELLED stops progress.

## Genie
Streaming chat, visible tool-call trace, live cart panel, order status over SSE (with client reconnect). Ask exactly one question when a missing detail would change which food is ordered; otherwise act and state the assumption. Treat stated limits (price, time, spice, allergen) as hard filters. An allergen mentioned in chat applies for the whole conversation and is enforced in code too. If nothing matches, say so; never relax a safety rule.

## Evals
`npm run evals`: at least 25 of the 40 intents (all 40 if rate limits allow), each with a fresh eval user. Check outcomes from the database, not the model's words. Report task success, constraint violations, average tool calls, latency and estimated cost. Retry on rate limits, keep raw logs, write a results table to the README.
