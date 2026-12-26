# Explore meals

Start with **Explore meals** on the home screen. A fresh guest can try these flows without creating an order. The draft and shortlist live only in the open dialog. Images illustrate food categories and may differ from the exact dish. Hours and availability come from the simulated catalogue.

## Browse and narrow a menu

| # | Capability | How to verify |
|---|---|---|
| 1 | Local, open menus | Change the delivery city and reopen. Check the city and the list of restaurants. |
| 2 | Profile and cart restrictions | Save a diet and an excluded allergen. Check the shield line and the returned dishes. |
| 3 | Search across names and kitchens | Enter a word from a dish and one from its kitchen. Reverse their order. The same dish still matches. |
| 4 | Find a menu item by code | Copy the code under Kitchen details into search. |
| 5 | Cuisine discovery | In Filters choose a cuisine. Check the labels on all results. |
| 6 | Restaurant menu | Choose View menu under Kitchen details. The restaurant is selected and other filters still apply. |
| 7 | Temporary diet selection | Choose Jain and inspect the vegetarian and Jain labels. This only narrows the available menus. |
| 8 | Multiple ingredient exclusions | Toggle dairy and gluten. No result lists either. This browsing aid checks listed allergens and fish names only. Ask the kitchen about traces. |
| 9 | Spice range | Set a lower and upper spice level. Check the numeric values under Kitchen details. |
| 10 | Dish rating threshold | Select 4.5 stars. Verify the dish badges. |
| 11 | Delivery deadline | Set an ETA ceiling. Compare the estimates with the selected number of minutes. |
| 12 | Delivery radius | Choose a distance and check the kilometres in Kitchen details. |
| 13 | Per-dish ceiling | Enter a price under Dish up to. The full cart cap remains unchanged. |
| 14 | Ranking by priority | Switch between rating, price, ETA, distance and kitchen rating. Verify the ordering using the kitchen details. |
| 15 | Random pick from matches | Narrow to one cuisine and choose Surprise me. The single pick must match. Back to results restores the list. |
| 16 | Kitchen and delivery breakdown | Expand a dish to see hours and the kitchen rating. Add preparation and ride times to verify its ETA. |

## Compare and plan

| # | Capability | How to verify |
|---|---|---|
| 17 | Cross-search shortlist | Mark a dish for comparison, search again and mark two more. Open Compare. All three are retained. |
| 18 | Price and speed comparison | Compare different prices and times. Verify each premium and delay against the respective minimum. |
| 19 | Private draft | Select + Plan on a comparison. Close the dialog without adding. The original cart stays unchanged. |
| 20 | Quantity planning | Plan a dish twice, then remove one. The line total changes and the cart stays untouched. |
| 21 | One kitchen per draft | Plan one dish and inspect another restaurant. Its + Plan action is disabled. Discard the draft to unlock alternatives. |
| 22 | Combine with an existing cart | Reopen after adding. Plan shows existing items separately and includes them in the total. |
| 23 | Lower the cart cap | Enter a lower cap in Filters, build a plan and add it. Verify the cap on the updated cart. Reset clears an unsaved cap only. |
| 24 | Remaining purchasing power | Add quantities until another would exceed the cap. Verify the remaining balance and disabled increment. |
| 25 | Low-cost group menu | Start an empty plan, select diners and choose Find a mix. Check for distinct dishes from one kitchen within budget. |
| 26 | Exact group split | Select a diner count that does not divide the total evenly. The displayed groups sum to the projected full bill. |
| 27 | Combined delivery estimate | Plan two dishes with different prep times. The ETA reflects the slower dish, including the existing cart. |
| 28 | High-value warning | With a sufficiently high profile cap, draft over ₹2,000. Plan flags the two confirmations required at checkout. |
| 29 | Atomic cart addition | Add a multi-dish draft once. Verify all lines appear together and no order has been placed. |
| 30 | Stale draft protection | Edit the cart from a second client before adding. The changed revision prevents the old draft from applying. |

## Verification and limits

Run `node --test tests/discover.test.js` for the pure search, budget, grouping and splitting behavior. The browser runner can invoke `discoverChecks(page)` from `tests/discover-browser.mjs` on a new guest page with the home action ready. It exercises the real cart, checks for horizontal overflow and tests minimum target dimensions.

The authenticated catalogue supplies filtered menus with the session tag and revision. Search stays in memory. A mix uses the cheapest eligible distinct dishes from each kitchen and takes the least expensive feasible group. This minimizes the added food cost for one unit per diner. Portions and nutritional suitability are unknown. The server rechecks the current session, revision, prices, quantities, restrictions and total when applying the bundle. Only the separate checkout flow can request confirmation.
