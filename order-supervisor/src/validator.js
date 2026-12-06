'use strict';
// Safety net between the agent and the real world.
// Even if the agent (stub or real LLM) misbehaves, bad output is rejected here.

const ACTIONS = [
  'draft_customer_update',
  'escalate_to_owner',
  'chase_courier_for_eta',
  'ask_human',
  'no_action'
];

const MONTHS = '(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|jun(e)?|jul(y)?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)';

// Anything that looks like a promised date or time.
const DATE_LIKE = [
  /\b\d{4}-\d{2}-\d{2}\b/,
  /\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/,
  new RegExp(`\\b${MONTHS}\\.?\\s+\\d{1,2}\\b`, 'i'),
  new RegExp(`\\b\\d{1,2}(st|nd|rd|th)?\\s+(of\\s+)?${MONTHS}\\b`, 'i'),
  /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
  /\b(today|tonight|tomorrow)\b/i,
  /\bwithin\s+\d+/i,
  /\bin\s+\d+\s+(hours?|days?)\b/i
];

// Out of pilot scope: no money promises.
const BANNED = /\b(refund|compensat\w*|discount|voucher|free)\b/i;

function validate(decision, input) {
  const errors = [];
  if (!decision || typeof decision !== 'object') return ['decision is not an object'];

  if (!ACTIONS.includes(decision.action)) errors.push(`unknown action "${decision.action}"`);
  if (!decision.owner) errors.push('missing owner');
  if (decision.owner && decision.owner !== input.case.owner) {
    errors.push(`owner must be exactly one person: ${input.case.owner}`);
  }

  const text = decision.message_draft || '';
  if (decision.action === 'draft_customer_update' && !text) {
    errors.push('draft action without message_draft');
  }
  if (decision.action !== 'draft_customer_update' && text) {
    errors.push('message_draft is only allowed with draft_customer_update');
  }

  if (text) {
    const eta = input.courier_event.revised_eta;
    if (!eta && DATE_LIKE.some((re) => re.test(text))) {
      errors.push('draft promises a date or time but revised_eta is null');
    }
    if (eta && !text.includes(eta)) errors.push('draft does not state the courier revised ETA');
    if (BANNED.test(text)) errors.push('draft mentions refund/compensation (out of pilot scope)');
    if (!text.includes(input.order.order_id)) errors.push('draft does not mention the order id');
  }
  return errors;
}

module.exports = { validate, ACTIONS };
