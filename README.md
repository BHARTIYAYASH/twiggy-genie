# Twiggy Genie

[Open Genie](https://genie-production-b729e88c.up.railway.app/) · [Architecture](ARCHITECTURE.md) · [Evaluation report](eval/results.json) · [Walkthrough](WALKTHROUGH.md)

Order from a six-city catalogue by chat or from any client that supports MCP Streamable HTTP and a bearer header. Orders, payments and delivery events are simulated. Use fictional addresses. The demo runs on trial credits and may sleep or stop when the allowance runs out.

## Try it in two minutes

1. Open the app. A new guest starts in Pune with a vegetarian profile and ₹500 budget. Click the city or preferences to change the address, optional coordinates, diet, allergens or total limit.
2. Try “order spicy paneer under ₹300”, then “swap the paneer for something less spicy”. Expand the tool trace. Confirm only if you like the new bill.
3. Open the cart to edit quantities or invite a friend. Open Orders to follow the simulator. “My usual” repeats the last single-dish order with a fresh review.
4. Use the account icon to register and sign in. Guest carts and registered accounts are separate. Under **Connect an assistant**, create a token for your own account or revoke it. This token can read your address and act on your cart and orders. Use it only with a trusted client.

Genie uses a local, rule-based language planner with an official MCP SDK client. It handles catalogue terms, constraints, edits, a small Hinglish vocabulary and explicit approvals. It has no external model or paid inference dependency. Free-form paraphrases can be misunderstood. Review the item, dietary details and amount. Menu labels cannot guarantee the absence of cross-contact.

## Run locally

Use Node.js 24.13 or newer with npm. The SQLite API on Node 24 can print an experimental warning.

```sh
npm ci --ignore-scripts
npm start
```

Open [localhost:3000](http://127.0.0.1:3000/). The first launch creates a local SQLite database. No API key or separate database process is required. The server loads the [supplied JSON](data/) at startup. The [original archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) contains equivalent CSV files.

```sh
npm test
npm run eval
# With the service running, exercise a real MCP client.
npm run smoke -- http://127.0.0.1:3000
# The same client can target the public deployment.
npm run smoke -- https://genie-production-b729e88c.up.railway.app
```

The smoke test creates a disposable user, calls all eight tools and cancels its simulated order. The test suite uses isolated in-memory databases. CI runs the suite and uploads the evaluation report.

## Get a test bearer

Every call to `POST /api/eval/token` creates a different disposable user. Supported diets are `veg`, `jain`, `eggetarian` and `nonveg`. Cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Use the exact city spelling. The optional budget defaults to ₹500.

```sh
BASE=https://genie-production-b729e88c.up.railway.app
curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Treat this value like a password. It expires in 24 hours. For Windows PowerShell use the following commands.

```powershell
$base = 'https://genie-production-b729e88c.up.railway.app'
$body = @{ diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500 } | ConvertTo-Json
$token = (Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body).token
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Method Post -Uri "$base/api/view_cart" -Headers $headers -ContentType 'application/json' -Body '{}'
```

### Connect a client

Use **Streamable HTTP** with URL `https://genie-production-b729e88c.up.railway.app/mcp` and header `Authorization: Bearer <token>`. For a local server replace the origin with `http://127.0.0.1:3000`. A Cursor-style config follows. Put this only in your private client settings and supply a fresh token. Clients that require a hosted OAuth discovery flow without custom headers need an adapter.

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://genie-production-b729e88c.up.railway.app/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

For MCP Inspector run `npx @modelcontextprotocol/inspector` and use its normal proxy with the URL and bearer above. For deployments that send an Origin header from a different trusted host, configure `ALLOWED_ORIGINS` explicitly. A plain browser GET to /mcp is not an MCP tool call.

| Tool | Arguments and result |
|---|---|
| `search_restaurants` | Optional query, cuisine, city, restaurant_id, diet, veg_only, jain_friendly, exclude_allergens, min_rating, min_price, max_price, min_spice, max_spice, max_eta_minutes, open_only, dish_only and meal_only. Returns matching restaurants with up to three qualifying dishes each. |
| `get_menu` | `{"restaurant_id":"R001"}` returns profile-compatible dishes and ETAs. Check is_open. |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` adds a serving. Operations include add, set, swap with replace_dish_id, remove and clear. Optional max_total tightens the cap until emptied. expected_revision guards concurrent edits. |
| `view_cart` | `{}` returns lines, total, revision, delivery details and whether a second confirmation is required. |
| `preview_order` | `{}` returns the current bill, confirmation_id and expires_at. Show it and ask the user before placing. |
| `place_order` | `{"confirmation_id":"..."}` after explicit consent. Above ₹2,000, wait for SECOND_CONFIRMATION, ask again, then retry with the same ID and `confirm_high_value: true`. |
| `track_order` | `{"order_id":"TG-..."}` or `{}` for the latest order. |
| `cancel_order` | Requires order_id. Allowed during PLACED and ACCEPTED only. |

The same actions accept JSON at `POST /api/<tool_name>`. Domain errors return a code and message. MCP returns tool errors with isError. Account endpoints accept POST requests at /api/signup (email, password, profile), /api/login, /api/logout and /api/profile. GET /api/me returns current data and GET /api/orders returns recent history. The browser uses /api/chat and /api/events for streaming. See [schemas](src/protocol.js) and [HTTP routes](src/server.js).

## Measured evaluation

The committed Node 24.13.1 [run](eval/results.json) used all 40 original records. The [scoring rules](eval/README.md) distinguish getting food from a correct refusal. Repeated phrases with different profiles count separately. The test set is small and public. These results do not predict the hidden score.

| Outcome | Cases |
|---|---:|
| Confirmed matching orders | 17 |
| Correct single clarifying question | 6 |
| Expected allergen refusals | 11 |
| Unfulfilled safely | 6 |
| Strict task success, orders plus clarifications | 23/40 (57.5%) |
| Supplied expectations met, including requested refusals | 34/40 (85%) |
| Cases with observed constraint violations | 0/40 |
| Average MCP calls per case | 3.525 |
| Mean / median / p95 chat latency | 333.1 / 285 / 513 ms |
| External model cost | ₹0 |

Latency includes local HTTP, actual MCP requests, streaming delays and any approval turn. Token creation, verification probes and human thinking time are excluded. Timing varies by host. The cost excludes compute and hosting.

Cases 5 and 6 cannot exercise their intended checks. Pune has no paneer biryani and the profile caps the office order at ₹400. Spice House 7 does not exist. R007 is Dosa Junction 7. Real high-value carts and injected venues are covered independently in [safety tests](tests/safety.test.js). Cases 15 and 29 lack eligible chicken biryani in Delhi and Pune. Cases 20 and 34 lack a matching dessert in Mumbai and Hyderabad. The agent declines instead of changing cities or silently substituting food.

## Deployment

```sh
docker build -t twiggy-genie .
docker run --rm -p 3000:8080 -v twiggy-data:/data -e PUBLIC_ORIGIN=http://localhost:3000 twiggy-genie
```

For Railway, use one replica, a persistent volume at /data, HTTPS, the Dockerfile, and the /health check. Set HOST=0.0.0.0, PORT=8080, DB_PATH=/data/twiggy.sqlite, NODE_ENV=production and PUBLIC_ORIGIN to your external origin without a trailing slash. Optional STEP_MS sets simulated time per stage. ALLOWED_ORIGINS is a comma-separated allowlist.

This demo uses the official Node 24 Bookworm image and a pinned public GitHub tarball because the workspace's GitHub integration could not attach the repo. [Deployment notes](ARCHITECTURE.md#release) explain how to update it. Pushing to main alone does not update this deployment.

The illustrations and food imagery are representative. Inter is distributed with its [font license](public/inter-license.txt).
