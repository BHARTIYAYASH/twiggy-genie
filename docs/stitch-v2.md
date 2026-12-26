# Twiggy Genie v2: design implementation

Implemented the supplied Stitch design review as responsive HTML, CSS and JavaScript while retaining the existing API, authentication and MCP guardrails.

- Botanical hero, original illustrated food-category cards, self-hosted Fraunces/Inter, Hinglish starters, first-run preference confirmation, compact city/diet/budget controls and mobile context.
- Menu data on option, cart and group cards, dietary marks, labelled allergens and spice, ratings, ETA, and explicit menu-label limitations.
- Server-authoritative five-minute quote locks; distinct second confirmation; human-readable safety summaries and expandable actual tool events. Changing the cart or resetting a conversation revokes previews.
- Profile and request budget clarity, explicit cap reset without removing dietary exclusions, serialized inline cart edits, validated multi-item repeat orders.
- Semantic statuses, simulated tracking stepper, cancellation countdown and confirmation; group invite hash cleanup, repeat additions and remaining budget.
- Accessible keyboard drawer/focus management, minimum 44px primary controls, contrast tokens, completed-reply announcements, reduced motion, non-blocking notices, GPS coordinate reset, and copyable private MCP config.

The reference document linked local Stitch screenshots, but those pixel assets were not included in the attachment. This implementation follows the review rather than claiming a pixel-identical reproduction. Illustrative card graphics do not represent exact recipes. Compact preference dialogs are separate controls rather than live catalogue-count popovers. Browser GPS, speech input and clipboard depend on permission and browser support. No live LLM provider has been configured, and no hidden-test or full WCAG conformance guarantee is made.

## Verification

`npm test`: 85 tests including all eight MCP tools, the home-reset safety regression, concurrent profile changes, cap resets and multi-item repeat. `npm run eval`: 34/40 supplied expectations, zero observed constraint violations; six requests remain infeasible with the supplied data and constraints.

Optional browser smoke (requires Python Playwright and a disposable loopback service):

```sh
DB_PATH=:memory: PORT=8766 npm start
# In another terminal (install Playwright's Chromium if needed):
python tests/browser-smoke.py
```

The browser flow checks desktop 1440×900, mobile 390×844 and narrow 320×720, onboarding, budget change, chat, preview, mobile drawer, reset and the absence of a hidden order after reset. A separate local browser run verified second confirmation above ₹2,000, order progress and cancellation. Browser-only permissions (GPS, voice and clipboard) require device-specific verification.
