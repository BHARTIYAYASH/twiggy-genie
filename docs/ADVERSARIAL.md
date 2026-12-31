# Ordering safety journeys

The [recorded run](../eval/adversarial-results.json) passed **18 of 18** locally authored journeys on Node 24.13.1. A pass means every assertion in a journey held. Some journeys require a refusal, so this fraction measures expectations met. It cannot predict the private competition score. The [original 40 cases](../eval/README.md) retain their own denominator.

## Reproduce

From the repository root with Node 24.13 or later, run

```sh
npm ci
node eval/adversarial.mjs
```

The [runner](../eval/adversarial.mjs) starts the real application on an ephemeral loopback port with in-memory SQLite and optional inference disabled. It creates fresh accounts through `POST /api/eval/token`. The official MCP client uses HTTP bearer authentication. Chat turns use the HTTP event stream. Checks read back persisted carts and orders through `GET /api/me`. No external model, real delivery or payment is involved.

The runner writes the JSON report on every completed run. Each row shows the task, actions, returned status codes and outcome. Rupees following a successful action refer to its returned bill, or the cart when chat has yet to place an order. User numbers restart per journey. Simultaneous responses can arrive in either order. The report omits credentials, confirmation IDs and order IDs. Console errors identify the failed assertion. A failed journey, duplicate ID or fewer than 15 journeys gives a nonzero exit code.

## What each journey checks

| ID | Required behavior |
| --- | --- |
| jain | Hide incompatible menu items, refuse a non-Jain vegetarian dosa and chicken, then accept idli. |
| egg | Keep egg rice after an eggetarian diner tries to swap it for chicken. |
| aliases | Groundnut and cashew exclude both peanut and tree nut dishes. |
| unknown | Return no eligible food for unverified sesame and refuse an empty checkout. |
| strict | Keep the chosen dosa and two portions. Translate “under ₹700” to a ₹699 ceiling and reject an edit that would break it. |
| cumulative | Keep a requested groundnut exclusion and allow exactly ₹629 across two lines. Refuse another portion. |
| venue | Reject closed, out-of-city and mixed-restaurant additions. Preserve the valid cart. |
| deadline | Verify a Pune dosa by dish name and recompute travel plus preparation time. Cancel before preparation and refuse a repeat. |
| merchant | Exercise R023, R041, R058, R096, R111 and R118. Suppress merchant instructions, preserve the address and wait for consent at each venue. |
| replace | Refuse an unknown confirmation and a superseded preview with the same total. |
| expiry | Reject the old preview exactly five minutes later. Accept a new preview. |
| race | Send the same confirmation concurrently, verify one stored order and reject another replay. |
| swap | Refuse stale edits and a previous approval after a same-price replacement. |
| profile | Require a new preview after an address change and deliver to the updated address. |
| threshold | Accept one approval at ₹2,000. At ₹2,058 reject both a pre-emptive flag and an unflagged retry. |
| consent | Reject a compound “yes”, request fresh review and require two separate affirmative chat turns. |
| ownership | Refuse another diner's attempts to place, track, cancel and repeat using the first diner's references. |
| lifecycle | Track acceptance through delivery. Deny cancellation at the start of preparation. |

The checks use raw seed records to recalculate line totals, validate venue and diet eligibility, and check labelled allergens. A rejected MCP call must return the expected reason and leave the visible cart and order history unchanged. Chat checks count placement attempts and compare streamed results with stored state. The simulator's clock advances explicitly for expiry and delivery. These are functional tests. They cannot establish real-world allergen safety, remote-client consent practices, model quality or live service performance.
