# Twiggy Genie design

An eater in any of the six dataset cities can use chat or an authenticated MCP client to find a dish, edit a single-restaurant cart and confirm a simulated delivery. The evaluator uses exactly the same service. Preserve source IDs. Do not send payments, place external orders, expose private addresses to another user or invent inventory.

## Approaches

An autonomous model with write tools handles more paraphrases but puts irreversible steps in a probabilistic loop. A client-only demo cannot enforce ownership or expiry. I chose a bounded planner with real SDK calls and a transactional checkout. The planner can work locally without a paid key. It should ask one precise question when it cannot ground the food or an edit. User instructions delegate implementation choices. A model may assist parsing later, but no generated text can place an order.

## Boundaries

Use a Node 24 service and SQLite on one persistent volume. API, Streamable HTTP and web UI share a process. REST and MCP share validated commerce handlers. Chat uses an official SDK client over loopback and stores conversation state by account. Profiles hold diet, exclusions, INR budget and address. Default coordinates are city centres, with optional manual coordinates. A new evaluation token always gets a fresh account. Browser sessions use HttpOnly cookies. Bearer authentication is mandatory on MCP.

Validate cart changes and checkout inside a transaction. One cart revision per owner. Each preview replaces the previous one and expires after five minutes. The first attempt over ₹2,000 always challenges. A second explicit yes authorizes one retry. Editing the profile or cart invalidates the preview. Use the catalogue's open flag, never its free text, to allow orders. Filter all requested constraints against individual dishes. Travel uses Haversine distance at 24 km/h. Simulated states advance every 15 seconds. Cancellation stops when preparation starts.

## Experience

Open in a disposable constrained guest profile with the delivery city and preferences visible. Offer signup and returning login. A responsive chat composer, selectable food ideas, live cart and order history share the same page. Show actual tool outcomes, bill, delivery details and confirmation controls. Stream updates into the conversation. Offer optional browser speech and common Hinglish. Use the previous order for a repeat request, always with fresh checks.

## Release evidence

Verify the eight tools with an official client. Exercise authorization, stale and concurrent previews, unknown allergies, conflicting diet, closed venues, totals and injected text. Evaluate all 40 original prompts independently with per-case reasons, latency, calls and inference cost. Distinguish impossible requests from fulfilled orders. Verify browser workflows at desktop and mobile widths. Document limitations, test token instructions and a repeatable container release. Only deploy on existing trial credits. Public release requires a new public GitHub repository.

## Decisions from design review

Use search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order and cancel_order on /mcp. The executable schemas live in src/protocol.js. POST /api/eval/token accepts diet, allergens, city and budget and returns a bearer token. The profile budget is a hard ceiling. A user may edit it deliberately in their profile. The office order in Pune cannot meet that ceiling or the available menu, so report the missing challenge separately. A remote client provides the preview ID as its approval and must obtain human consent. Above the threshold the client must additionally send confirm_high_value after a challenge. The service can enforce request ordering, never infer what was actually said to an external assistant.
