'use strict';
// The brain of the pilot. Flow for a courier event:
//   dedupe -> join order by tracking_id -> case -> agent -> validator -> apply (queue / handoff / reminder)

const { callAgent } = require('./agent');
const { validate } = require('./validator');
const { toHHMM } = require('./clock');

const NUDGE_AFTER_MINUTES = 60;

function log(store, order, kind, type, detail) {
  store.trace.push({ t: store.clock.label(), order, kind, type, detail });
}

function newCase(order) {
  return {
    order_id: order.order_id,
    tracking_id: order.tracking_id,
    state: 'open_delay',
    owner: order.approver,       // ONE owner: the support lead (assumption)
    handoff_count: 0,            // times a human was first handed this order
    nudge_count: 0,              // later reminders to the same owner
    latest_event: null,
    last_decision: null
  };
}

// What has already happened on this order, so the team never has to guess.
function whatHappened(store, c) {
  return store.trace
    .filter((e) => e.order === c.order_id && e.kind === 'action')
    .map((e) => `${e.t} ${e.type}: ${typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail)}`);
}

// MESSAGE / HANDOFF LEAVES HERE (to a human, never to the customer)
function notifyOwner(store, c, message) {
  const first = c.handoff_count === 0;
  const h = {
    id: `H-${store.handoffs.length + 1}`,
    order_id: c.order_id,
    to: c.owner,
    kind: first ? 'assigned' : 'nudge',
    message,
    what_happened: whatHappened(store, c),
    at: store.clock.label()
  };
  store.handoffs.push(h);
  if (first) c.handoff_count += 1; else c.nudge_count += 1;
  log(store, c.order_id, 'action', first ? 'handoff_assigned' : 'nudge_sent', `${h.id} to ${c.owner}: ${message}`);
}

function cancelReminders(store, c, why) {
  const open = store.reminders.filter((r) => r.order_id === c.order_id && r.status === 'scheduled');
  open.forEach((r) => {
    r.status = 'cancelled';
    log(store, c.order_id, 'action', 'reminder_cancelled', `${r.id} (${why})`);
  });
  return open.length;
}

function scheduleReminder(store, c, minutes) {
  cancelReminders(store, c, 'replaced by a new one');
  const r = {
    id: `R-${store.reminders.length + 1}`,
    order_id: c.order_id,
    due_at: store.clock.now() + minutes,
    status: 'scheduled'
  };
  store.reminders.push(r);
  log(store, c.order_id, 'action', 'reminder_scheduled', `${r.id} due at ${toHHMM(r.due_at)}`);
}

function withdrawPending(store, c, newStatus) {
  store.queue
    .filter((d) => d.order_id === c.order_id && d.status === 'pending_approval')
    .forEach((d) => {
      d.status = newStatus;
      log(store, c.order_id, 'action', 'draft_withdrawn', `${d.id} -> ${newStatus}`);
    });
}

function buildInput(store, c, order, trigger) {
  const drafts = store.queue
    .filter((d) => d.order_id === c.order_id && ['pending_approval', 'approved'].includes(d.status))
    .map((d) => ({
      id: d.id,
      status: d.status,
      age_minutes: store.clock.now() - d.created_at,
      eta_in_draft: d.eta_in_draft
    }));
  const ev = c.latest_event;
  return {
    trigger,
    now: store.clock.label(),
    order: { order_id: order.order_id, tracking_id: order.tracking_id, payment_status: order.payment_status },
    courier_event: { event_id: ev.event_id, status: ev.status, revised_eta: ev.revised_eta },
    case: { state: c.state, owner: c.owner, handoff_count: c.handoff_count, nudge_count: c.nudge_count, drafts },
    sla: { nudge_after_minutes: NUDGE_AFTER_MINUTES }
  };
}

function applyDecision(store, c, order, d) {
  c.last_decision = d;
  switch (d.action) {
    case 'draft_customer_update': {
      withdrawPending(store, c, 'withdrawn_superseded');
      const draft = {
        id: `D-${store.queue.length + 1}`,
        order_id: c.order_id,
        channel: order.channel,
        text: d.message_draft,
        status: 'pending_approval',   // NOTHING is sent without approval
        created_at: store.clock.now(),
        eta_in_draft: c.latest_event.revised_eta ?? null,
        approver: order.approver
      };
      store.queue.push(draft);
      log(store, c.order_id, 'action', 'draft_queued', `${draft.id} waits for ${draft.approver}: "${draft.text}"`);
      notifyOwner(store, c, `Review draft ${draft.id}. You own the follow-up for ${c.order_id}.`);
      scheduleReminder(store, c, d.next_check_minutes || NUDGE_AFTER_MINUTES);
      break;
    }
    case 'escalate_to_owner':
    case 'chase_courier_for_eta': {
      const prefix = d.action === 'chase_courier_for_eta' ? 'Please ask the courier for a delivery date. ' : 'Needs attention: ';
      notifyOwner(store, c, prefix + d.reason);
      scheduleReminder(store, c, d.next_check_minutes || NUDGE_AFTER_MINUTES);
      break;
    }
    case 'ask_human':
      notifyOwner(store, c, d.reason);
      break;
    default: // no_action
      log(store, c.order_id, 'action', 'no_action', d.reason);
      if (d.next_check_minutes) scheduleReminder(store, c, d.next_check_minutes);
  }
}

function runAgent(store, c, order, trigger) {
  const input = buildInput(store, c, order, trigger);
  const drafts = input.case.drafts.map((d) => `${d.id}:${d.status}(${d.age_minutes}m)`).join(', ') || 'none';
  log(store, c.order_id, 'input', 'agent_input',
    `trigger=${trigger} status=${input.courier_event.status} revised_eta=${input.courier_event.revised_eta} drafts=[${drafts}]`);

  let decision = callAgent(store, input);
  const errors = validate(decision, input);
  if (errors.length) {
    log(store, c.order_id, 'decision', 'decision_rejected', errors.join('; '));
    decision = {
      action: 'escalate_to_owner', owner: c.owner, message_draft: null,
      reason: `Agent output failed safety checks (${errors.join('; ')}). A human must handle this.`,
      known_facts: [], missing_facts: [], next_check_minutes: NUDGE_AFTER_MINUTES
    };
  }
  log(store, c.order_id, 'decision', 'agent_decision', `${decision.action} | owner=${decision.owner} | ${decision.reason}`);
  applyDecision(store, c, order, decision);
}

function closeCase(store, c, ev) {
  if (c.state === 'closed') {
    log(store, c.order_id, 'action', 'already_closed', `${ev.event_id}: order was already closed`);
    return { result: 'already_closed' };
  }
  c.state = 'closed';
  const n = cancelReminders(store, c, 'order delivered');
  withdrawPending(store, c, 'withdrawn_delivered');
  log(store, c.order_id, 'action', 'case_closed',
    `${ev.event_id}: delivered. ${n} reminder(s) cancelled, unsent drafts withdrawn. No "delayed" message will go out.`);
  return { result: 'closed' };
}

// WEBHOOK ENTERS HERE (called by src/webhook.js)
function handleCourierEvent(store, ev) {
  const order = store.orders.find((o) => o.tracking_id === ev.tracking_id) || null;
  const orderId = order ? order.order_id : null;
  log(store, orderId, 'input', 'courier_event', JSON.stringify(ev));

  // 1) Dedupe: same event_id, or same content under a new event_id.
  if (store.seenEventIds.has(ev.event_id)) {
    log(store, orderId, 'action', 'duplicate_ignored', `${ev.event_id}: already processed (same event_id). No new draft, no new handoff.`);
    return { result: 'duplicate' };
  }
  store.seenEventIds.add(ev.event_id);
  const fingerprint = `${ev.tracking_id}|${ev.status}|${ev.revised_eta}`;
  if (store.lastFingerprint[ev.tracking_id] === fingerprint) {
    log(store, orderId, 'action', 'duplicate_ignored', `${ev.event_id}: same content as the last update. No new draft, no new handoff.`);
    return { result: 'duplicate' };
  }

  // 2) Join: courier uses tracking_id, order feed has the order_id.
  if (!order) {
    log(store, null, 'action', 'no_order_match', `tracking ${ev.tracking_id} is not in the order feed`);
    store.handoffs.push({
      id: `H-${store.handoffs.length + 1}`, order_id: null, to: 'support_lead', kind: 'unmatched_event',
      message: `Courier event ${ev.event_id} has unknown tracking ${ev.tracking_id}. Please check.`,
      what_happened: [], at: store.clock.label()
    });
    return { result: 'unmatched' };
  }
  store.lastFingerprint[ev.tracking_id] = fingerprint;

  // 3) Case for this order.
  let c = store.cases[order.order_id];
  if (!c) c = store.cases[order.order_id] = newCase(order);

  if (ev.status === 'delivered') return closeCase(store, c, ev);

  if (c.state === 'closed') {
    log(store, c.order_id, 'action', 'stale_event_ignored', `${ev.event_id}: "${ev.status}" arrived after delivery. Ignored.`);
    return { result: 'stale' };
  }
  if (ev.status !== 'delayed') {
    log(store, c.order_id, 'action', 'status_out_of_scope', `${ev.event_id}: "${ev.status}" is not handled in this pilot.`);
    return { result: 'out_of_scope' };
  }

  c.latest_event = ev;
  runAgent(store, c, order, 'courier_event');
  return { result: 'processed' };
}

// Silence: the clock moved, no webhook. Run reminders that are due.
function tick(store) {
  const due = store.reminders
    .filter((r) => r.status === 'scheduled' && r.due_at <= store.clock.now())
    .sort((a, b) => a.due_at - b.due_at);
  for (const r of due) {
    r.status = 'fired';
    const c = store.cases[r.order_id];
    const order = store.orders.find((o) => o.order_id === r.order_id);
    log(store, r.order_id, 'action', 'reminder_fired', `${r.id} (was due ${toHHMM(r.due_at)})`);
    if (c.state === 'closed') continue;
    runAgent(store, c, order, 'reminder');
  }
}

// The support lead approves a draft (simulated). Approved = ready to send in a real system.
function approveDraft(store, draftId) {
  const d = store.queue.find((x) => x.id === draftId);
  if (!d || d.status !== 'pending_approval') return { ok: false, error: 'draft not pending' };
  d.status = 'approved';
  d.approved_at = store.clock.now();
  log(store, d.order_id, 'action', 'draft_approved', `${d.id} approved by ${d.approver}`);
  return { ok: true };
}

module.exports = { handleCourierEvent, tick, approveDraft, NUDGE_AFTER_MINUTES };
