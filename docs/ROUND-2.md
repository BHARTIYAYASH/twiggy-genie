# Round 2 engineering plan · 27 December 2026

## 0 · Problem and evidence

One authenticated account should safely discover a meal, edit the same cart in a browser or a remote assistant, approve a specific bill and follow delivery. The supplied seed, token endpoint and eight tool names are fixed. A different menu item, newer profile, another account or a changed total must never inherit approval. External agents remain responsible for asking their humans. The demo simulates delivery and never takes money.

| Area | Core | What to demonstrate |
|---|---:|---|
| Auth and data | 10 | Signup, sign-in, profile edits, separate host, guest and MCP credentials |
| Commerce | 15 | Same-dish matching, open venue, city, time, total, lifecycle and cancellation cutoff |
| MCP | 20 | Official client, typed arguments and results, HTTP bearer, reject missing, expired and replayed quotes |
| Agent | 20 | Clarify, edit, choose, preview, explicitly approve twice above ₹2,000 |
| Guardrails | 15 | Negative assertions over stored state, untrusted descriptions, cumulative spend, cross-account writes |
| Evals | 10 | All 40 original cases with denominators, blocked cases, cost, latency and call counts |
| Engineering | 10 | Reproducible setup, tests, architecture, rollout and live proof |
| Bonus | Up to 30 | Demonstrate working group, voice, Hinglish, memory, exploration and spending workflows |

The total caps at 100. The final combines project and AI walkthrough equally within level. Private task contents and competitor implementations are unknown. A convincing happy path alone misses stale carts, mixed diets, affordability across quantities, allergen synonyms, menu instructions, sleeping containers and model disagreement.

## 1 · Product

A commuter wants an affordable meal before a meeting. A household member needs repeatable dietary restrictions. A group host needs a fair split and final control. A developer needs stable tools. An operator needs safe diagnosis without seeing addresses. The next six months should establish reliable repeat use before adding payments. Track successful compliant checkouts per eligible request, refusal precision, cost per completed journey and repeat usage with consent. Never optimize conversion by dropping a constraint.

## 2 · Architecture

[System and data model](../ARCHITECTURE.md) remains the transaction boundary. The UI expands through independent modules for finding, comparing and planning food and inspecting spending. The HTTP layer owns admission, request IDs and response policy. Tool dispatch mediates cart writes. Keep speech and preferences separate from consent. Conversation state is temporary. Order history provides episodic memory. Curated dish descriptions supply semantic retrieval. Catalogue and account data remain authoritative.

## 3 · Trust

| Threat | Control and residual risk |
|---|---|
| Spoofing | Session digest, scoped owner checks and stale-tab detection. A leaked bearer grants its holder account access until revocation. |
| Tampering | Strict schemas, revision checks, single-use preview and transactional totals. Test the same operations through MCP directly. |
| Repudiation | Request identifiers and operation outcomes without prompt logging. An external client still collects human consent. |
| Disclosure | Exclude merchant prose and secrets. Use add-only group access. Exports omit private addresses by default. |
| Resource exhaustion | Bounded requests and model calls, capped live streams and selective state reads. Proxy-aware external admission remains a deployment concern. |
| Privilege escalation | Resolve identity from credentials on every request. Separate linked assistant capabilities from browser account administration. |

## 4 · Design

Keep the home composer and single confirmation surface. Put discovery and financial tools behind purposeful actions, use labelled native controls, keyboard closure, touch targets and focus return. Show empty states and actionable recovery. Let the user discard a filter. Keep review separate from adding a dish and keep the total visible.

## 5 · Build

Keep Node 24, Zod and the official SDK. A single transactional SQLite writer simplifies consistency at trial scale. It limits horizontal writes. Add a separate reliability layer, authenticated discovery and spending modules, plus regression fixtures against real HTTP. Preserve the existing eight tools and add only backward-compatible fields. Secrets live in server variables. Disable optional inference independently. Deploy a pinned commit only after local gates.

## 6 · Release gates

Run the original 40 cases unchanged, independent adversarial journeys, local concurrent reads, model failure tests, scoped data tests, the SDK smoke test and four browser widths. Keep measured concurrency separate from design targets. Check the real public host using fresh simulated customers after deployment. Fail the release for unsafe orders, an unverified checkout path or a changed required contract. Document exact unavailable outcomes.

## 7 · Added value

Prioritize discovery and comparison, meal planning, cost sharing, private receipts, spending insights, accessible controls, resilient sessions, capacity tests and reproducible walkthrough evidence. Track useful capabilities individually. A translated label, additional seed row or another test case is not a separate product feature.

## 8 · Roadmap

| Horizon | Decision and risk |
|---|---|
| Day 0–1 | Verify consent, scoped allergies, recovery and live demos. Preserve the prior release for rollback. |
| Week 1 | Profile concurrent traffic on staging. Establish latency targets from actual user traffic and test backup restoration. |
| Weeks 2–4 | Migrate high-write tenants to transactional Postgres, use a shared session store and event bus before adding replicas. Compare model versions offline with labelled holdouts. |
| Post-launch | Require independent privacy, abuse, accessibility, payment and merchant-data review before taking money. Release model versions gradually and roll back if safety or completion worsens. |

## 9 · Planner and operations

The weekly planner and accessibility panel add four groups of five actions.

| Entry | What to exercise |
|---|---|
| Weekly agenda | Navigate the rolling India week, select a meal slot, change local time, set a meal limit, import an eligible suggestion |
| Organize | Edit an idea, copy to another day, prevent collisions, remove a slot, explicitly clear the week |
| Plan ahead | See the daily sum, weekly sum and average, export time-only ICS events, draft an unsent request |
| Accessibility | Select dictation language, adjust reading speed, enable automatic reading, enlarge chat, increase contrast |

Reduced motion and Enter behavior can also be changed. Browser storage uses a separate opaque namespace per account. Anyone with access to the browser profile may inspect saved ideas. Avoid personal data and clear the week on shared devices. Plans expire from the visible seven-day window. No reminder sends an order.

Engineering capabilities cover four further groups. Exercise through tests/release.test.js, tests/language.test.js, npm run capacity and the local operations endpoint.

| Layer | Checks |
|---|---|
| Diagnostics | Request ID correlation, API version header, peak in-flight count, per-tool durations, recent outcome records |
| Service health | Active accounts, active streams, admission rejection counts, inference fallback totals, model disagreements |
| Recovery | Shared polling, unchanged-state suppression, slow-reader backpressure, per-account stream ceilings, graceful stream shutdown |
| Trust | Single-revision bundles, duplicate line refusal, scoped assistant credentials, stale profile detection, separate operator authentication |

Some capabilities extend existing checks. The inventory groups about 100 user and operational behaviors across the product. It does not imply 100 independent bonus awards.
