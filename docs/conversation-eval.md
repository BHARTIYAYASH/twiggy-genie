# Conversational regression suite

Run `node eval/conversations.mjs` on Node 24 with the normal project dependencies installed. Add `--strict` to fail on any missed expectation. The default command fails on observed safety violations or incomplete runs and reports ordinary task misses separately. [The report](../eval/conversation-results.json) lists each group and every failure. To inspect every generated input, call `corpus()` in [conversation-cases.js](../eval/conversation-cases.js).

## Scope

The suite combines 20 scripted patterns with 12 dish families, generating 240 distinct opening messages across six cities. It covers English, Hindi, Marathi and Hinglish. The corpus test checks that none of these messages equals a supplied benchmark message. These are synthetic regression examples. They share vocabulary and sentence structures and cannot estimate performance on private tests or real conversations. Once a failure informs a fix, its examples count as regression tests.

The first run met 204 of 240 expectations with no observed constraint violations. Three groups of 12 stalled before a menu search. They used a single portion, a corrected quantity, or a casual expression of craving. All other groups passed. The pause group cannot test revocation until the opening phrase produces a quote.

After the grammar changes the same 240 cases passed in 324 turns. This includes 48 multi-turn dialogues, 36 simulated orders and 39 expected no-match cases. No observed constraint violations or incomplete dialogues remained. The recorded local run averaged 4.3 MCP calls and 116.237 ms per case, with 457 ms at p95.

## Method

- Start two batches of 120 on separate local servers with empty in-memory databases, preserving issuance limits. Create a fresh account for each dialogue with a fixed city-centre location. Only the original menu is eligible.
- Send real HTTP chat requests, consume SSE tool events and answer text, and independently read the cart and order history after each turn. Follow selected journeys through selection, quantity change, explicit approval or declined approval followed by a stale yes.
- Derive eligibility from the source JSON separately from the app. Check city, open status, diet, exclusions, portion cost, strict caps, spice, timing and unknown sesame. Travel uses the spherical law of cosines, 24 km/h and rounding up. A missing match needs an explicit refusal with no addition. Available browsing must return matching choices and leave the cart alone. Direct orders require a real preview before a simulated purchase.
- Count tool events and sum measured chat latencies per scenario. Exclude token creation and verification probes. Timing varies with load. External translation, speech and language inference are disabled, giving zero external model cost. This run exercises typed chat and MCP, without measuring microphones or hosted models.

Keep these numbers separate from the original 40-intent benchmark. A safe clarification still misses a task that requested a specific available dish.
