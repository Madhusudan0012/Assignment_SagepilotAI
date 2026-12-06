# Order Supervisor (Sagepilot take-home)

Pilot: when the courier says a parcel is delayed, draft an honest customer update for the
support lead to approve, make **one person** own the follow-up, and never double-handle the same update.

## Setup
Node 18+ only. No dependencies, no install step.

## Replay the case (one command)
```
npm run replay
```
Variants:
```
npm run replay:approved   # support lead approves the draft at 09:40
npm run replay:eta        # courier sends a revised date, so the draft changes
npm test                  # edge-case tests
npm start                 # dashboard + API: open http://localhost:3000
```
Everything (trace, prompts, decisions, queue, handoffs) is saved to `out/state.json`.

## Test it in the browser
```
npm start
```
Then open http://localhost:3000. On the left click in order: E-51, E-51 again, Approve (optional), clock 10:20, E-52.
The right side shows status, approval queue, handoffs, reminders and the full trace. "Reset everything" starts again.

## What the replay shows
| Time | Event | Result |
|---|---|---|
| 09:20 | E-51 delayed, `revised_eta=null` | Matched to SP-1042 by tracking ID. Draft D-1 in approval queue (no date promised). Owner: support lead. Handoffs: 1. Reminder set for 10:20. |
| 09:21 | E-51 again | Ignored as duplicate. Still 1 draft, 1 handoff. |
| 10:20 | Silence | Reminder fires. Draft still unapproved, so the owner is nudged with a list of what already happened. No second draft. |
| 11:00 | E-52 delivered | Case closed, reminder cancelled, unsent draft withdrawn. No "delayed" message goes out. |

## Where things enter and leave
- **Webhook enters:** `src/webhook.js` `receive()` (used by `src/server.js` and the replay) then `src/pipeline.js` `handleCourierEvent()`
- **Customer message leaves:** only into the local approval queue (`store.queue`, `draft_queued`). Nothing is sent.
- **Handoff leaves:** `src/pipeline.js` `notifyOwner()` writes to `store.handoffs`

## Files
- `src/pipeline.js` flow: dedupe, join, case, agent, validator, apply
- `src/agent.js` prompt, output contract, offline rule-based stub (`callAgent` is the swap point for a real LLM)
- `src/validator.js` blocks invented dates, refunds, wrong owner, bad actions
- `src/clock.js` simulated clock, `src/store.js` state, `src/replay.js` the demo

## Decisions
- **Dedupe twice:** by `event_id`, and by content (`tracking_id + status + revised_eta`), because the courier can resend the same update.
- **No ETA means no date:** the agent says the courier has not shared one, and the validator rejects any draft that promises a date.
- **One owner:** the support lead (assumption). Handoff = first assignment; nudge = later reminder.
- **Delivered wins:** closes the case, cancels reminders, withdraws unsent drafts, ignores late "delayed" events.

## Gaps and trade-offs
- Agent is a rule-based stub (offline, repeatable). The prompt and contract are real, so an LLM can replace it.
- Approval is simulated by `approveDraft()`. No real WhatsApp, no real courier or order APIs.
- No "delivered" message to the customer, no compensation, no handling of customer replies (deferred).
- State is in memory plus a JSON snapshot, not a database.
