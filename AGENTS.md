# Twiggy Genie project rules
Read MASTER.md first. It is the highest project-level engineering rule, subject to platform instructions and explicit user decisions. Revisit docs/ROUND-2.md and docs/ADR.md before design changes.

For each major change, brainstorm the problem, failure cases and at least two options using the local brainstorming workflow. Write a scoped specification with acceptance criteria and non-goals before implementation. Use the project spec-driven-development and architecture guidance. Record consequential choices and tradeoffs in docs/ADR.md.

Every feature requires a failing behavioral test first, minimal implementation, then refactoring with fresh verification. Run npm test, npm run eval and npm run adversarial. Exercise modified journeys with npm run browser and verify any deployment on its actual URL. Never describe an attempted test as passing. Retain the strict scorer and report any additional measures separately.

All MCP access must use the authenticated resource gateway and focused tool orchestrator. Document scopes, side effects, approval, retries and errors. Never entrust consent or pricing to an LLM. Changes require a jury-facing walkthrough, operational limits, rollback path and measured evidence.
