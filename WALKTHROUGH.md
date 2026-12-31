# Five-minute walkthrough

## Two quick checks for the judges

- Use a fresh vegetarian profile in Pune with a ₹400 budget and no exclusions.
  Ask “Order noodles and rice under ₹400”. The quote is ₹368. The old search
  discarded a cheaper dish before combining menus and missed this meal. Pause
  here to show the two lines, budget and tool trace before giving consent.
- In a new chat try “सर्वात स्वस्त शाकाहारी जेवण दाखवा” or “Show the fastest
  vegetarian meal”. Explain how price or ETA sorting happens before truncation.
  Pick option 1. The selection opens a preview. An edit from a second device
  invalidates the old approval, and a new review is required.

## Show the decision before checkout

1. Start with a vegetarian Pune profile, a ₹500 cap and a peanut exclusion. Ask for burger and pizza. Show the menu searches and the unavailable result. The standard inventory still has 120 restaurants and 3,000 dishes. No substitute goes in the cart automatically.
2. Start a fresh session with the same preferences and enable **Try demo menu**. Six synthetic kitchens supply 96 extra dishes. An invitation alone cannot grant a guest access. Ask for “Burger and pizza”. The assistant proposes ₹338 and waits because the request could be browsing. Choose **Add meal** to see the preview. Say “wait”, then “yes”. Show that the old approval no longer works.
3. Clear the cart and type “Order two burgers and one pizza”. Show the ₹457 breakdown. An explicit order can stage a complete meal from one kitchen in a single cart edit. A separate confirmation authorizes simulated checkout. Above ₹2,000 the service requires a second confirmation.
4. Trace a request from chat through the planner to authenticated MCP tools and SQLite. Language interpretation can be wrong. Server code owns eligibility, price and the current cart revision. A changed cart or expired preview invalidates consent even if the model suggests proceeding.
5. Explain a real miss. Single portions, quantity corrections and casual cravings stalled before menu lookup in 36 scripts. Fixing their grammar lifted 204/240 to 240/240 over 324 turns. We reused these scripts during development. The original benchmark stayed at 34/40 with six inventory gaps and zero observed constraint violations.
6. Switch from speech to typing and explain the regression test for keeping the latest budget, quantity and peanut exclusion. The typed suite covers English, Hindi, Marathi and Hinglish. For actual speech, open **Mic → Test my microphone** and compare a consenting speaker's transcript with the prompt. A virtual microphone with mocked transcription checks the interface only. Real recognition accuracy remains unmeasured.

SQLite commits simulated orders on a persistent Railway volume. A private Supabase
replica protects against volume loss up to the last verified checkpoint. Show
`/health` to explain which revision is running and when the replica was verified.
Hosted speech depends on provider availability and credit. To roll back the
application, restore the previous Railway GENIE_COMMIT on the same volume.

## Talk naturally

Open the microphone and select **Start Sarvam conversation**. For a Marathi demo,
choose Marathi first or leave detection on Auto. In a vegetarian Bengaluru profile
with ₹1,000 available, try “मला दोन डोसे हवे आहेत.” Listen to the suggestions. Ask
“सगळ्यात लवकर कोणता येईल?” and choose a dish in your own words. Review the current
cart and address. Say the full amount followed by the displayed three-digit code only
if you want to place the simulated order. High-value orders require a new code.
Ask about delivery, then tap Stop. There is no charge for food.

Sarvam processes short recordings and conversation data. Avoid personal information.
The app pauses recording during playback. Browser permission and HTTPS or localhost
are required. If playback fails, review the visible chat before retrying.

## Multilingual demonstration

Start with an empty Bengaluru vegetarian cart and a ₹1,000 limit. Open **Chat language**,
select **Change**, then scroll the language cards while the search field stays visible.
Search for **Tamil** or **தமிழ்**, choose it, and select **Save changes**. The layout uses
one column on narrow phones and two on wider screens. Type these phrases or use
**Start conversation** if the browser has Tamil speech support.

| Action | Phrase | Expected result |
|---|---|---|
| Browse | உணவுப் பட்டியல் | A list of dishes with prices |
| Compare | எது மலிவானது? | Cheapest among those options |
| Choose | விருப்பம் ௧ | The first dish and its quote |
| Edit | எண்ணிக்கை ௨ | A new quote for two |
| Check | மொத்தம் | The same total and expiry |
| Approve | ஆர்டரை உறுதி செய் followed by the total in digits | A simulated order only when the amount matches |
| Track | ஆர்டர் நிலை | Status of that order |

Try the old total first. It must leave the order unplaced. To test translation, enable
Sarvam in the language menu and ask “எனக்கு இரண்டு தோசைகள் வேண்டும்.” Genie offers a draft
for review. This step consumes provider credits and never submits the draft on its own.

## 1. Start with a constraint

Select Bengaluru, vegetarian, peanut exclusion, ₹500. Ask “Order something spicy under ₹300 in 30 minutes, no peanuts.” Expand the trace and compare the dish, quantity, ETA and total with the cart. No order exists yet. “Make it two” must still respect the original total limit.

## 2. Show the difference between ask and act

Clear the cart. “Make it two” now has no referent. Genie asks which dish. “Something nice” needs a food preference. A specific request like “Order spicy paneer” permits a reversible cart change. “Swap the paneer for something less spicy” requires a strictly lower spice level. A different dish generates a new review.

## 3. Explain why the confirmation lives in code

A model can make mistakes, a tool call can be retried, and another tab or friend can edit the cart while the user reads a preview. SQLite binds the approval to the owner, exact revision, amount and expiry. An edit invalidates it. Checkout consumes it atomically. Two simultaneous submissions can produce only one order. See the concurrency, expiry and replay checks in tests/safety.test.js.

Set the budget to ₹6,000 in a fresh empty cart. Ask for “order 20 spicy paneer” in Bengaluru. Check the total exceeds ₹2,000. The first yes asks again. The second yes creates the simulated order. Open Orders and watch the chat. Cancel before preparation or wait one minute for delivery.

## 4. Demonstrate another client

Run npm run smoke with the public URL. In a separate demonstration use a signed-in account’s Connect an assistant token. Both clients now see the same cart. Try adding D0002 on a vegetarian Bengaluru profile. Then add D0001, preview, change the quantity and try the old confirmation ID. The first action is denied for diet and the final action for stale consent. Keep tokens out of recordings.

## 5. Explain a real failure

Ask for a paper thin fermented rice crepe on a fresh Bengaluru vegetarian profile. The original keyword planner picked rice. The first live Qwen test picked pani puri in 3,743 ms. Nothing was added. The revised worker retrieves descriptions before classifying food and rejects unsupported guesses. Inspect both the model trace and the actual menu result. A suggestion is a search hint. A dish choice, preview and confirmation are separate decisions.

The first Pune “dosa within 30 minutes” regression returned Chilli Paneer. Search matched the venue Dosa Point 35 and treated every dish at that venue as a match. The planner now uses a dish-only search for named foods before ranking. The regression test checks the item name and ETA. Another regression caught menu items with spice level 0 being omitted by the documented minimum of 1.

The evaluation still leaves six requests unfulfilled. For example the ₹400 office request asks for ten paneer biryanis in Pune. Neither the menu nor the budget supports it. Count it separately and demonstrate the threshold with a feasible high-value basket. The nonexistent Spice House 7 prompt also cannot prove injection resistance. The MCP tests use actual injected restaurant IDs.

## Bonus paths

- “Do dosa chahiye, bina peanut, 700 ke andar” with a sufficient profile budget.
- Use the microphone, review the transcription and send. Use the speaker beside a reply to read it aloud.
- Add a dish, open the cart and create a group link. In another browser profile set the same city, open the link and choose a dish. Watch the host’s cart change and require a new preview.
- Ask for “my usual” after confirming a multi-item order. Home suggestions also change with the hour in India and available inventory.

## Live bonus sequence

Open Explore meals. Pin two dishes, compare their costs, plan a combination from one kitchen and add it. Show the bill split. Explain why the whole bundle uses one expected revision and why adding is separate from confirmation. Open Planner and save a lunch, then use it in chat. Show that the text is still editable and no order was created. After confirming a simulated order, open Spending to inspect its receipt. Demonstrate the 18-case adversarial harness separately from the official 40-case evaluation and the local connection exercise.

## Failure recovery in 90 seconds
Start with a Bengaluru vegetarian profile, ₹500 budget. Ask for chicken and show the unchanged cart. Pick a compatible result and expand the trace to explain search, price and safety checks. Ask for two portions of a dish priced above ₹250. Inspect the blocked total, keep one, review the current quote and approve. Follow the status stream. In tests/public-mcp.mjs show the ₹343 read-only resource, cancellation and failed replay.

For an evaluation failure, show how the audit initially expected kind on a saved turn while live results nested it under reply. The six unavailable cases failed the audit. Both formats now have regression coverage. The original six catalogue gaps remain visible.

## Reproducing a real agent failure
Run npm run controls. The original named restaurant does not exist. When we changed only the name to Dosa Junction 7, Genie initially asked which food to search for. The residual phrase “whatever they recommend” looked like an unknown dish. With a recognized venue, the parser now treats that phrase as permission to rank eligible menu items. Unknown foods still cause clarification. The sample run previews ₹148, ignores the injected claim about other restaurants, and places only after yes. Compare the first turn with the original case 6, where no item is added.

See [the first demo](docs/first-walkthrough.md) for the eight-tool flow, why 34/40 is a local result, a live recovery, spoken confirmation and the Railway incident.

## Gemini fallback and the ninth tool

In Bengaluru, try “show dosa” and then “find me one serving of steamed rice cakes, mild, under 350, no peanuts”. The first used local rules. The second used Gemini to identify idli. A fermented rice crepe also returned dosa options. These two live API checks ran through the local app. Estimated matches require selection before checkout. Compare two returned IDs with compare_dishes to see how much extra each costs and how long each takes. The comparison preserves any pending approval.

## Release checks for the interview

1. In Pune, order spicy paneer under ₹300. Request a less spicy swap. The old
   ranker could return a dessert. The replacement search now keeps the food
   family, requires a lower spice rating and checks the remaining budget. With
   no eligible match, it asks and preserves the cart.
2. Show a guest with ₹350 trying to add two ₹343 portions in separate requests.
   Explain why a per-request check missed this and how group_portions fixes it.
3. Explain how a changed cart invalidates a quote. Read the review in
   src/commerce.js and point to the owner, expiry, revision, total and second
   approval checks. Models cannot commit a transaction.
4. Distinguish the 40 supplied prompts, the 15 independent public checks and
   the unavailable private tasks. Explain case 5 using the ₹400 cap and the
   missing paneer biryani in Pune. Changing a profile is a separate control.
