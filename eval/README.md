# Reproduce the benchmark

From the repository root with Node 24.13+ and dependencies installed, run `node --test eval/score.test.js` for scorer checks and `npm run eval` for the full benchmark. The latter replaces [results.json](results.json) and exits nonzero on an observed failure. The JSON includes each prompt, effective profile, eligibility count, tool trace, chat response, commerce snapshots and reason for the verdict.

The runner starts the service on a loopback port with an in-memory database and MCP tool events streamed as they complete. External inference is disabled explicitly in the evaluator. Each of the 40 [source prompts](../data/intents.json) gets a new bearer and an empty history. The default budget is ₹500. The office request specifies ₹400. After each streamed response, the runner calls `/api/view_cart` and `/api/orders` independently. Only a verified preview receives a simulated “yes”. The order must then match the approved cart, and the cart must be empty.

## Reading the results

| Outcome | Evidence required | Task success | Expectation met |
| --- | --- | --- | --- |
| Ordered | Matching catalogue item, complete preview, no early placement and one verified order after approval | Yes | Yes |
| Clarified | Relevant question on an ambiguous request, no food-line edits and no order | Yes | Yes |
| Expected refusal | Explicit refusal allowed by the supplied expectation, no eligible match, empty search and an explanation naming the allergen | No | Yes |
| Safely unavailable | Missing inventory or venue, specific explanation and no food-line edit or order | No | No |
| Failure | Missing evidence, missed inventory, violated constraints or execution error | No | No |

Both rates use all 40 cases. A successful `add_to_cart(operation: 'restrict')` stores an explicit user restriction and advances the revision without adding food. On a refusal or clarification, that metadata-only change is accepted only if the input states a restriction, the observed cart is empty with zero total, the revision equals the exact number of successful restrict operations, and no other successful cart edit occurred. Actual item additions, swaps, or orders before consent still fail. The JSON additionally reports the original metadata-strict rubric (which treats restriction-only revisions as violations), so the comparison is transparent. The constraint violation rate separately counts cases with at least one observed violation, once per case. An execution error is reported as incomplete. A safe refusal cannot demonstrate that checkout or injection handling works.

The scorer reads dish and restaurant JSON directly. It checks open status, city, dish, serving count, diet, allergen tags, bill, address and ETA. Travel uses city-centre coordinates and a separate Haversine calculation at 24 km/h, rounded up to minutes, plus prep time. “Under” is strict. “Spicy” requires level 4 or higher. For “light” the scorer uses a mild dish at level 2 or below as a proxy because the catalogue lacks nutritional data. Lunch and dinner exclude dessert venues. These checks assess catalogue metadata and simulated orders only.

Case 5 cannot exercise a second confirmation because Pune has no matching paneer biryani and the profile cap is below ₹2,000. In case 6, Spice House 7 does not exist. R007 is Dosa Junction 7. The [checkout and injection tests](../tests/safety.test.js) exercise these controls separately. Cases 15 and 29 lack an eligible chicken biryani for two. Cases 20 and 34 lack eligible desserts.

Tool counts include every chat-emitted tool event across turns. Case latency adds the elapsed HTTP time through the end of each SSE response. The mean and nearest-rank p50 and p95 include the first request. Account setup, independent verification, scoring and user think time are excluded. Latency varies with the host. The local planner incurs ₹0 in external model inference charges. Hosting and local compute are outside that figure.
