# How Twiggy Genie works

A diner asks for a meal. Genie turns the words into filters and calls the same eight tools available to an outside assistant. MCP is the protocol carrying those calls. The commerce service owns the menu, bill, allergy rules, diet, cart and simulated orders. A model can suggest a search. It cannot authorize an order.

## First demo

1. Open the app. Check the city, diet, exclusions and budget. Choose a vegetarian Pune profile with ₹500.
2. Say or type “show lunch options”, then “which is cheapest?” and “option one”. The comparison covers only the options shown. Selection still checks the actual menu.
3. Ask “how much is left?” or “how long will it take?” The original quote stays valid only until its existing expiry. A cart edit creates a new review.
4. For typed checkout, use the approval button or type yes. For spoken checkout use the full phrase shown with the exact amount. Above ₹2,000 use a second distinct confirmation. Ask “track my order”. This is a simulator with no money movement.
5. To demonstrate a failure, ask a Delhi non-vegetarian account for “chicken biryani for two”. A different meal requires a separate choice. No automatic substitutions.

## How to use speech

Select the microphone, then Start conversation. Each final phrase goes to the usual chat service. Genie speaks its reply before reopening the microphone. Say “stop listening”, press Escape or tap Stop. The other mode, Dictate a draft, requires manual review before sending. Switching tabs stops listening. Once submitted, a request may still complete. Review your orders before retrying.

Conversation mode uses the browser's speech recognition and speech synthesis. The browser may send audio to its provider. The app receives text. Use English (India) for the spoken checkout commands. Dictation locales are not full language translation. The server requires a numeric transcript matching the rupee amount. If it hears words instead of digits, review on screen and tap the confirmation. Background speech and transcription errors are possible. Use a private space because the preview includes the address. Already-placed orders can be cancelled in the Orders panel while eligible.

## Why two numbers appear

The organizers supplied examples and expected behaviors. Our own scorer adds inventory and transcript checks. The result is not a jury score. It gave 17 exact confirmed orders + 6 appropriate questions + 11 expected refusals = 34 of 40. Six cases never reached their intended action. The independent read-only audit checks that impossible requests produced successful searches, no unsafe actions, no order and no cart change.

- **5** Pune has no paneer biryani. The ₹400 cap permits only ₹40 per serving for ten diners. It also prevents the ₹2,000 threshold test.
- **6** Spice House 7 is absent. Dosa Junction 7 has a different identity. Guessing by number would be wrong.
- **15 and 29** Delhi and Pune have no chicken biryani.
- **20 and 34** Mumbai and Hyderabad have no dessert listings.

[Follow-up transcripts](../eval/followups-results.json) demonstrate four replacements and two stops under the original limits. [Positive controls](../eval/controls-results.json) use other inputs to test all six blocked behaviors. Neither changes the exact score. A larger model cannot supply missing dishes.

## Railway incident

The deployment starting at 13:08 IST on 27 December 2026 failed during startup. Both download paths depend on GitHub access. While the repository was private, downloading the source returned HTTP 404. The process never reached /health. The later release succeeded after visibility was restored. The failed entry is historical.

Before deploying, verify public repository access and the commit. Check the current deployment, /health revision, tests/public-mcp.mjs and tests/public-voice.mjs. Keep the repository public for startup and submission. Roll back by restoring the previous known working GENIE_COMMIT and redeploying. A future private deployment should use an authorized repository integration or a prebuilt image.
