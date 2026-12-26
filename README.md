# Twiggy Genie

Food ordering through a Commerce API, an MCP server and Genie, a web agent that uses the same MCP tools.

- Live app: https://twiggy-genie-plum-five.vercel.app
- MCP endpoint: https://twiggy-genie-plum-five.vercel.app/mcp (Streamable HTTP, bearer token)
- Design notes: [ARCHITECTURE.md](ARCHITECTURE.md)

## Stack
Next.js, TypeScript, Supabase Postgres, Drizzle, MCP TypeScript SDK v2, Vercel AI SDK with Gemini, Vitest.

## Get a test token
```bash
curl -X POST https://twiggy-genie-plum-five.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. `city` is Bengaluru, Chennai, Delhi, Hyderabad, Mumbai or Pune.

## Connect an MCP client
MCP Inspector: run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the MCP URL and use the token as the bearer token.

Claude Desktop (through `mcp-remote`):
```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": ["mcp-remote", "https://twiggy-genie-plum-five.vercel.app/mcp", "--header", "Authorization:${AUTH}"],
      "env": { "AUTH": "Bearer YOUR_TOKEN" }
    }
  }
}
```

## Tools
`search_restaurants`, `get_menu`, `add_to_cart` (sets quantity, 0 removes), `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

## Run locally
Create `.env.local` with `DATABASE_URL` (Supabase transaction pooler), `SESSION_SECRET` and `GOOGLE_GENERATIVE_AI_API_KEY`. `GEMINI_MODEL` is optional.

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
npm test
npm run evals
```

## Evals
`npm run evals` runs the intents in `data/intents.json` through the Genie agent and checks outcomes from database rows and the tool trace. The agent runs on the machine running the script, calling the deployed MCP server. Latency excludes the deliberate pauses between requests. Rate-limited runs are not counted.

<!-- EVALS -->
Not run yet.
<!-- /EVALS -->

## Known limitations
- A confirmation id proves a preview happened, not that a human approved it. An external MCP client can call `preview_order` and `place_order` back to back. Genie adds a server-side "yes" check.
- Budget is checked before the ₹2,000 rule, so an order over budget is refused without reaching the high-value warning (sample intent 5).
- Chat-mentioned allergens are detected by phrase matching, so unusual wording can be missed. Profile allergens are always enforced.
- Sample intent 6 names "Spice House 7", but restaurant R007 in the dataset is "Dosa Junction 7".
- ETA uses city-centre coordinates for eval users and an assumed travel speed of 24 km/h.
- Order status is simulated from timestamps. Preference memory and the bonus features are not built.
