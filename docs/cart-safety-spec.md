# Cart safety after a change of mind

## One-minute demonstration

Use a fresh Pune vegetarian guest with the original catalogue.

1. Ask "Order spicy paneer under ₹300", then "Swap the paneer for something less spicy". Check the new ₹272 bill.
2. Ask "Make it two, but keep the total under ₹300. Don’t place the order." Two portions cost ₹544. The strict cap is ₹299, so the excess is ₹245. The cart still has one portion. Compare the offered alternatives without selecting one.
3. Ask "Actually I am allergic to dairy. Is my current cart safe?" Inspect the disabled review button and the named conflict. Say "Review cart" to verify the block still applies.
4. Choose a listed replacement. Inspect its labels and fresh quote before approval. Clear the test cart. Use profile settings for long-term exclusions.

## Measured scope

Run `npm run cart-changes`. The first run on the original implementation passed 10 of 50. After refinement the same suite passed 50 of 50. The five groups cover dairy, soy, compatible exclusions, quantity arithmetic and preserving the cart. These are synthetic paraphrases of one cart state, reused during development. They test planner and commerce behaviour directly, excluding speech recognition and translation. They are separate from the original 40 requests. Unrecognized language and incomplete catalogue labels remain limitations.

Run `npm test` for cross-client replay and recovery, and `npm run browser` for the visible warning and disabled review button.

## User journey

A Pune guest has a quoted dish. They reveal an allergy or change the number of portions. The guest needs a direct answer and the host needs consistent behaviour across tabs, voice and external assistants.

## Decision and acceptance

A chat-only warning leaves an old approval usable. Automatically deleting the meal loses group contributions and the budget. Keep the lines visible and use an atomic revision-checked restriction through add_to_cart. Only explicit restrictions tighten cart rules. Keep saved preferences separate. Expose the blocking reason in view_cart, disable review and deny both preview and placement. Invalidate old quotes even for a compatible new exclusion. Allow removal, clear and compliant swaps. Recheck labels at the commerce boundary. Menu labels cannot prove absence of cross-contact.

For a quantity edit, use the complete proposed bill and the tighter of profile, cart and requested limits. Explain an overrun using whole rupees. A negative checkout clause never authorizes a purchase. Keep ambiguous or negated edits unchanged.

## Verification and release

Freeze 50 new scenarios before implementation. Report initial results separately from subsequent regression runs and keep the supplied scorer intact. Test direct MCP, conversation state, browser and stale approvals. Use existing SQLite rules and the current authenticated tool set. No schema migration, new credentials, model calls or real payments. Check restricted carts on staging before release. A rollback must keep checkout disabled for incompatible carts until they are cleared or revalidated.
