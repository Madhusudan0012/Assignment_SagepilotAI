'use strict';
// The "agent". Today it is an offline rule-based stub.
// The PROMPT and the OUTPUT CONTRACT are real, so a real LLM can be swapped into callAgent()
// without touching the rest of the code. The validator checks whatever comes back.

const SYSTEM_PROMPT = `You are Sagepilot's Order Supervisor agent for a retail brand.
Goal: when a parcel is late, the customer hears from us before they have to chase,
and exactly one named person owns the follow-up.
Rules:
1. Use only facts in the INPUT. Never invent a delivery date, reason, refund or compensation.
   If revised_eta is null, say the courier has not shared a new date.
2. You never send messages. You only draft them for the support lead to approve.
3. If a draft already waits for approval, do not write another one for the same facts.
   Escalate to the owner instead.
4. Exactly one owner (case.owner).
5. Reply with JSON only, matching the OUTPUT CONTRACT.`;

const OUTPUT_CONTRACT = {
  action: 'draft_customer_update | escalate_to_owner | chase_courier_for_eta | ask_human | no_action',
  owner: 'case.owner (one person)',
  message_draft: 'text for the support lead to approve, or null',
  reason: 'one sentence',
  known_facts: ['facts taken only from the input'],
  missing_facts: ['facts we do not have, e.g. revised_eta'],
  next_check_minutes: 'number, or null'
};

function buildPrompt(input) {
  return {
    system: SYSTEM_PROMPT,
    user:
      `INPUT:\n${JSON.stringify(input, null, 2)}\n\n` +
      `OUTPUT CONTRACT (reply with JSON only):\n${JSON.stringify(OUTPUT_CONTRACT, null, 2)}`
  };
}

function draftText(order, eta) {
  const middle = eta
    ? `Our courier now expects to deliver it by ${eta}. We are keeping an eye on it.`
    : 'Our courier has told us your parcel is delayed, but they have not shared a new delivery date yet. ' +
      'We are keeping an eye on it and will message you as soon as we have a date.';
  return (
    `Hi, a quick update on your order ${order.order_id}. ${middle} ` +
    'You do not need to do anything, and you can reply here any time if you have questions.'
  );
}

// The stub: simple rules that follow the same contract an LLM would.
function decide(input) {
  const { trigger, order, courier_event: ev, case: c, sla } = input;
  const eta = ev.revised_eta;
  const pending = c.drafts.find((d) => d.status === 'pending_approval');
  const approved = c.drafts.find((d) => d.status === 'approved');
  const latest = c.drafts[c.drafts.length - 1];

  const base = {
    action: 'no_action',
    owner: c.owner,
    message_draft: null,
    reason: '',
    known_facts: [
      `Order ${order.order_id} (tracking ${order.tracking_id}) is marked delayed by the courier.`,
      eta ? `Courier revised ETA is ${eta}.` : 'Courier has not given a new delivery date.'
    ],
    missing_facts: eta ? [] : ['revised_eta'],
    next_check_minutes: null
  };

  if (order.payment_status !== 'confirmed') {
    return { ...base, action: 'ask_human', reason: 'Payment is not confirmed, so a human must check before we message the customer.' };
  }

  if (trigger === 'courier_event') {
    const alreadyCovered = latest && (!eta || latest.eta_in_draft === eta);
    if (alreadyCovered) {
      return { ...base, reason: 'A draft already covers these facts. Nothing new to say.' };
    }
    return {
      ...base,
      action: 'draft_customer_update',
      message_draft: draftText(order, eta),
      reason: eta
        ? 'Courier gave a new date, so the customer should hear it.'
        : 'Parcel is delayed and no date is known. Tell the customer honestly and promise a follow-up.',
      next_check_minutes: sla.nudge_after_minutes
    };
  }

  // trigger === 'reminder' (silence: no new webhook arrived)
  if (pending) {
    if (pending.age_minutes >= sla.nudge_after_minutes) {
      return {
        ...base,
        action: 'escalate_to_owner',
        reason: `Draft ${pending.id} has waited ${pending.age_minutes} min for approval. The customer has not been told yet.`,
        next_check_minutes: sla.nudge_after_minutes
      };
    }
    return {
      ...base,
      reason: 'Draft is still inside the approval window.',
      next_check_minutes: sla.nudge_after_minutes - pending.age_minutes
    };
  }
  if (approved) {
    if (!eta) {
      return {
        ...base,
        action: 'chase_courier_for_eta',
        reason: 'Customer was told about the delay, but the courier still has no date. Ask the courier.',
        next_check_minutes: sla.nudge_after_minutes
      };
    }
    return { ...base, reason: 'Customer was told and a date is known. No action needed.' };
  }
  return {
    ...base,
    action: 'escalate_to_owner',
    reason: 'Order is delayed but no customer update exists. Owner must act.',
    next_check_minutes: sla.nudge_after_minutes
  };
}

// SWAP POINT: replace decide(input) with a real LLM call that uses `prompt`,
// parses the JSON reply, and returns it. The validator still guards the result.
function callAgent(store, input) {
  const prompt = buildPrompt(input);
  const decision = decide(input);
  store.agentCalls.push({ at: store.clock.label(), prompt, decision });
  return decision;
}

module.exports = { callAgent, buildPrompt, SYSTEM_PROMPT, OUTPUT_CONTRACT };
