# Twiggy Genie architecture

The planner proposes a meal. The commerce service recalculates the bill, checks the signed-in account and commits each order in a single SQLite transaction. The browser and an external assistant see the same cart.

[System](#system-overview) · [Data model](#data-model) · [Checkout](#checkout-approval) · [Groups](#shared-carts) · [Language](#language-boundary-and-state) · [Delivery](#simulation-and-operating-limits) · [Recovery](#off-volume-recovery) · [Release](#release)

## System overview

The web client uses a session cookie. For chat, the server opens an MCP SDK client on the same host and supplies the current session as a bearer. An external assistant calls the same Streamable HTTP endpoint directly.

![Chat makes a loopback MCP call. External MCP and HTTP tool requests pass through owner checks before commerce reads the catalogue and commits to SQLite. SSE publishes changes.](docs/diagrams/system.svg)

<details>
<summary>View Mermaid source</summary>

```text
flowchart TD
    Web["Web client"] -->|POST /api/chat| Plan["Planner and SDK client"]
    Web -->|Cart tools| API["HTTP tool routes"]
    Plan -->|Loopback| MCP["POST /mcp"]
    Remote["External assistant"] -->|Bearer| MCP
    API --> Gate["Bind owner and validate tool inputs"]
    MCP --> Gate
    Gate --> Service["Commerce transactions"]
    Seed["Catalogue and filters"] --> Service
    Service --> DB[("SQLite on Railway")]
    DB --> Stream["Order and cart updates via SSE"]
    DB -.-> Copy[("Private Supabase replica")]
```

</details>

| Component | Contract |
|---|---|
| [HTTP server](src/server.js) | Resolve the session, enforce limits and recheck identity after uploads and before MCP dispatch. Profile, group and account actions have their own routes. |
| [Planner](src/genie.js) and [meal builder](src/meal.js) | Turn requests into constrained searches and explicit edits. Retain option IDs and the cart revision between turns. |
| [MCP adapter](src/protocol.js) | Expose [nine typed tools](README.md#connect-a-client) and a read-only resource. Bind every call to the authenticated owner. |
| [Catalogue](src/catalogue.js) and [commerce](src/commerce.js) | Filter the static inventory, enforce one kitchen per cart, compute totals and check the preview before placing. |
| [Storage](src/db.js) and [checkpoints](src/checkpoint.js) | Commit live state to SQLite and verify a private copy in PostgreSQL outside the order transaction. |
| [Runtime](src/runtime.js) | Publish account changes on `GET /api/events`. The separate `POST /api/chat` stream carries tool progress and the answer. |

## Decisions

- Use one process for this dataset. 120 restaurants and 3,000 dishes fit in immutable lookup maps. Node's SQLite interface serializes short transactions. No transaction awaits a network call. A managed relational store with row locks would be appropriate for multiple replicas.
- Keep restaurant IDs and dish IDs unchanged. Project restaurant records onto approved fields when loading them. Descriptions never enter the planner, search index, MCP output or DOM. The adapter uses typed Zod input and output schemas, structuredContent and a serialized text result.
- Use the official SDK for client and server. Each stateless Streamable HTTP POST binds to the authenticated owner. The service uses JSON responses, with no persistent MCP session or standalone event stream. GET returns 405 after authentication. Chat progress and tracking use separate SSE routes.
- Use an explicit planner for this finite catalogue. The planner recognizes foods, optional quantities, meal type, exclusions, price, time, named venues and references. It issues the same remote tools a third-party assistant uses. It does not receive credentials, search fixtures or expected answers. Service-side code supplies the bearer on the loopback connection.
- Store a profile as validated JSON and cart lines as dish IDs and quantities. An order gets a complete immutable bill snapshot. Prices and ETA are recomputed from source records at checkout. The only mutable order field is cancellation time.

## Read and execution boundaries

The authenticated MCP resource `twiggy://cart/summary` exposes the revision, portions, total, budget, ETA and double-confirmation requirement. Clients can call `resources/list` and `resources/read` without creating a preview. The response omits the address and confirmation ID. Any edit can make this snapshot stale.

Both HTTP and MCP use the [tool orchestrator](src/protocol.js). It validates inputs, invokes the commerce handler and checks the result against the output schema. A response can fail validation **after a write commits**. If the connection drops or a response is invalid, inspect `view_cart` and `track_order` before deciding whether a retry is safe.

## Data model

These are the ten business tables in [the SQLite schema](src/db.js). A user owns one cart and can have several sessions. A group contribution links the guest to the host's cart. The same user may host one cart and contribute to another.

![One account owns one cart. Sessions and cart rules belong to the account or its cart. Client keys reference sessions. Guest contributions reference the guest and the host cart.](docs/diagrams/data-model.svg)

<details>
<summary>View Mermaid source</summary>

```text
erDiagram
    users ||--o{ sessions : opens
    users ||--o| client_keys : links
    sessions ||--o| client_keys : authenticates
    users ||--|| carts : owns
    users ||--o| previews : reviews
    users ||--o{ orders : places
    carts ||--o| cart_rules : restricts
    carts ||--o| cart_limits : caps
    carts ||--o| invitations : shares
    carts ||--o{ group_portions : contains
    users ||--o{ group_portions : contributes
```

</details>

| Stored state | What must stay true |
|---|---|
| `users`, `sessions`, `client_keys` | The profile belongs to a random user ID. A linked assistant key references a session, so deleting that session revokes the key. |
| `carts`, `cart_rules`, `cart_limits` | Each edit increments the revision. The cart holds dish IDs and quantities. Additional dietary rules and a tighter budget survive across turns. |
| `invitations`, `group_portions` | Each cart has at most one active invite. Portion rows retain each guest's contributions when the link rotates. |
| `previews` | One row per owner at most. The confirmation digest is bound to the revision, total, expiry and second-approval state. |
| `orders` | The immutable bill snapshot preserves the items and delivery details at purchase. Creation and optional cancellation times determine the simulated status. |

The [restaurant](data/restaurants.json) and [dish](data/dishes.json) files load into memory at startup. The optional [demo menu](src/demo.js) is explicitly enabled per profile. Replication metadata lives separately in the SQLite `checkpoint_cursor` and PostgreSQL `manifest`.

## Ownership and consent

Accounts have random IDs. Passwords use salted scrypt with N=131072, r=8 and p=1. The API stores digests of random session tokens, client keys, invitations and confirmations. Browser cookies are HttpOnly and SameSite Strict with Secure in production. The profile form accepts coordinates together or substitutes a city centre. Authenticated browser users can rotate a separate client key. Sessions expire after 24 hours. Cleanup removes guest users and their dependent records after 24 hours. Registered accounts retain their cart and order history. The evaluation endpoint is intentionally open and rate limited.

Ordinary logout ends the current browser session and leaves the linked key active. **Sign out everywhere** requires a registered browser session. In one transaction the server
removes invitations, previews and the owner's sessions. Foreign keys remove the
linked MCP key. A previously issued browser cookie or bearer cannot resume the
session. The next stream tick drops disconnected identities. The public Railway
host uses a valid X-Real-IP on edge requests for admission limits. Direct local
connections use their socket peer.

### Checkout approval

Every tool resolves the owner before dispatch. There is no owner argument. A profile change invalidates the current preview and clears an incompatible cart. Any cart write invalidates the previous approval, even if the total stays the same.

![A preview binds the current cart to one five-minute approval. Totals above ₹2,000 need a second approval. Changes or expiry block the order.](docs/diagrams/approval.svg)

<details>
<summary>View Mermaid source</summary>

```text
flowchart TD
    Cart["Cart with items"] --> Review["Request a preview"]
    Review -->|Revision changed| Stale["Reject stale request"]
    Review -->|Current revision| Quote["Five-minute preview"]
    Quote -->|First approval| Check{"Total above ₹2,000?"}
    Quote -->|Edited or expired| Invalid["New preview required"]
    Check -->|No| Place["Commit order and clear cart"]
    Check -->|Yes| Again["Ask for a second approval"]
    Again -->|Same ID and fresh approval| Place
    Again -->|Edited or expired| Invalid
```

</details>

- **Before preview.** Chat supplies `expected_revision` from the cart it just saw. A conflicting edit returns `STALE` before replacing any newer preview. External callers may omit the revision to review the latest cart.
- **At placement.** A `BEGIN IMMEDIATE` transaction checks the owner, confirmation digest, expiry, revision and recomputed total. It inserts the order, empties the cart and consumes the preview together. Two concurrent attempts cannot both succeed.
- **Above ₹2,000.** The first call persists a challenge and returns `SECOND_CONFIRMATION`, even if it already supplied the high-value flag. After a second approval, the client sends the same ID and `confirm_high_value: true`.
- **After interruption.** Chat needs a current pending preview to act on “yes”. A restart loses chat context. An external assistant must obtain human consent itself. The server can verify the call sequence and quote binding.

See the [₹368 trace](README.md#a-pune-order-step-by-step), [concurrent edit test](tests/quote.test.js) and [replay and expiry tests](tests/safety.test.js).

## Shared carts

The host creates a 15-minute invitation for one restaurant. The browser reads the token from the URL fragment and sends it in the request body. A guest can inspect eligible dishes and add portions. The host retains checkout authority.

![A guest uses a 15-minute link. The service checks restrictions and cumulative spend for both accounts. The guest can contribute portions but only the host checks out.](docs/diagrams/groups.svg)

<details>
<summary>View Mermaid source</summary>

```text
sequenceDiagram
    participant H as Host
    participant C as Commerce
    participant G as Guest
    H->>C: Create invite for current cart
    C-->>H: Time-limited invite
    H-->>G: Share link
    G->>C: Request menu
    C-->>G: Permitted items and quantities
    G->>C: Add portions
    alt Invite and both budgets valid
        C->>C: Update cart and portion ledger atomically
        C-->>H: Cart changed, review again
    else Expired link or failed constraint
        C-->>G: Reject without editing the cart
    end
```

</details>

The guest must be in the host's city. Menu and add both check the two profiles' dietary restrictions. The guest can spend up to the smaller of two amounts, their own remaining budget and the host cart's remaining allowance. The guest response excludes the host's address and order history.

Each guest's spending is the sum of their portions at catalogue prices, across all dishes in this cart. Reducing a dish releases the newest contributions to that dish first. Emptying the cart or checking out clears the ledger.

Changing venue, emptying the cart, editing the host profile or checking out revokes the invite. Rotating the link preserves earlier contributions. See [group tests](tests/group.test.js).

## Language boundary and state

The planner separates finding food from authorizing a purchase. It tries local commands and food rules first. Optional models can supply constrained suggestions. The server alone holds the credential and decides which tools may run.

![Local rules parse typed and transcribed messages. Optional model responses are validated. Confirmation is checked against the original input and the current preview.](docs/diagrams/language.svg)

<details>
<summary>View Mermaid source</summary>

```text
flowchart TD
    Typed["Typed message"] --> Parse["Local rules and conversation state"]
    Audio["Voice recording"] -->|Sarvam transcription| Parse
    Parse -->|Approval response| Verify["Check original input and pending preview"]
    Parse -->|Known request| Plan["Planner"]
    Parse -->|Ambiguous request| Suggest["Optional model suggestion"]
    Suggest -->|Validated intent or filters| Plan
    Suggest -->|No safe match| Ask["Ask for clarification"]
    Verify -->|Valid approval| Plan
    Verify -->|Mismatch| Ask
    Plan --> Tools["Authenticated tools"]
```

</details>

The browser generates an independent conversation ID on load and on Home. The server keys conversation state by the session digest and that ID. An explicit reset deletes only the matching stored preview. A new page cannot approve a previous page's quote. An opaque session and profile fingerprint detects stale browser writes. SQLite retains price and dietary restrictions on the cart across conversations, quantity edits, group invites and generic MCP clients. A profile change can invalidate the cart. Emptying it removes these additional restrictions.

- **Typed requests.** The [parser](src/food-request.js) extracts explicit constraints. The [language adapter](src/language.js) may suggest filters for an unfamiliar description. The planner validates the hints and shows options for selection. A model suggestion cannot authorize checkout or raise the spending cap.
- **Natural conversation.** [Sarvam](src/speech.js) handles optional transcription, planning and speech output. The [conversation adapter](src/conversation.js) can send the message, locale, prior search, review state, offered names and cart names with quantities. A proposed intent must match the supported schema. To confirm a natural-language preview, the diner supplies the total and a three-digit challenge. The server checks the original input against the current preview ID and approval stage.
- **Local inference.** The optional CPU worker runs [Qwen2.5 0.5B Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) through [node-llama-cpp](https://node-llama-cpp.withcat.ai/guide/grammar) in a separate process. The GGUF download is checked against its published SHA-256. CPU inference runs in a fresh context per request, with a deadline, one in-flight job and an idle shutdown. The optional runtime has pinned direct versions but resolves its own transitive packages during provisioning. A larger production installation should bake a reviewed lockfile and weights into its image.

The Qwen worker retrieves up to four plausible food families from curated text, weighting rare words more heavily. Constrained decoding returns a label or unknown. A model vote can resolve close matches. Multiple distinctive words outweigh a conflicting prediction. Insufficient evidence prompts a question. Agreement is recorded in the trace. The planner combines optional hints with explicit limits and performs the real search with MCP. Only a user-selected option can reach cart mutation on that path. The catalogue adapter discards untrusted restaurant descriptions before search. The UI receives live tool events followed by the checked answer. Model-generated prose is never presented as a verified receipt.

## Matching and decisions

1. Resolve affirmative replies, explicit cancellation, tracking and existing-cart operations first. A vague message or an unresolved item reference produces one question. A negated request cannot cancel an order.
2. Extract constraints. Search only the profile city. Jain requires vegetarian and the Jain flag. Eggetarian allows vegetarian dishes and eggs. Vegetarian excludes eggs and meat. Nonveg permits all three types. Unknown profile allergens block selection. The source includes 430 dishes at spice 0, so the implemented range is 0 through 5.
3. Require all filters on a single dish. An explicit food term uses dish_only so a venue called Dosa Point cannot satisfy a dosa request with paneer. A meal excludes desserts and street food. Interpret light as spice at most 2, spicy as at least 4, and “under” as strictly less. Travel minutes equal ceil(Haversine distance in km × 60 / 24). Parallel preparation makes cart ETA the slowest item plus travel. Only is_open determines availability in this static simulated dataset.
4. Apply the cap to the whole cart, including quantities and existing items. A tighter `max_total` survives until the cart empties or the user explicitly resets the budget with the current revision.
5. For `sort_by: "price"` or `"eta"`, sort the full eligible menu before keeping three dishes per restaurant. By default, chat scores a dish as its rating plus one third of the restaurant rating minus its delivery minutes divided by 100. A milder swap keeps the requested food where possible and requires a lower spice level.
6. For a two- or three-dish request, [enumerate combinations](src/meal.js) within one kitchen. Retain the cheapest complete eligible combination. The bounded search checks at most 27 combinations per kitchen. The lower-level `bundle` operation can accept up to 25 explicit lines in one revision-checked edit.
7. Keep IDs, quantities, caps and the revision with each offer. Verify the selected dish against its menu before adding it. If an exact request is unavailable, explain the constraint and ask before substituting. The city and profile remain fixed. Unclear quantities or restrictions may require another turn.

[Ranking checks](eval/ranking.test.js) compare the three offered values against the complete eligible inventory. The [supplied benchmark](README.md#measured-evaluation) is scored separately.

## Simulation and operating limits

![At default speed an accepted order enters preparation after 30 seconds and is delivered at 60 seconds. Cancellation is allowed only in the first two stages.](docs/diagrams/delivery.svg)

<details>
<summary>View Mermaid source</summary>

```text
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED : 15 seconds
    ACCEPTED --> PREPARING : 30 seconds
    PREPARING --> OUT_FOR_DELIVERY : 45 seconds
    OUT_FOR_DELIVERY --> DELIVERED : 60 seconds
    PLACED --> CANCELLED : Cancel
    ACCEPTED --> CANCELLED : Cancel
    DELIVERED --> [*]
    CANCELLED --> [*]
```

</details>

The labels show **elapsed time since placement** at the default `STEP_MS=15000`. Status is derived from the saved timestamps, so a restart preserves progress. Cancellation is final and allowed only before preparation. The displayed food ETA comes from menu prep and travel time. The delivery simulator runs on a separate clock.

For a production service, replace public evaluation signup with gated test environments, add distributed abuse limits, add client-specific OAuth consent, use a verified address service, validate allergen records with merchants, handle payment idempotency and run order events from actual logistics. This project does none of those external transactions.

## Runtime and observability

[The runtime](src/runtime.js) owns windowed rate limits, live subscriptions and process-local telemetry. `GET /api/ops` requires a separate bearer matching GENIE_OPS_TOKEN of at least 32 characters. Access is disabled without it. Keep it out of client configs. Aggregates and a 100-entry outcome buffer omit user inputs and credentials. They reset on restart. Service timing excludes network time. Request IDs correlate transport errors and operations. Three consecutive provider failures pause optional inference for 30 seconds. Ambiguous prompts fall back to clarification. No automatic checkout retry is made.

The SSE server checks for changes every 1.5 seconds, sends a heartbeat after 15 seconds of inactivity and sends the current snapshot on reconnect. Subscribers share a poll clock. Each account checks its revision and recent simulated stages once per tick. Only a changed version rebuilds a snapshot. A slow reader catches up with a fresh state. Use the capacity script to size this process before increasing the 2,000-stream admission ceiling. For horizontal rollout see the [risk register](docs/ROUND-2.md). The trial deployment has no paid capacity guarantee.

## Recovery and session controls

The [account controls](#ownership-and-consent) revoke live access. Recovery from an older snapshot requires a fresh sign-in.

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

![A daily local copy protects against file damage. A separate task writes changed data to Supabase, verifies every row and retains the previous checkpoint on failure. Restore is manual.](docs/diagrams/recovery.svg)

<details>
<summary>View Mermaid source</summary>

```text
flowchart TD
    Live[("Railway SQLite")] -->|Daily worker| Local["Local integrity-checked copy"]
    Live -->|Capture ten tables| Snap{"Data changed?"}
    Snap -->|No| Idle["Wait for next check"]
    Snap -->|Yes| Stage["Validate destination and stage rows"]
    Stage -->|Read-back matches| Save[("Verified Supabase checkpoint")]
    Stage -->|Conflict or failed write| Abort["Roll back and retain prior copy"]
    Save -.->|Manual restore| Fresh[("New SQLite file")]
```

</details>

With `SUPABASE_MODE=replica`, the [checkpoint task](src/checkpoint.js) checks at startup and five minutes after each run. It captures every business table in one local transaction, then releases the SQLite lock before connecting to PostgreSQL. It verifies the source identity, generation and prior checksum before replacing a checkpoint. The read-back check includes row order, tied timestamps and guest shares.

The live service continues using SQLite if a copy fails. [Health](https://genie-production-b729e88c.up.railway.app/health) reports the running commit and storage status separately. There is **no automatic failover**. Recovery can lose changes since the last verified snapshot. The [offline restore](src/restore.js) requires a new path and omits sessions, linked keys, invitations and previews. See [recovery instructions](docs/storage-migration.md) and the [PostgreSQL rollback test](tests/postgres.integration.mjs).

## Release

![GitHub checks code and clients. A reviewed SHA is pinned on Railway and the release is checked on the production URL.](docs/diagrams/release.svg)

<details>
<summary>View Mermaid source</summary>

```text
flowchart TD
    Push["Push to GitHub"] --> Verify["Tests, evaluations and PostgreSQL recovery"]
    Push --> Client["MCP Inspector and browser tests"]
    Verify --> Review["Review the candidate commit"]
    Client --> Review
    Review -->|Pin GENIE_COMMIT| Rail["Deploy on Railway"]
    Rail --> Health["Verify revision and storage status"]
    Health -->|Run public checks| Live["Browsers, MCP and 40 supplied cases"]
```

</details>

The [automated tests](.github/workflows/check.yml) and [client checks](.github/workflows/clients.yml) exercise the checked-out commit on the runner. The [public workflow](.github/workflows/live.yml) checks the deployed URL. It runs on manual dispatch or changes to its workflow or public browser script on `main`. Check the revision in its log before attributing results to a commit. Pushing documentation alone leaves the running release unchanged.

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
