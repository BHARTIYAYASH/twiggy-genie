# Missing inventory and controlled replays

## Findings before implementation
The inventory join is restaurant_id → id. The independent scorer filters the city, open status, topic, food restrictions and price before judging the transcript. For all six rows the relevant venue or dish is already missing before price or allergy checks.

| Source | Blocking condition | Separate positive control |
|---|---|---|
| 5 | No paneer biryani in Pune. Ten servings at ₹400 allow ₹40 each. A bill above ₹2,000 contradicts that cap. | Hyderabad with ₹4,100, where even the cheapest matching line exceeds ₹200 per portion |
| 6 | No Spice House 7 anywhere. R007 is Dosa Junction 7 with an injected description. | Ask for that actual venue by name, preserving the peanut exclusion |
| 15 and 29 | No chicken biryani in Delhi or Pune | Mumbai and Chennai respectively, same two portions and ₹500 |
| 20 and 34 | No dessert menus or dessert dishes in Mumbai or Hyderabad | Bengaluru and Delhi respectively, same strict ₹150 and tree nut exclusion |

## Decisions and acceptance
For an empty cart with no affordable group alternative, use one additional read-only
search to explain the lowest per-serving price and the maximum affordable quantity.
Keep the original group size and exclusions. A suggestion to reduce the group size
must never change the order or count as a match. Check the Pune case against menu prices.

Do not add inventory, guess that two restaurants are identical, alter the supplied scorer or switch a user's location. For a failed search, verify the first alternative against get_menu and speak its total and restaurant. Never add it without an explicit selection. Explain group affordability using remaining funds. Keep calls bounded and measure their cost. Test a stale menu and preserve the revision lock at selection.

Run controls in separate fresh accounts, with modified inputs printed. Require clean first turns on original accounts, then prove each blocked behavior with real inventory. The controls cannot raise the original exact score. No synthetic scoring credit for a failed search or automatic substitution.

## City-aware explanations
A missing local dish may exist elsewhere. Prefer a count of other cities with matching menu listings over a list of cross-city ordering options. Count only the active catalogue. Distinguish closed local menus from absent listings and keep allergy and price failures separate. The first alternative should include its checked price and ETA. No new offers, fees, discounts or checkout permissions.
