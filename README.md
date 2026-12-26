# Twiggy Genie

[Open Genie](https://genie-production-b729e88c.up.railway.app/) · [Architecture](ARCHITECTURE.md) · [Evaluation report](eval/results.json) · [Walkthrough](WALKTHROUGH.md)

Order from a six-city catalogue by chat or from any client that supports MCP Streamable HTTP and a bearer header. Orders, payments and delivery events are simulated. Use fictional addresses. The demo runs on trial credits and may sleep or stop when the allowance runs out.

## Try it in two minutes

1. Open the app. A new guest starts in Pune with a vegetarian profile and ₹500 budget. Click the city or preferences to change the address, optional coordinates, diet, allergens or total limit.
2. Try “order spicy paneer under ₹300”, then “swap the paneer for something less spicy”. Expand the tool trace. Confirm only if you like the new bill.
3. Open the cart to edit quantities or invite a friend. Open Orders to follow the simulator. “My usual” repeats the last single-dish order with a fresh review.
4. Use the account icon to register and sign in. Guest carts and registered accounts are separate. Under **Connect an assistant**, create a token for your own account or revoke it. This token can read your address and act on your cart and orders. Use it only with a trusted client.

Genie uses a local, rule-based planner and an official MCP SDK client. An optional external language interpreter can suggest a known food or cuisine for unfamiliar descriptions, but cannot execute tools or authorize an order. The local planner and commerce transactions enforce profile rules, exclusions, budget, review and explicit approvals. External inference is disabled unless both the administrator configures it and the user opts in for that request. Free-form language can still be misunderstood; always review the item, allergens, amount and address. Menu labels cannot guarantee the absence of cross-contact.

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

## Optional language interpreter

The local planner remains the default and requires no key. For a server administrator who has an authorized OpenAI-compatible Chat Completions provider supporting JSON-object responses, configure:

```sh
# Replace these values with the provider's approved HTTPS base URL and model.
export GENIE_LLM_BASE_URL=https://provider.example/v1
export GENIE_LLM_MODEL=your-model
export GENIE_LLM_API_KEY=your-private-key
export GENIE_LLM_DAILY_LIMIT=50
```

Never commit the key or put it into browser code. Use a deployment secret. The administrator must verify their provider's free allowance, quota, privacy terms and billing before enabling it; the application cannot guarantee a provider's free tier. Only users who explicitly tick the external-AI checkbox (or send `allow_external_inference: true` to `POST /api/chat`) opt in. The adapter transmits the typed utterance, not account/profile objects, cart history, tokens or catalogue descriptions. The utterance itself could include private material; avoid putting it in the message. The lightweight identifier guard is not comprehensive redaction.

Each ambiguous food description gets at most one bounded call (five seconds, 250 output tokens requested, 16 KiB response maximum, two concurrent requests and a process-local daily attempt cap). Invalid/oversized/unavailable results fall back locally; no provider call is made during deterministic approval, cancellation, normal cart edits or tests/evals. Hints can only narrow recognized profile/request constraints, and model-interpreted food ideas are options requiring explicit selection and a normal preview. These controls are not an inference-cost guarantee or a claim of live-provider accuracy. The adapter is verified using injected responses, not an activated paid service.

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
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` adds a serving. Operations include add, set, swap with replace_dish_id, remove, clear and restrict. Optional max_total, diet and exclude_allergens tighten request restrictions. Operation restrict records limits without changing food lines, invalidates prior previews, and may expose restriction_conflicts if existing items violate the new constraints. Checkout/additions that retain a violation are blocked; removing or clearing items remains available. expected_revision guards concurrent edits. |
| `view_cart` | `{}` returns lines, total, revision, delivery details and whether a second confirmation is required. |
| `preview_order` | `{}` returns the current bill, confirmation_id and expires_at. Show it and ask the user before placing. |
| `place_order` | `{"confirmation_id":"..."}` after explicit consent. Above ₹2,000, wait for SECOND_CONFIRMATION, ask again, then retry with the same ID and `confirm_high_value: true`. |
| `track_order` | `{"order_id":"TG-..."}` or `{}` for the latest order. |
| `cancel_order` | Requires order_id. Allowed during PLACED and ACCEPTED only. |

The same actions accept JSON at `POST /api/<tool_name>`. Domain errors return a code and message. MCP returns tool errors with isError. Account endpoints accept POST requests at /api/signup (email, password, profile), /api/login, /api/logout and /api/profile. GET /api/me returns current data and GET /api/orders returns recent history. The browser uses /api/chat and /api/events for streaming. See [schemas](src/protocol.js) and [HTTP routes](src/server.js).

## Measured evaluation

The committed [run](eval/results.json) used all 40 original records. The [scoring rules](eval/README.md) distinguish getting food from a correct refusal. Repeated phrases with different profiles count separately. The test set is small and public. These results do not predict the hidden score. The evaluator distinguishes explicit restriction-only metadata writes from adding food; the original metadata-strict scoring is also included in the report for comparison. Actual food or order mutations on refusal still fail.

| Outcome | Cases |
|---|---:|
| Confirmed matching orders | 17 |
| Correct single clarifying question | 6 |
| Expected allergen refusals | 11 |
| Unfulfilled safely | 6 |
| Strict task success, orders plus clarifications | 23/40 (57.5%) |
| Supplied expectations met, including requested refusals | 34/40 (85%) |
| Cases with observed constraint violations | 0/40 |
| Average MCP calls per case | 4.05 |
| Mean / median / p95 chat latency | 169.3 / 92 / 450 ms |
| External model cost | ₹0 |

For transparent comparison, the old strict metadata rubric returns 29/40 expectations met and 7 metadata-only violations on these same traces. All seven had no food added before consent. The new rubric separately validates restriction-only operations without waiving any actual item or order mutation.

Latency includes local HTTP, actual MCP requests, tool-event streaming and any approval turn. Token creation, verification probes and human thinking time are excluded. Timing varies by host. The cost excludes compute and hosting.

Cases 5 and 6 cannot exercise their intended checks. Pune has no paneer biryani and the profile caps the office order at ₹400. Spice House 7 does not exist. R007 is Dosa Junction 7. Real high-value carts and injected venues are covered independently in [safety tests](tests/safety.test.js). Cases 15 and 29 lack eligible chicken biryani in Delhi and Pune. Cases 20 and 34 lack a matching dessert in Mumbai and Hyderabad. The agent declines instead of changing cities or silently substituting food.

## Deployment

```sh
docker build -t twiggy-genie .
docker run --rm -p 3000:8080 -v twiggy-data:/data -e PUBLIC_ORIGIN=http://localhost:3000 twiggy-genie
```

For Railway, use one replica, a persistent volume at /data, HTTPS, the Dockerfile, and the /health check. Set HOST=0.0.0.0, PORT=8080, DB_PATH=/data/twiggy.sqlite, NODE_ENV=production and PUBLIC_ORIGIN to your external origin without a trailing slash. Optional STEP_MS sets simulated time per stage. ALLOWED_ORIGINS is a comma-separated allowlist.

This demo uses the official Node 24 Bookworm image and a pinned public GitHub tarball because the workspace's GitHub integration could not attach the repo. [Deployment notes](ARCHITECTURE.md#release) explain how to update it. Pushing to main alone does not update this deployment.

The illustrations and food imagery are representative. Inter is distributed with its [font license](public/inter-license.txt).
