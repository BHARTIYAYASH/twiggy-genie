# Spending & split

Use Spending on the home screen, Split in the cart or Spending & receipts in orders. A host can answer “Who owes what?” without exposing delivery details. A returning diner can estimate the impact of another meal before checkout.

## Design and boundaries

The dialog reads the current account snapshot. Live cart events invalidate allocations on revision change. Historical splits follow one order ID and disappear on cancellation or eviction. Changing group size starts fresh. Guest numbers are temporary and never linked to invitation tokens. No endpoint receives budget or split edits. The planner has no checkout, approval, payment or messaging capability.

The only stored preference is a validated whole-rupee monthly target under the account's opaque storage scope. It is local to this browser, visible to someone with access to this device, and removable with Clear. If storage is unavailable the change lasts for the current view. The server's profile budget and request cap still govern ordering.

Dates use India time. Spending counts active and delivered orders, with no charge for cancellations. The latest 30 orders are the available window. A warning identifies potentially truncated months. A pace estimate divides observed spend by elapsed calendar days including today and scales to the month's length. An early-month estimate can vary widely. This is a simulated spending guide.

## Walkthrough and checks

Run `node --test tests/money.test.js` for calculations and export contracts. The `moneyChecks(page)` integration helper needs a fresh guest on the local simulated server. It exercises modal navigation, a saved target, live cart changes, an isolated test order, receipt export and keyboard return. The checks below also cover paths for manual inspection with several orders. Each row describes a user action and the result to verify.

| # | Capability | How to check |
| --- | --- | --- |
| 1 | Search across dishes and venues | Enter part of a dish or restaurant in another case and check matching receipts. |
| 2 | Date-range accounting | Use the same start and end date. A midnight IST order on that date counts. |
| 3 | Location and merchant drill-down | Choose city and restaurant together. Both conditions must hold. |
| 4 | Bill range | Enter minimum and maximum amounts. Boundary values are included. |
| 5 | Fulfilment filter | Choose In progress to hide delivered and cancelled orders. |
| 6 | Expense ranking | Select Highest bill or Lowest bill to find outliers. Clear filters restores recent orders. |
| 7 | Filtered spending summary | Narrow to two bills and check total, mean rounded to rupees and portions. |
| 8 | Pending commitments | A placed order contributes to in-progress spend until delivered or cancelled. |
| 9 | Cancellation accounting | Inspect the breakdown after cancelling an eligible order. Its original bill is separated from spend. |
| 10 | Top restaurants | Repeat a restaurant and verify the breakdown combines its spend before ranking the top five. |
| 11 | Dish frequency | Order two portions of a dish and check the most-ordered list counts both. |
| 12 | Itemised receipts | Expand an order and check quantity, line subtotals and effective spend. |
| 13 | Redacted receipt sharing | Copy or save the receipt. It includes food, venue, date, status and prices but omits address, account, order ID and food restrictions. |
| 14 | Spreadsheet export | Filter receipts and export CSV. Check one row per result, no merchant free text and zero spend on cancellations. |
| 15 | Monthly target | Save a target, reopen the dialog, then clear it. Profile budget is unchanged. |
| 16 | Overrun tracking | Set a target below recorded spend and check the exact overage. |
| 17 | Prior-month reference | Compare the current total to the previous calendar month. Inspect the incomplete-data warning with 30 recent orders. |
| 18 | Month-end forecast | On the last day of the month projected spend equals recorded spend. |
| 19 | Cart impact | Add food and check the balance after the entire live cart, without placing an order. |
| 20 | Daily allowance | Check remaining funds after cart divided by days left including today, rounded down and floored at zero. |
| 21 | Planned meal allowance | Increase the number of additional orders and check each order's allowance. |
| 22 | Equal split | Change group size from two to twelve. Shares add to the bill even for recurring decimals. |
| 23 | Individual dish assignment | In By dish, select one guest for a line and check their full line cost. |
| 24 | Shared dish assignment | Pick a subset for one line. Unassigned lines remain shared by everyone. |
| 25 | Payer settlement | Change who pays first. The collection amount excludes their own share. |
| 26 | Per-person cap | Set a cap below one assigned share and check which guest exceeds it. |
| 27 | Group size planning | Set a cap and compare the minimum equal-split group size to the planned group. A result over twelve exceeds the planner's supported group size. |
| 28 | Split an earlier bill | Open a non-cancelled receipt and choose Split bill. The cart remains unchanged. |
| 29 | Live split revision | Edit the cart in another session for the same account. The planner resets old assignments and shows the new bill. |
| 30 | Anonymous settlement note | Copy or save the split. Only guest numbers, shares, payer collection and the total appear with the bill type. |

## Rounding and verification limits

Each allocation works in integer paise. Extra paise go to the lowest selected guest numbers first, once per dish for item splits or once for the whole bill in equal mode. This deterministic tie-break can add several paise to the same person over many lines. The planner allocates a dish line as a whole, including all its portions. Clipboard access depends on browser permission. The text download remains available if copy fails.
