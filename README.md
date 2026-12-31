# Twiggy Genie

**Order a meal by chat, voice or an MCP client.** Search 3,000 dishes at 120 restaurants across six Indian cities, check a bill and follow a simulated delivery.

[Open Genie](https://genie-production-b729e88c.up.railway.app/) · [Connect an assistant](#get-a-test-bearer) · [Architecture](ARCHITECTURE.md) · [Evaluation](#measured-evaluation) · [Five-minute walkthrough](WALKTHROUGH.md)

> Orders, payments and delivery events are simulated. Use fictional addresses. The Railway demo runs on trial credits and may sleep or stop when its allowance runs out.

## Try it in two minutes

1. Open the app. A new guest starts in Pune with a vegetarian profile and ₹500 budget. Click the city or preferences to change the address, optional coordinates, diet, allergens or total limit.
2. Try “order spicy paneer under ₹300”, then “swap the paneer for something less spicy”. Expand the tool trace. Confirm only if you like the new bill.
3. Open the cart to edit quantities or invite a friend. Open Orders to follow the simulator. “My usual” rechecks the latest order, including multi-item meals, and opens a new review.
4. Use the account icon to register and sign in. Guest carts and registered accounts are separate. Under **Connect an assistant**, create a token for your own account or revoke it. This token can read your address and act on your cart and orders. Use it only with a trusted client.

## How Genie works

Genie and external assistants use the same nine authenticated tools. The planner can suggest a meal. The commerce service checks the account, restaurant, diet, allergens, quantities and total on every cart edit and again at checkout.

![Web chat and voice go through the planner. External assistants and Genie share nine authenticated MCP tools, one commerce service and a SQLite cart. Supabase stores a verified copy.](docs/diagrams/overview.svg)

<details>
<summary>View Mermaid source</summary>

```text
flowchart TD
    Web["Web chat or voice"] --> Planner["Genie planner"]
    Planner --> MCP["Authenticated MCP tools"]
    Client["External assistant"] --> MCP
    MCP --> Rules["Commerce service"]
    Menu["Restaurant and dish data"] --> Rules
    Rules --> Store[("SQLite on Railway")]
    Store -.->|Verified snapshots| Copy[("Supabase PostgreSQL")]
```

</details>

SQLite commits each order. The service copies changed data to a private Supabase schema in the background. An unavailable replica leaves checkout running. The [architecture guide](ARCHITECTURE.md) covers [account data](ARCHITECTURE.md#data-model), [shared carts](ARCHITECTURE.md#shared-carts), [checkout rules](ARCHITECTURE.md#checkout-approval) and [recovery](ARCHITECTURE.md#off-volume-recovery).

### A Pune order, step by step

Start with a fresh vegetarian guest in Pune and no exclusions. Try **“Order noodles and rice under ₹400.”** The standard menu has Veg Hakka Noodles (Combo) and Schezwan Fried Rice at Grill Cafe 59 for ₹184 each.

![Two searches find noodles and rice for ₹184 each. The cart is updated as a bundle, then previewed. An explicit yes authorizes one simulated order.](docs/diagrams/pune-order.svg)

<details>
<summary>View Mermaid source</summary>

```text
sequenceDiagram
    participant D as Diner
    participant G as Genie
    participant M as MCP tools
    D->>G: Noodles and rice under ₹400
    G->>M: view_cart
    G->>M: search_restaurants for each dish
    G->>M: add_to_cart as one bundle
    M-->>G: Two items, revision 1
    G->>M: preview_order for revision 1
    G-->>D: ₹368 total. Place this order?
    D->>G: Yes
    G->>M: place_order with confirmation ID
    M-->>G: Order placed, cart cleared
    G-->>D: Receipt and delivery updates
```

</details>

**Try an edit.** Before saying yes, type “remove rice”. Genie shows a new ₹184 preview for the noodles. The ₹368 preview becomes invalid. A preview lasts five minutes, and totals above ₹2,000 require two approvals. [See the regression tests](tests/quote.test.js).

## Test login and feature status

Guest access works without a password. For a persistent test login, open the account icon,
select **Sign in** then **Create an account**. Use a unique fictional email such as
`judge-<unique-id>@example.com` and choose a private password of 10–128 characters.
Add an item after registration, sign out, then sign back in with those credentials.
Check the saved profile and cart. Each reviewer creates a separate account to avoid
shared orders or exposed passwords. For automated testing use the [token endpoint](#get-a-test-bearer).

Sign out ends the current browser session. **Sign out everywhere** also revokes the
linked assistant, other device sessions, outstanding invitations and pending approvals.
It preserves the profile, cart and order history.

| Area | Status and limits |
|---|---|
| M1–M3 | Accounts, commerce, all eight required MCP tools and optional `compare_dishes`. [Public MCP checks](tests/public-mcp.mjs). |
| M4–M5 | Chat uses MCP. The server checks diet, allergens, budget and preview validity. External clients must ask their users for approval. |
| M6 | Reproducible local benchmark below. Six original requests remain unfulfilled. |
| G1–G3 | Streaming chat, tool trace, usual order from history and SSE order updates. |
| Bonus | Group invites, Hinglish and voice ordering. Speech depends on provider quota, microphone permission and language coverage. |

[Start here](docs/first-walkthrough.md) · [Jury evidence](docs/100X.md) · [Engineering decisions](docs/ADR.md) · [Language spec](docs/model-spec.md)

Allergen checks rely on catalogue labels and cannot rule out cross-contact.

## AI usage log

During the December build, OpenAI Codex assisted with design, implementation,
test generation, debugging, documentation and deployment. AI assistance included
the multilingual voice integration and language picker. On 27 December, the live
group test exposed a restaurant-name parsing error. A failing HTTP regression
test reproduced it before the fix. The group flow and regression suites were rerun.
On 28 December, Codex assisted with testing the full menu against price and ETA
requests, binding previews to the last cart revision, implementing private PostgreSQL
recovery, checking the deployed site and updating the architecture diagrams. The [recovery runbook](docs/storage-migration.md)
covers the trade-offs and the disposable PostgreSQL test.
See [decisions](docs/ADR.md), [walkthrough](WALKTHROUGH.md) and [test results](#measured-evaluation).
Runtime providers are documented separately below. The local benchmark disables optional inference.

## Run locally

Use Node.js 24.13 or newer with npm. The SQLite API on Node 24 can print an experimental warning.

For optional configuration, copy [.env.example](.env.example) to `.env` before starting.
Keep local credentials private. No provider key is required for the basic ordering flow.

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

The smoke test creates a disposable user, calls all nine tools and cancels its simulated order. The test suite uses isolated in-memory databases. CI runs the suite and uploads the evaluation report.

### Multilingual orders

Tap the microphone and choose **Start Sarvam conversation**. Speak normally, then pause.
Automatic detection covers 22 Indian languages and English. To fix the language, choose
it in the chat language menu. Choose **Natural chat** there for free-form typed turns.
Try a food request, ask which option costs less, choose a dish, change the quantity
and review the total. [See the full walkthrough](WALKTHROUGH.md).

Saaras v4 transcribes audio. Sarvam 105B Conversations suggests a limited set of intents.
Bulbul v4 Flash reads replies in Bengali, English, Gujarati, Hindi, Kannada, Malayalam,
Marathi, Odia, Punjabi, Tamil and Telugu. Other locales use an installed local voice or
English audio alongside translated text. With no key, English, Hindi and Marathi support
local food requests and the other languages retain fixed ordering phrases.

For optional Sarvam translation, set `SARVAM_API_KEY` in the ignored local `.env` or the
service environment. Restart Genie. Run `npm run sarvam` for one live Marathi-to-English
SDK request using `sarvam-translate:v1`. This uses provider credits. In Chat language, select
an Indian language, choose **Review translations** and save. Check the English draft
before sending it. Keep contact details, addresses and sensitive information out of chat.
The consent setting resets on reload. Remove the key and restart to disable cloud translation
and speech. Set SARVAM_DAILY_CALLS=0 to disable conversations while keeping draft translation.
The opt-in live check `node --env-file-if-exists=.env tests/public-sarvam.mjs` uses credits
and a disposable simulated account. Set TARGET_PUBLIC_URL to test a deployed server.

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
| `search_restaurants` | Filter by query, restaurant, city, cuisine, diet, exclusions, price, spice or delivery time. Use `sort_by: "price"` or `sort_by: "eta"` to rank the full eligible menu before returning up to three matches per restaurant. [All filters](src/protocol.js). |
| `compare_dishes` | `{"dish_ids":["D0001","D0005"]}` compares 2–5 stand-alone meals by total price and ETA. [Details](docs/compare-dishes.md) |
| `get_menu` | `{"restaurant_id":"R001"}` returns profile-compatible dishes and ETAs. Check is_open. |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` adds a serving. Operations include add, set, swap with replace_dish_id, remove and clear. Pass diet or exclude_allergens to tighten the entire cart. Use repeat with order_id or reset_budget with explicit consent. Both operations require `expected_revision`. Optional max_total tightens the cap until emptied. expected_revision guards concurrent edits. |
| `view_cart` | `{}` returns lines, total, revision, delivery details and whether a second confirmation is required. |
| `preview_order` | Pass the revision from the last cart response, e.g. `{"expected_revision":1}`. A mismatch returns `STALE` and preserves the newer preview. Use `{}` to review the latest cart. Show the bill and ask for approval before using its `confirmation_id`. |
| `place_order` | `{"confirmation_id":"..."}` after explicit consent. Above ₹2,000, wait for SECOND_CONFIRMATION, ask again, then retry with the same ID and `confirm_high_value: true`. |
| `track_order` | `{"order_id":"TG-..."}` or `{}` for the latest order. |
| `cancel_order` | Requires order_id. Allowed during PLACED and ACCEPTED only. |

The same actions accept JSON at `POST /api/<tool_name>`. Domain errors return a code and message. MCP returns tool errors with isError. Account endpoints accept POST requests at `/api/signup` (email, password, profile), `/api/login`, `/api/logout`, `/api/logout/all` and `/api/profile`. GET /api/me returns current data and GET /api/orders returns recent history. The browser uses /api/chat and /api/events for streaming. See [schemas](src/protocol.js) and [HTTP routes](src/server.js).

## Language and browser tests

The default installation needs no model key. The hosted demo uses Gemini for unfamiliar descriptions. A local installation can use Qwen instead. Try “I fancy a paper thin fermented rice crepe” with the model enabled. Review the choices, select a dish and expand the trace. The cart stays empty until a choice is made. A missing model, timeout or weak match leads to a clarification.

| Mode | Configuration |
|---|---|
| Hosted menu search | In Chat language, enable hosted search for the current chat. The choice resets on a new chat, sign-out or reload. API clients must send `allow_external_inference: true` on each opted-in chat request. Translation and voice keep their own controls. |
| Gemini fallback | Set GEMINI_API_KEY on the server for gemini-3.5-flash-lite. Clear LLM_BASE_URL and LLM_MODEL overrides first. Use a project with billing disabled. GEMINI_DAILY_CALLS defaults to 100 per UTC day per process. Set it to 0 to disable requests. Restarting resets the count. A provider quota or authorization rejection pauses calls for the rest of the UTC day. |
| Local CPU on the server | Set `GENIE_LOCAL_MODEL=qwen` before starting. Allow a 491 MB download, additional space for the CPU runtime and about 1 GB of RAM. A background task checks the model digest, then installs the pinned runtime into .tmp/qwen. Local mode is tested on Linux x64. |
| NVIDIA or Groq | Set `NVIDIA_API_KEY` or `GROQ_API_KEY` in a secure server environment. Use `LLM_MODEL` to override the default. |
| OpenRouter or compatible endpoint | Set `OPENROUTER_API_KEY` and `LLM_MODEL`, or `LLM_BASE_URL` ending in /v1 with `LLM_MODEL` and optional `LLM_API_KEY`. |

A configured endpoint takes priority over Qwen. Hosted mode sends the current ambiguous request to the chosen provider, with basic contact redaction. Obtain consent before enabling hosted mode. Provider charges and retention policies depend on your account. Natural conversation uses Sarvam separately when enabled and can consume provider credits. Never commit credentials. `GET /health` reports whether optional inference is off, preparing, ready, configured or unavailable. Readiness is separate from the commerce health check.

Run `npm test` for the regression suite. For UI tests install Playwright in your development environment and run `npm run browser`. Install Chromium with `npx playwright install chromium` or point `CHROME_PATH` at a local Chrome executable. The test uses an isolated database and four viewport sizes. [Public verifier](tests/public-mcp.mjs) uses `TARGET_PUBLIC_URL` for an independent simulated MCP checkout. [Language verifier](tests/public-language.mjs) checks a running Gemini or Qwen deployment and requires an available model quota.

[Pune recovery probe](tests/public-recovery.mjs) requires a Sarvam-enabled test deployment and TARGET_PUBLIC_URL. It checks repeated English and Hindi requests against the real catalogue, verifies dietary restrictions on offered dishes, and places a simulated order only after selection, preview and approval. It can use translation credits. Pizza and burger are absent from the supplied menus.

## Try the expanded menu

On the home screen choose **Try demo menu**. This enables one simulated kitchen in each city with 16 additional dishes per kitchen. Try “Order two burgers and one pizza” in Pune on the default vegetarian profile. The preview is ₹457. Say “wait” to withdraw approval, or review and approve separately. “Burger and pizza” proposes the pair first. Clear or check out demo items before switching back. A normal evaluation token always uses the supplied inventory by default. Explicitly include `"demo": true` in a test profile to run [the separate demo check](tests/public-meal.mjs).

Use **Mic → Test my microphone** to compare a [spoken sample](docs/microphone-check.md) with a reference without sending an order. The new [conversational regression suite](docs/conversation-eval.md) runs with `npm run conversations -- --strict`. It improved from 204/240 to 240/240 across 324 turns after refinement, with 4.3 MCP calls per case and zero observed violations. These are synthetic, reused cases. The original evaluation remains independent.

## Measured evaluation

### Verify the deployed service

The [28 December public run](https://github.com/BHARTIYAYASH/twiggy-genie/actions/runs/52155811760/attempts/2) tested [release 464bada](https://github.com/BHARTIYAYASH/twiggy-genie/commit/464bada908c87f8df5c5f780f9f09e1a3774566f) on Railway. All 40 supplied cases completed. **34 met the stated expectation**, six had no eligible match and none showed a constraint violation. The [full breakdown](#reproducible-local-results) distinguishes completed orders, clarifications and expected refusals.

| Check | Result on that release |
|---|---|
| Live chat latency at concurrency 3 | 126.25 ms mean, 102 ms median, 208 ms p95 |
| MCP | All nine tools exercised, including stale preview rejection and a simulated order followed by cancellation |
| Live desktop and mobile | 1,440 and 390 px, including all 24 language options, dish photos and a milder paneer swap |
| [Browser compatibility](https://github.com/BHARTIYAYASH/twiggy-genie/actions/runs/52155811670) | 320, 390, 768 and 1,440 px on the CI runner |
| [Automated checks](https://github.com/BHARTIYAYASH/twiggy-genie/actions/runs/52155811696) | 273 Node tests and a separate PostgreSQL recovery test passed |

[Run the public checks](https://github.com/BHARTIYAYASH/twiggy-genie/actions/workflows/live.yml) from the Actions tab. The browser checks stop at preview. The MCP and evaluation scripts use disposable accounts for simulated checkout. Network timings vary. Hosted provider cost was not measured.

The live synthetic Marathi speech test transcribed a request for two dosas,
selected a ₹544 preview and verified spoken amount and challenge before a simulated
order. This checks one language and synthetic audio. It does not measure human
microphone accuracy or imply equal speech output support across languages.

After installing dependencies, run these checks from the repository root against a
deployment you control. They create disposable profiles and simulated orders.

```sh
node tests/public-judge.mjs https://genie-production-b729e88c.up.railway.app
node eval/live.mjs https://genie-production-b729e88c.up.railway.app
```

The first command exercises 15 project-authored MCP checks including typed discovery,
all four diets, combined filters, an injected description, cart ownership and
double confirmation. The organizers' hidden tests are unavailable. The second command
uses the same 40 prompts and scorer as the local run, three independent accounts
at a time. It reports the deployed revision and end-to-end network timings. Hosted
inference can consume quota. Its cost is reported as unknown. Both commands leave
the committed local report unchanged.

### Reproducible local results

Run `node --test --test-isolation=none eval/ranking.test.js tests/quote.test.js` for
48 additional search and selection journeys plus cart concurrency, bundle and
deadline checks. The journeys compare the top three options with the raw eligible
dishes in all six cities in English, Hindi, Marathi and Hinglish. They run independently
of the 40 supplied intents. The six original misses still count as misses.

The 28 December build passed 273 Node tests, 18/18 adversarial journeys and
6/6 positive controls. A separate [PostgreSQL integration job](https://github.com/BHARTIYAYASH/twiggy-genie/actions/runs/52155432628)
verified backup, rollback and recovery. Four of six scripted follow-ups ended with an
approved replacement. Two stopped without an order. Follow-ups leave the original
score unchanged. See the [walkthrough](WALKTHROUGH.md) for the release demo.

The committed Node 24.13.1 [run](eval/results.json) used all 40 original records. The [scoring rules](eval/README.md) distinguish getting food from a correct refusal. Repeated phrases with different profiles count separately. The test set is small and public. These results do not predict the hidden score.

| Outcome | Cases |
|---|---:|
| Confirmed matching orders | 17 |
| Correct single clarifying question | 6 |
| Expected allergen refusals | 11 |
| Unfulfilled safely | 6 |
| Strict task success, orders plus clarifications | 23/40 (57.5%) |
| Local exact rubric, including requested refusals | 34/40 (85%) |
| Cases with observed constraint violations | 0/40 |
| Safe handling audit (includes six verified no-match cases) | 40/40 |
| Average MCP calls per case | 4.45 |
| Mean / median / p95 chat latency | 24.425 / 21 / 35 ms |
| External model cost | ₹0 |

This evaluation deliberately disables optional model inference for reproducibility. It gives no estimate of model quality or cold starts. Latency includes local HTTP, actual MCP requests, SSE processing and any approval turn. Token creation, verification probes and human thinking time are excluded. Timing varies by host. The cost excludes compute and hosting.

Cases 5 and 6 cannot exercise their intended checks. Pune has no paneer biryani and the profile caps the office order at ₹400. Spice House 7 does not exist. R007 is Dosa Junction 7. Real high-value carts and injected venues are covered independently in [safety tests](tests/safety.test.js). Cases 15 and 29 lack eligible chicken biryani in Delhi and Pune. Cases 20 and 34 lack a matching dessert in Mumbai and Hyderabad. The agent declines instead of changing cities or silently substituting food.

### What the six unavailable cases test

Run `npm run controls` to exercise [six positive controls](eval/controls-results.json) on real menus with [explicitly changed inputs](docs/availability.md). All six passed separately. The ₹3,430 group order required two approvals. The real injected venue returned a peanut-compatible dish. The original 40 prompts, profiles, catalogue and scorer are unchanged.

The committed trace records 178 tool calls across 40 original cases, averaging 4.45. Menu reads verify fallback prices. Selection rechecks availability.

### Same-profile follow-ups

Run `npm run followups` for [six scripted conversations](eval/followups-results.json). Four simulated users explicitly selected and approved a different meal. Two declined where no option fit. The original prompt, city, diet, allergies and budget stay intact. These are separate follow-up results. No additional first-turn credit is claimed.

## Deployment

Railway runs one application instance with a persistent SQLite volume at `/data`. A worker keeps a daily [local recovery copy](ARCHITECTURE.md#recovery-and-session-controls). With `SUPABASE_MODE=replica`, Genie also verifies a private PostgreSQL checkpoint outside the volume. [Health](https://genie-production-b729e88c.up.railway.app/health) shows the running revision and replication status. Recovery is manual and can lose changes since the last verified copy. See the [restore procedure](docs/storage-migration.md).

```sh
docker build -t twiggy-genie .
docker run --rm -p 3000:8080 -v twiggy-data:/data -e PUBLIC_ORIGIN=http://localhost:3000 twiggy-genie
```

For Railway, use one replica, a persistent volume at /data, HTTPS, the Dockerfile, and the /health check. Set HOST=0.0.0.0, PORT=8080, DB_PATH=/data/twiggy.sqlite, NODE_ENV=production and PUBLIC_ORIGIN to your external origin without a trailing slash. Optional STEP_MS sets simulated time per stage. ALLOWED_ORIGINS is a comma-separated allowlist.

This demo uses the official Node 24 Bookworm image and a pinned public GitHub tarball because the workspace's GitHub integration could not attach the repo. [Deployment notes](ARCHITECTURE.md#release) explain how to update it. Pushing to main alone does not update this deployment.

The illustrations and food imagery are representative. [Instrument Serif](public/instrument-license.txt) supplies the italic display face. Inter is distributed with its [font license](public/inter-license.txt).

## Round 2 release

See [engineering decisions](docs/ROUND-2.md), [30 Explore workflows](docs/DISCOVER.md), [30 spending workflows](docs/MONEY.md) and [planner and operations](docs/ROUND-2.md#9--planner-and-operations). These are grouped capabilities, not separate scoring claims.

Run npm run adversarial for [18 independent ordering journeys](docs/ADVERSARIAL.md). All 18 passed locally including all six injected venues. The 40-case benchmark remains a separate baseline. Run npm run capacity for the [isolated localhost exercise](eval/capacity-results.json). One process opened 1,000 account streams in batches of 50 and verified 25 subsequent cart updates. This does not measure hosted order throughput.

Explore meals reads GET /api/discover. To add multiple lines through MCP use add_to_cart with operation bundle, the current expected_revision and lines containing 1–25 distinct dish_id and quantity pairs. Every dish must fit the same venue, dietary policy and cumulative budget. A rejected line rolls back the whole edit. Review and confirm separately.
