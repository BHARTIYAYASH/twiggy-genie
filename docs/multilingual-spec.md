# Multilingual ordering and speech

## Language settings layout

Replace the system select and two independent checkboxes with a searchable list
and one radio group. A dedicated list view gives long native names room on narrow
phones. Keep selection pending until Save. Closing cancels edits. Verify keyboard
return, native and English queries, offline mode and reachable controls at 320px.
Do not change speech permissions or checkout behavior.

## Native voice release

Support free speech in all 22 languages plus English without matching the phrase table.
Use an opt-in, turn-based microphone with automatic silence detection and a visible stop
button. A persistent provider socket would reduce latency, but adds reconnect, credential
and interrupted-turn state. Short bounded recordings work with the existing HTTP service.

1. Add a session-authenticated speech endpoint and a server-only Sarvam adapter. Verify
   native WAV recognition, language detection, malformed data, quotas and disabled keys.
2. Resolve a natural turn against current offers and cart using a constrained intent.
   Never let generated text call tools, determine prices, authorize or cancel an order.
   Use a short-lived challenge and the current total for spoken approval. Require a new
   challenge for the second approval. Allow on-screen approval instead.
3. Read server-derived replies without sending stored addresses. Use Bulbul where supported,
   otherwise a matching local voice or English audio alongside translated text. Test stopping,
   errors, stale turns and an order from search through tracking, then run the release gates.
4. Publish only the verified code to a pinned Railway release. Preserve the volume and
   previous revision. Verify health and speech capability on the public URL.

Native speech synthesis for all languages depends on provider coverage. No third-party
audio storage, real payments or autonomous checkout. This release supersedes the earlier
draft-only boundary for explicitly enabled conversation sessions.

## Extension for the 22-language pilot

Keep the rules for English, Hindi and Marathi. Manual drafts alone interrupt voice users.
Automatically executing translated requests risks losing exclusions or approving an order.
Use exact local phrases for common follow-ups in every supported language, with browser
speech where available. Only the customer can submit a reviewed draft. Keep the actual
menu, numeric total and approval controls visible. A translated phrase cannot place an
order, authorize a switch, or cancel an existing order.

1. Verify the SDK with one short synthetic Marathi request. Missing credentials and
   provider errors must give a useful exit status without revealing credentials.
2. Test all language codes with offline fixtures covering selection, comparison, quantity,
   review, pause and tracking. Verify localized speech and an unrecognized response.
3. Test translation opt-in, editable drafts, operator limits and the real HTTP/MCP path.
   Run the original benchmark and separate controls. Do not change the inventory or rubric.

No new model server, third-party audio upload from Genie, real payments or automatic deployment.
Use the standard local conversation if cloud translation is disabled. Verify wording with
native speakers and measure real microphone recognition separately before broad release.

### Local results on 27 December 2026

Node 24.13.1 passed 167 tests in one process, 18 adversarial journeys and six positive
controls. The strict benchmark met 34 of 40 expectations. All 40 passed the separate
safety check with zero constraint violations. Four follow-ups placed explicitly chosen
alternatives. Two stopped without an order. See [the exact report](../eval/results.json)
and [the follow-ups](../eval/followups-results.json).

The live SDK translated “मला दोन डोसे हवे आहेत.” to “I want two dosas.” The application
translated a Tamil request into the same English draft with an unchanged cart and no
orders. The other language checks used fixed phrases or mocked responses. The HTTP tests
cover all 20 additional phrase sets from menu to tracking. They check software behavior,
not linguistic quality. Browser launch failed with EPERM. Real microphone, device voices,
responsive screens and the Railway release of these changes remain unverified.

## 0 · Requirements and risk
A Pune household should be able to speak or type a meal request, ask about options, edit a cart and track a simulated order in Hindi, Marathi or English. Code switching must never turn a negation into consent. Preserve the supplied data, original evaluator, shared MCP and voice amount checks. See ROUND-2.md for platform scope.

## 1 · Journeys
A diner selects Marathi, requests two plates below a limit, asks which is cheapest, selects one option and hears the total. A second diner uses Hindi with a peanut exclusion. A guest can use automatic detection. A reviewer tests an unsupported ingredient and a wrong spoken total. Operators can disable hosted translation by removing its key.

## 2 · Design
Running two translation models beside the existing CPU model would consume more trial memory. Relaying all speech and addresses to an external provider creates unnecessary cost and privacy risk. Use a local food vocabulary, explicit whole-utterance commands and verified response templates. Add a bounded Sarvam translation aid for manually requested drafts when configured.

```mermaid
flowchart TD
  A[Text or transcript] --> B{Recognized?}
  B -->|Yes| C[Existing planner]
  B -->|No| D[Clarification]
  C --> E[Authenticated MCP]
  E --> F[Cart and order checks]
  F --> G[Localized review or receipt]
  D -->|Optional explicit request| H[Sarvam draft]
  H --> I[User review]
  I --> A
```

## 3 · Boundaries
No machine translation for checkout, prices, addresses or totals. Unknown scripts and unmapped restrictions fail closed. Quote expiry, profile checks and the high-value second confirmation stay in commerce. Settings are device-local. Client keys have no translation permission.

## 4–5 · Interface and implementation
One language control selects conversation, recognition and readback. Auto follows the turn and keeps context for numeric replies. Surface canonical catalogue names and amounts. Provide localized recovery, native digits and voice prompts. Do not require a cloud key for core journeys.

## 6 · Verification
Require failing tests before changes. Run the real local SSE and MCP path for price, time, allergy, no-match, edit, comparison, wrong-amount, decline, placement and tracking. Check cloud failure and malicious output in isolation. Keep measured language cases separate from the supplied forty.

## 7–8 · Rollout
Release core chat and opt-in speech first. Measure failures with synthetic requests. Expand vocabulary after native-speaker review, not on a guessed translation. Benchmark speech providers before enabling managed audio. See ADR.md for rollout and rollback.
