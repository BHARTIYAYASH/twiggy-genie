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
