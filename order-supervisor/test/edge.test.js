'use strict';
// Run: npm test   (uses only Node's built-in assert)
const assert = require('assert');
const { SimClock } = require('../src/clock');
const { createStore } = require('../src/store');
const { receive } = require('../src/webhook');
const { tick } = require('../src/pipeline');
const { validate } = require('../src/validator');

const fresh = () => { const clock = new SimClock('09:20'); return { clock, s: createStore(clock) }; };
const send = (s, ev) => receive(s, JSON.stringify(ev)).body.result;
const delayed = (id, eta = null) => ({ event_id: id, tracking_id: 'TR-77', status: 'delayed', revised_eta: eta });

// 1. Same event twice -> one draft, one handoff
{
  const { s } = fresh();
  assert.strictEqual(send(s, delayed('E-51')), 'processed');
  assert.strictEqual(send(s, delayed('E-51')), 'duplicate');
  assert.strictEqual(s.queue.length, 1);
  assert.strictEqual(s.cases['SP-1042'].handoff_count, 1);
}
// 2. Same content under a new event_id -> still a duplicate
{
  const { s } = fresh();
  send(s, delayed('E-1'));
  assert.strictEqual(send(s, delayed('E-2')), 'duplicate');
  assert.strictEqual(s.queue.length, 1);
}
// 3. No ETA -> draft has no date. ETA arrives -> old draft superseded, new draft has the date
{
  const { s } = fresh();
  send(s, delayed('E-1'));
  assert.ok(!/\d{4}/.test(s.queue[0].text.replace('SP-1042', '')));
  send(s, delayed('E-3', '8 Dec 2026'));
  assert.strictEqual(s.queue[0].status, 'withdrawn_superseded');
  assert.ok(s.queue[1].text.includes('8 Dec 2026'));
}
// 4. Silence -> nudge once, no second draft
{
  const { s, clock } = fresh();
  send(s, delayed('E-1'));
  clock.set('10:20'); tick(s);
  assert.strictEqual(s.queue.length, 1);
  assert.strictEqual(s.cases['SP-1042'].nudge_count, 1);
  assert.strictEqual(s.cases['SP-1042'].handoff_count, 1);
}
// 5. Delivered -> reminder cancelled, draft withdrawn, late "delayed" ignored
{
  const { s, clock } = fresh();
  send(s, delayed('E-1'));
  clock.set('11:00');
  assert.strictEqual(send(s, { event_id: 'E-52', tracking_id: 'TR-77', status: 'delivered' }), 'closed');
  assert.ok(s.reminders.every((r) => r.status !== 'scheduled'));
  assert.strictEqual(s.queue[0].status, 'withdrawn_delivered');
  assert.strictEqual(send(s, delayed('E-6', '9 Dec 2026')), 'stale');
}
// 6. Unknown tracking id -> handed to a human, no case
{
  const { s } = fresh();
  assert.strictEqual(send(s, { event_id: 'E-9', tracking_id: 'TR-99', status: 'delayed' }), 'unmatched');
  assert.strictEqual(Object.keys(s.cases).length, 0);
  assert.strictEqual(s.handoffs[0].kind, 'unmatched_event');
}
// 7. Missing revised_eta field is treated as null
{
  const { s } = fresh();
  assert.strictEqual(send(s, { event_id: 'E-1', tracking_id: 'TR-77', status: 'delayed' }), 'processed');
  assert.strictEqual(s.cases['SP-1042'].latest_event.revised_eta, null);
}
// 8. Validator blocks made-up dates and refunds
{
  const input = { order: { order_id: 'SP-1042' }, courier_event: { revised_eta: null }, case: { owner: 'support_lead' } };
  const mk = (t) => ({ action: 'draft_customer_update', owner: 'support_lead', message_draft: t });
  assert.ok(validate(mk('Hi SP-1042 arrives tomorrow'), input).length > 0);
  assert.ok(validate(mk('Hi SP-1042 we will refund you'), input).length > 0);
  assert.deepStrictEqual(validate(mk('Hi, update on SP-1042. No date yet.'), input), []);
}
console.log('All edge tests passed.');
