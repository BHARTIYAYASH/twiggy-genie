# Preserve the submission URL and migrate account state

## Scope and acceptance

The existing Railway volume holds the authoritative SQLite file. Protect the public
checks first. Health output must end on its own line so the runner masks the next
command. End test sessions immediately after the Inspector check. Keep the public
URL, API contract, supplied dataset, scoring rules and dish registry unchanged.

An immediate switch to an empty database could strand accounts. A scheduled file
copy leaves every table dependent on a working disk. Stage a consistent relational
copy in private PostgreSQL tables before any switch. Verify every row, including
foreign keys, cancellation times, budgets, portion ownership and order ordering.
A missing or invalid credential, failed connection, partial batch or conflicting
destination must leave the application and the previous verified data usable.
Run with fixed SQL identifiers, parameterized values and verified TLS.
Keep database credentials, addresses, emails and authentication material out of logs.
Use a disposable database to prove rollback and repeatability. Verify the deployed
revision and a fresh session at both public endpoints after changing production.

## Non-goals

Do not change hosting, billing, DNS, seed data, account behavior, model providers
or the contest evaluator. Do not write into a shared public schema or reset an
existing Supabase project. Keep a rollback path to the running release.

## Release checks

Before copying any account data, validate the configured endpoint and run a
read-only permission check from Railway. Expose only a fixed status and safe
diagnostic code during the check. Support a literal slash in a direct database
password without letting a URI option select a different project or disable TLS.
A failed check must leave the current store online.

For the ordering release, verify the cheapest and fastest requested options
against the complete eligible catalogue. Reject edits made between selection
and preview. Run original, adversarial and additional cases independently.

## Operating the replica

1. Set server-only SUPABASE_URL and SUPABASE_DATABASE_URL for the same project.
   Use the session pooler on port 5432 when the direct host needs IPv6. URL-encode
   the password. Set SUPABASE_CA_PEM to the project root from Database Settings.
   The client verifies the hostname and certificate. Keep these values out of Git.
2. Set SUPABASE_MODE=check. Wait for storage.status to be ready at /health.
   SUPABASE_MODE=replica enables the initial copy and checks for changes five
   minutes after each run. The application still commits to local SQLite.
3. Expect storage.mode replica and storage.status verified. The timestamp records
   the last verified copy. Unchanged data skips network activity. Failed runs
   report a safe code and retry on the next interval. The previous checkpoint
   stays available until a new one commits. This stores one checkpoint, with no
   automatic failover or point-in-time history.
4. Keep twiggy_genie_v1 out of the Supabase Data API. The replica checks access
   for anon, authenticated and service_role. PostgreSQL receives a private schema,
   ten tables and a manifest with the source identity, generation and checksum.
   A different source identity, older generation or unexpected checksum aborts
   an update. An empty replacement volume cannot overwrite the existing replica.
5. Clear SUPABASE_MODE and redeploy to stop replication without deleting data.
   For code rollback, pin the previous working SHA and keep the volume attached.

## Offline recovery drill

Stop writes first. Preserve any remaining SQLite, WAL and recovery files.
Use a secure machine with the verified connection settings and a new output path.

```sh
node --env-file=.env src/restore.js restored.sqlite
```

Only use the output on a successful exit. Check recent orders and cart totals,
including any cancellations after the checkpoint. The command rejects existing
paths, verifies the manifest, restores row order and checks foreign keys. It
discards sessions, linked keys, previews and invitations. Reconcile any changes
made after the snapshot, including password or access changes. Reopen on the
recovered file only after verification. Require fresh sign-in and review.
The disposable PostgreSQL job in check.yml exercises this path, a broken foreign
key late in the copy, repeated writes and destination conflicts.
