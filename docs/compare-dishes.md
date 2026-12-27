# Compare dishes

An assistant can fetch several menus and calculate totals, or ask the server to compare complete alternatives in a single snapshot. Prefer one read using the checkout pricing function. Compare 2–5 distinct dishes at equal quantities. Show price and ETA differences from the cheapest and fastest options. Enforce city, open status, diet, exclusions, demo access and total cap. Each dish is a stand-alone alternative, never an addition to the current cart.

Reject the whole comparison if any alternative is unavailable. Return no address, approval or restaurant description. A read must preserve existing approvals. Verify through the SDK and the commerce boundary. Remove the tool registration and handler to roll back.

## Walkthrough

Use a Bengaluru vegetarian account with ₹500 available and no exclusions. Authenticate with its bearer and call `compare_dishes` with `{"dish_ids":["D0001","D0005"]}`. D0005 costs ₹286, saving ₹57 against D0001. Compare each `extra_minutes` with zero to identify the fastest. Both zeroes can belong to different dishes. Compare two portions each to see a budget rejection. The SDK smoke test checks the price difference on the supplied data.

Scope is the bearer owner's profile plus current cart restrictions. The read needs no approval and may be retried after a transport failure. Fix invalid quantities or duplicate IDs before retrying. For a budget, restriction, location, closure or unknown dish error, search again with the same constraints and choose eligible IDs. A comparison never creates a quote.
