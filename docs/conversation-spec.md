# Conversational recovery and checkout

## Problem
The original runner ends on an unavailable reply. It cannot tell us whether someone can ask about the alternatives or recover without changing their city, exclusions or budget. Single-message dictation also requires returning to the screen after each reply.

## Acceptance
- Keep the original 40 and strict score unchanged. Replay all unavailable requests with the original inputs. When options exist, ask about them, explicitly choose a replacement, verify the quote, then say yes. Otherwise decline. Count replacements and stops separately.
- Compare only the offered dishes. Preserve the selection across informational questions, reject stale choices, and require a new menu check at selection. Never infer approval from an option comparison.
- Use an opt-in turn-by-turn speech loop instead of an always-on audio stream. Keep one-shot draft mode. Tell people where audio may go. Stop on tab hide, error, account changes, manual edits or explicit stop. Keep typed and button alternatives available.
- Require the exact quoted amount and a different second phrase over ₹2,000 in conversation mode. Keep the existing server-side order and confirmation checks. No automatic retry of mutations.
- Browser speech avoids adding paid keys, model downloads or a second data processor on Twiggy's server. Recognition support and audio processing vary by browser. Text translation alone cannot transcribe a microphone.
- Exercise with simulated speech, the real chat endpoint and the live release. Separate device microphone quality and private jury tests from these results.
