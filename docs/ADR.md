# Decision log
Append a dated decision when changing a boundary. Keep superseded entries and link replacements.

## 2026-12-27 · 01 · Accepted · Separate reading from checkout
Reusing preview for display issues unnecessary approvals. Instead use a redacted resource for display and one schema-checked dispatcher for the eight tools. A second projection costs maintenance. Check both paths in tests/upgrade.test.js and tests/public-mcp.mjs.

## 2026-12-27 · 02 · Pilot only · Gemini Flash-Lite
Try a hosted parser for ambiguous language, keeping the local deployment until a blind comparison justifies sending text externally. Use identical held-out Hinglish, negation, multi-turn and refusal cases across Qwen, Gemini and Grok. Record exact intent, tool outcomes, p95, timeouts and provider cost. Reject any safety regression. Remove GEMINI_API_KEY to roll back the pilot. A provider outage must never imply approval.

## 2026-12-27 · 03 · Accepted · Preserve the denominator
Removing six no-match cases hides an important product failure mode. Retain all 40, publish exact and safe outcomes separately, and test the audit against fabricated writes and missing search evidence. Reassess eligibility on every catalogue update.
## 2026-12-27 · 04 · Accepted · Separate unavailable inventory from behavior tests
Keep the source benchmark immutable. Add positive controls for the six blocked behaviors with visible input changes, using separate accounts and the original inventory checks. A positive control can expose a parser defect hidden behind a nonexistent restaurant. Revalidate the lead fallback with one menu read to guard against stale quotes. Reject stale offers. The tradeoff is an extra call on that path. Re-run both suites after catalogue changes.

## 2026-12-27 · 05 · Accepted · Opt-in speech turns and read-only comparisons
Browser speech avoids another server model on the trial instance. The tradeoffs are limited support, possible third-party audio processing and recognition errors. Conversation checks are server-side for voice-tagged requests. This tag is a UX safeguard, not authentication. The existing commerce gate applies across all clients. Only compare the options on offer. Do not extend a quote when answering questions. Disable the start control to withdraw speech while retaining typed chat.

## 2026-12-27 · 06 · Local commands and opt-in translation

Keep exact phrases in one shared table. Match the entire turn before mapping it to
existing chat operations. This limits free-form input but preserves the meaning of
approvals, the quoted amount and the distinct second confirmation. Never accept an
automatic translation as a tool call. See [the language specification](multilingual-spec.md).

Use the Sarvam SDK for the live diagnostic. The app's translation adapter uses the same
model over HTTPS with a bounded response, disabled redirects, a 3.5-second timeout and
no automatic retries. Only fixed English guidance is cached. Each process limits requests
to three in flight and 10,000 input characters per UTC day by default. Set
`SARVAM_DAILY_CHARS` to adjust it. Restarting resets the counter. Use provider limits for
a deployment-wide ceiling. Revoke consent by selecting a local mode or reloading.
Remove the key to disable the provider. Redeploy the previous application revision to
roll back the phrase controls. No database migration is required.

## 2026-12-27 · 07 · Opt-in Sarvam voice sessions

Short 16 kHz mono PCM turns allow bounded admission before any paid request. The browser
ends a turn on silence and disables the track during processing and playback. Stop and
page hide release capture. The service keeps audio in memory. Sarvam receives audio,
transcripts, dish context and reply text. Review its retention terms before using real data.
Stored addresses stay out of generated speech.

The planner returns validated intent data. It can search, compare, choose a displayed
option, adjust a quantity, review or track through the existing authenticated MCP path.
Ordering needs the original transcript with the exact amount and current challenge or
deliberate manual approval. A challenge expires with its quote. Cancellation uses Orders.
Calls are bounded to 20 recordings and 20 natural turns per account per minute, six
simultaneous provider calls and SARVAM_DAILY_CALLS (default 600) per UTC day per process
for speech and planning. Translation has its own budget. Provider failures return a
clarification or text fallback. No automatic retries for purchases or paid requests.
Set SARVAM_DAILY_CALLS to zero for fallback or revert GENIE_COMMIT and redeploy.

## Ground repeated food requests before asking for clarification

A Pune user named two dishes in English and Hindi. Natural chat asked for dishes again without querying the catalogue. The planner treated repetition and negative phrases as ambiguous, and summaries could discard the reason a search failed.

Recognize bounded, unambiguous food lists before inference. Query each distinct requested food through MCP, preserve the profile and request constraints, and prefer street food for missing fast food. Selection remains explicit. Multiple available dishes need a choice because a cart has one restaurant. Do not fabricate inventory to improve a benchmark. Keep language processing time separate from tool timings. Test both isolated policy and HTTP conversations, then replay tests/public-recovery.mjs on the deployed simulator. Unknown ingredients remain outside the shortcut.

## Isolate demo menus and commit complete meals atomically

Only profiles that opt in see the six synthetic kitchens. The catalogue scope applies both to lookup and direct item IDs. Profile changes bump the cart revision, retire invitations and invalidate confirmations. The regular evaluation profile omits this flag. Original JSON files remain unchanged.

For two or three named foods Genie intersects the filtered MCP responses by venue and considers up to 27 combinations per venue. The cheapest complete result among the returned matches must fit the remaining budget. This shortlist can miss a lower-priced item outside the first three matches. Ask before adding a browsing result, then require separate checkout approval. An explicit order request stages one revision-checked bundle. Never retry that mutation automatically. Corrections and incomplete searches can narrow a request without granting checkout consent. The microphone test only transcribes samples. See docs/expanded-spec.md for rollback and acceptance.

## 2026-12-27 - Compare alternatives without creating a quote

Keep all eight required tool names. Add a ninth optional read, compare_dishes, for assistants that need a consistent price and ETA comparison across menus. Reuse the same scoped billing function inside one transaction for each stand-alone alternative. Multiple menu reads cost extra round trips and force clients to reproduce quantity and cap checks. The new read rejects the whole request if any candidate fails, so callers may have to search again. See [usage and rollback](compare-dishes.md).

## Gemini fallback after the pilot

Use Gemini only for uncertain typed food descriptions. A clear request used zero model calls and two ambiguous descriptions produced valid options in live API checks. Neither translated prices nor model output can approve checkout. Use an unbilled project. Enforce a per-process UTC daily cap, stop on authorization or quota rejection and ask for clarification when inference fails. Remove GEMINI_API_KEY to restore the prior local provider. The existing Sarvam conversation path handles voice separately.

## Preserve restaurant names in chat

The speech normalizer can treat a word inside a venue name as another food.
Route named requests through the existing venue-aware parser instead of maintaining a
second list of exceptions. An explicit dosa order from Chaat Hub 1 must preview R001
with the peanut exclusion intact and no order placed. Keep unknown numbered venues
intact for clarification. No changes to checkout, catalogue data or the scorer.

## Final verification and account controls

* A request for a milder dish keeps the food family, prioritizes the same dish
  and asks for a new choice when no eligible match exists. Ranking all cuisines
  by rating had replaced paneer with dessert. Explicit substitutions still work.
* Track guest portions per cart and dish. A running balance alone cannot identify
  refunds after a host edits a merged cart line. Release newest contributions
  first. Check both budgets inside one transaction, including after invite rotation.
  Pre-migration lines have no guest attribution.
* Retain ordinary logout and add explicit account-wide revocation. A registered
  browser may end both browser sessions and the linked assistant, retire its
  invite and invalidate an outstanding quote without deleting the cart or orders.
  A bearer or guest cannot request account-wide revocation.
* Use Railway's documented X-Real-IP only on its public edge and only for valid
  single addresses. Otherwise keep the socket peer. Do not trust arbitrary proxy
  chains. Verify separate limits behind one proxy and the direct-server fallback.
* Keep the supplied is_open snapshot authoritative across time zones and retain
  the official evaluation denominator. Do not change dataset, prices or approval rules.
* Railway's current plan has no managed volume backups. Maintain one integrity-checked
  SQLite copy alongside the production database. A raw live file copy can miss WAL
  writes. The SQLite backup API includes committed rows. Limit disk use and do
  integrity checks in a worker. This helps with a bad edit, not loss of the volume.

## 2026-12-27 · Exact base-dish photo registry

Select reviewed local illustrative WebPs by exact normalized recipe name, not restaurant cuisine or broad food keywords. Regular, Large, Special and Combo are display variants and reuse the base recipe photo; other parenthetical names remain significant. This avoids misleading cross-dish imagery without 3,000 duplicated assets or runtime dependencies. The home and discovery renderers share the registry with the HTTP static allowlist. Unknown names and broken files show a neutral placeholder. See [scope, acceptance and rollback](dish-images.md).

## 2026-12-27 · Revalidate requests after uploads and SDK dispatch

A session can expire or be revoked while a request is waiting for input. Read the
session again after an upload and immediately before the tool runs. See the
[reproduction and rollback](session-checks.md). Ensure the health check response
and the CI token mask always occupy separate lines. Revoke the temporary remote
Inspector session on exit.

## 2026-12-27 · Check PostgreSQL before moving account data

A private destination must match the configured Supabase project and complete
verified TLS before any data moves. A read-only preflight runs asynchronously
when SUPABASE_MODE=check and reports only status and error codes. An unavailable
destination leaves SQLite active. See the [acceptance criteria](storage-migration.md).

## 2026-12-28 · Rank eligible dishes before limiting results

Search keeps three matches per kitchen. Sorting by rating first lost affordable
combinations. Honor explicit price or ETA requests across the full eligible menu
and use price for bundles of up to three distinct items. A complete combination
can block at most two cheaper choices per term. Verify all three displayed values
against raw inventory. A strict delivery deadline excludes the boundary minute.

Chat now supplies the last observed revision to preview_order. Check it inside
the transaction before a new preview can replace another client's approval.
Existing external clients may omit it when intentionally reviewing the latest cart.

## 2026-12-28 · Stage a verified off-volume replica

A live switch of the synchronous commerce writer to a remote asynchronous driver
would change the atomicity of confirmations, group updates and session revocation.
Keep one writer and verify a second relational copy. Retain the last verified
copy on errors or divergent state. Never restore sessions, confirmation tokens,
client keys or group invitations from an older checkpoint. A future primary
cutover requires a write freeze, final verification and PostgreSQL-specific
transaction and concurrency tests.

## 2026-12-28 — Keep incompatible lines visible while denying checkout

Chat warnings cannot invalidate a quote held by another client. Deleting the meal loses group portions and the spending limit. The existing authenticated add_to_cart tool now accepts restrict with expected_revision and exclude_allergens. It unions the rules and invalidates approvals in the same transaction. Never retry a stale write without rereading. Only inspection, removal and tightening can return blocked lines. Both preview and placement strictly validate the current cart. See [demo and verification](cart-safety-spec.md).
