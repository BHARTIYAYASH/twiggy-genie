# Session checks during requests

## Scope and acceptance

A registered user signs out everywhere while another tab or a linked assistant
is still sending a request. The server must reject any completed upload using
the revoked session with HTTP 401. A later login must show the original cart,
the original profile and no linked assistant. An older profile marker still
produces HTTP 409. Login, guest creation, checkout approval and public URLs stay
unchanged. This change does not reverse previously committed purchases.

## Decision

Checking only at request admission leaves a gap while the server waits for
the body. Holding a database lock throughout a network upload would block
unrelated checkouts. Keep early rejection and check session ownership and the
optional profile marker again after upload. MCP calls also check at actual
dispatch because the SDK starts asynchronously. A revoked session requires
fresh sign-in. Never retry a write automatically.

## Walkthrough and rollback

Run `node --test tests/session-checks.test.js`. The test pauses local requests,
signs out, completes them and checks persisted state from a new login. Existing
session tests cover regular use and profile changes. Rollback requires only
the previous server code and would reopen the window for in-flight changes.
