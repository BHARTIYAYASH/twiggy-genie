# Architecture

The critical boundary is the transaction that changes a cart or creates an order. An assistant may propose a tool call. Only the authenticated commerce service can commit it.

```mermaid
flowchart TD
    A["External assistant"] -->|Bearer| M["Streamable HTTP /mcp"]
    B["Genie web client"] -->|Chat| P["Planner and SDK client"]
    P -->|Unclear food| L["Bounded language interpreter"]
    L -->|Validated hints| P
    P -->|Loopback bearer| M
    B -->|Profile and cart| H["HTTP API"]
    M --> C["Commerce transactions"]
    H --> C
    C --> D["SQLite volume"]
    D -->|Changed snapshot| R["Private Supabase replica"]
    C --> F["Catalogue and filters"]
    D --> S["Order status projection"]
    S -->|SSE| B
```

## Decisions

- Use one process for this dataset. 120 restaurants and 3,000 dishes fit in immutable lookup maps. Node's SQLite interface serializes short transactions. No transaction awaits a network call. A managed relational store with row locks would be appropriate for multiple replicas.
- Keep restaurant IDs and dish IDs unchanged. Project restaurant records onto approved fields when loading them. Descriptions never enter the planner, search index, MCP output or DOM. The adapter uses typed Zod input and output schemas, structuredContent and a serialized text result.
- Use the official SDK for client and server. Each stateless Streamable HTTP POST binds to the authenticated owner. The service uses JSON responses, with no persistent MCP session or standalone event stream. GET returns 405 after authentication. Chat progress and tracking use separate SSE routes.
- Use an explicit planner for this finite catalogue. The planner recognizes foods, optional quantities, meal type, exclusions, price, time, named venues and references. It issues the same remote tools a third-party assistant uses. It does not receive credentials, search fixtures or expected answers. Service-side code supplies the bearer on the loopback connection.
- Store a profile as validated JSON and cart lines as dish IDs and quantities. An order gets a complete immutable bill snapshot. Prices and ETA are recomputed from source records at checkout. The only mutable order field is cancellation time.

## Ownership and consent

Accounts have random IDs. Passwords use salted scrypt with N=131072, r=8 and p=1. The API stores digests of random session tokens, client keys, invitations and confirmations. Browser cookies are HttpOnly and SameSite Strict with Secure in production. The profile form accepts coordinates together or substitutes a city centre. Authenticated browser users can rotate a separate client key. Signing out ends the current browser session. Revoke the linked key separately. Temporary users, orders and sessions are cleaned up after 24 hours. The evaluation endpoint is intentionally open and rate limited.

Every tool resolves its owner before dispatch. There is no owner argument. The service rejects cross-owner order IDs. Profile changes clear incompatible carts and invalidate all pending previews. Cart writes invalidate existing approvals even if the price does not change. BEGIN IMMEDIATE serializes edit, quote, confirmation checks, snapshot insertion and emptying the cart. There is one active preview per owner.

```mermaid
flowchart TD
    A["Cart with items"] -->|Preview| B["Single-use review, 5 min"]
    B -->|Edit or expiry| X["Invalid"]
    B -->|Yes, up to ₹2,000| C["Atomic placement"]
    B -->|Yes, above ₹2,000| D["Second approval required"]
    D -->|Fresh yes and explicit flag| C
    D -->|Edit or expiry| X
    C --> E["Empty cart, review consumed"]
```

The challenge is persisted on the first attempt above ₹2,000 even if the first request already sets the flag. A retry must supply both the current ID and flag. A second placement cannot reuse that ID. After a network timeout use track_order to reconcile before retrying. For external clients the server proves the request sequence and binding, while the client is responsible for collecting actual human consent. Genie accepts a short list of explicit affirmatives only when it has a current pending preview. A different turn drops that pending approval. A process restart loses conversational context and requires a fresh review.

A 15-minute group invitation is an add-only capability for the host's restaurant. The URL fragment is read by the browser and submitted in JSON. No address or order history is returned to invitees. The joiner and host must be in the same city. Menu and add both enforce both profiles' dish restrictions, the guest's per-dish budget and the host's remaining cart cap. A contribution forces fresh host approval. The host can rotate or revoke a link. Changing venue, emptying the cart, updating the profile and checkout revoke it. Each person should declare allergies in their own profile.

## Language boundary and state

The browser generates an independent conversation ID on load and on Home. The server keys conversation state by the session digest and that ID. An explicit reset deletes only the matching stored preview. A new page cannot approve a previous page's quote. An opaque session and profile fingerprint detects stale browser writes. SQLite retains price and dietary restrictions on the cart across conversations, quantity edits, group invites and generic MCP clients. A profile change can invalidate the cart. Emptying it removes these additional restrictions.

The [request parser](src/food-request.js) identifies constraints and reserves approvals, cancellations and edits for explicit commands. Unexplained food descriptions can call the [language adapter](src/language.js). Hosted inference returns JSON suggestions that must pass a strict allowlist. Local inference uses [Qwen2.5 0.5B Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) through [node-llama-cpp](https://node-llama-cpp.withcat.ai/guide/grammar) on a separate CPU process. The GGUF download is checked against its published SHA-256. CPU inference runs in a fresh context per request, with a deadline, one in-flight job and an idle shutdown. The optional runtime has pinned direct versions but resolves its own transitive packages during provisioning. A larger production installation should bake a reviewed lockfile and weights into its image.

The local worker retrieves up to four plausible food families from curated text, weighting rare words more heavily. Constrained decoding returns a label or unknown. A model vote can resolve close matches. Multiple distinctive words outweigh a conflicting prediction. Insufficient evidence prompts a question. Agreement is recorded in the trace. The planner combines optional hints with explicit limits and performs the real search with MCP. Only a user-selected option can reach cart mutation on that path. Restaurant prose, stored profiles and order history are never supplied to a model. The UI receives tool events as they happen and the complete checked sentence as a delta. Model-generated prose is never presented as a verified receipt.

## Matching and decisions

1. Resolve affirmative replies, explicit cancellation, tracking and existing-cart operations first. A vague message or an unresolved item reference produces one question. A negated request cannot cancel an order.
2. Extract constraints. Search only the profile city. Jain requires vegetarian and the Jain flag. Eggetarian allows vegetarian dishes and eggs. Vegetarian excludes eggs and meat. Nonveg permits all three types. Unknown profile allergens block selection. The source includes 430 dishes at spice 0, so the implemented range is 0 through 5.
3. Require all filters on a single dish. An explicit food term uses dish_only so a venue called Dosa Point cannot satisfy a dosa request with paneer. A meal excludes desserts and street food. Interpret light as spice at most 2, spicy as at least 4, and “under” as strictly less. Travel minutes equal ceil(Haversine distance in km × 60 / 24). Parallel preparation makes cart ETA the slowest item plus travel. Only is_open determines availability in this static simulated dataset.
4. Apply a full-cart cap, including requested quantity and existing items. A tighter max_total survives all subsequent writes until the cart is empty or an explicit revision-checked reset. Rank eligible dishes by dish rating plus a third of the venue rating minus minutes divided by 100. A paneer swap also deprioritizes other paneer. Options retain exact IDs, quantities, caps and cart revision. The selected dish is checked against the menu before the normal preview.
5. Return a refusal when inventory cannot meet the request. Never switch city or silently drop a restriction. No substitutions on an unavailable exact dish. Local natural-language coverage is bounded. Complex multi-item phrases, unusual negations, misspellings and open-ended requests may need shorter follow-ups. Browser speech availability depends on the device and browser. The microphone only fills the composer. Sending requires a separate action.

## Simulation and operating limits

The order clock derives status from persisted creation time. By default PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED start at 0, 15, 30, 45 and 60 seconds. Cancellation is final and allowed only before preparation. The UI shows simulated progression separately from the food ETA. The SSE server checks for changes every 1.5 seconds and sends a heartbeat when idle. It sends the current snapshot on reconnect.

For a production service, replace public evaluation signup with gated test environments, add distributed abuse limits, add client-specific OAuth consent, use a verified address service, validate allergen records with merchants, handle payment idempotency and run order events from actual logistics. This project does none of those external transactions.

## Recovery and session controls

The account screen offers single-session logout and a confirmed all-device logout.
The latter requires a registered browser session. In one transaction the server
removes invitations, previews and the owner's sessions. Foreign keys remove the
linked MCP key. A previously issued browser cookie or bearer cannot resume the
session. The next stream tick drops disconnected identities. The public Railway
host uses a valid X-Real-IP on edge requests for admission limits. Direct local
connections use their socket peer.

Each new group contribution records the guest, host cart, dish and portion count.
In the same write transaction, prices from the seeded menu determine the guest's
remaining allowance and the host's remaining budget. Reissuing the invite retains
the ledger. Host reductions release newest guest portions first. Emptying the
cart or checking out clears contributions. Existing unassigned lines from before
deployment remain charged to the host.

Production SQLite paths under /data use a separate worker for a daily online
backup. It checks database integrity before replacing the single .recovery file.
The worker skips databases plus WAL over 64 MiB, or insufficient free space for
the copy and a 32 MiB reserve. This is best effort on the same volume. It may
retain deleted information until refreshed. To restore, stop writes, preserve
the current database and WAL together, verify the copy with PRAGMA integrity_check
and start with a fresh database path populated from that copy. Invalidate restored
sessions, invitations and previews before reopening access. Verify cart totals
and recent orders because changes since the snapshot may be missing.

### Off-volume recovery

With `SUPABASE_MODE=replica`, the server captures all ten business tables in one
short transaction and sends changes to PostgreSQL outside the request path.
The read-back check covers all fields, including tied order times and guest shares.
The local file remains authoritative. Losing the volume can lose changes since
the last successful snapshot. There is no automatic failover. See the
[restore and rollback procedure](docs/storage-migration.md).

## Release

The Dockerfile installs dependencies from package-lock.json and loads the JSON locally. Mount /data for the SQLite database and WAL. For this Railway trial service, the command below downloads only the public source pinned in GENIE_COMMIT at startup. It requires GitHub and npm access at cold start. Update GENIE_COMMIT to the full reviewed commit SHA and redeploy to release. Restore the last working SHA to roll back application code. Never roll back the database by deleting the volume.

```sh
mkdir -p /tmp/genie && cd /tmp/genie
curl --fail --silent --show-error --location --retry 2 \
  "https://codeload.github.com/BHARTIYAYASH/twiggy-genie/tar.gz/$GENIE_COMMIT" -o release.tar.gz
tar -xzf release.tar.gz --strip-components=1
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
exec node src/server.js
```

## References

- [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) and [tool result schemas](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [prompt injection defenses](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)
- [Railway volume mounts](https://docs.railway.com/volumes)

## Runtime and observability

src/runtime.js owns windowed rate limits, live subscriptions and process-local telemetry. GET /api/ops requires a separate bearer matching GENIE_OPS_TOKEN of at least 32 characters. Access is disabled without it. Keep it out of client configs. Aggregates and a 100-entry outcome buffer omit user inputs and credentials. They reset on restart. Service timing excludes network time. Request IDs correlate transport errors and operations. Three consecutive provider failures pause optional inference for 30 seconds. Ambiguous prompts fall back to clarification. No automatic checkout retry is made.

Subscribers share a poll clock. Each account checks its revision and recent simulated stages once per tick. Only a changed version rebuilds a snapshot. A slow reader catches up with a fresh state. Use the capacity script to size this process before increasing the 2,000-stream admission ceiling. For horizontal rollout see the [risk register](docs/ROUND-2.md). The trial deployment has no paid capacity guarantee.

## Read and execution boundaries
The authenticated MCP server registers a resource gateway at twiggy://cart/summary. A client can use resources/list and resources/read for a current snapshot without issuing preview_order. It exposes neither the delivery address nor a confirmation ID. Treat snapshots as private and stale immediately after edits.

Both HTTP and MCP pass tool calls through the orchestrator in src/protocol.js. It binds the authenticated owner, validates the named input, dispatches to commerce and projects the result through its output schema. Output validation occurs after execution. After transport loss or an invalid response, read the cart and order state before any retry. Never auto-repeat a mutation. An external MCP client must ask its human for approval. A valid token plus preview proves protocol state, not that a human clicked yes.
