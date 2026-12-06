'use strict';
// One command replays the whole case:  npm run replay
// Variants:  npm run replay:approved   (support lead approves the draft at 09:40)
//            npm run replay:eta        (courier DOES send a revised date -> different draft)

const { SimClock } = require('./clock');
const { createStore } = require('./store');
const { receive } = require('./webhook');
const { tick, approveDraft } = require('./pipeline');
const { save } = require('./store');

const scenario = process.argv[2] || 'base';
const clock = new SimClock('09:20');
const store = createStore(clock);

const E51 = {
  event_id: 'E-51',
  tracking_id: 'TR-77',
  status: 'delayed',
  revised_eta: scenario === 'eta' ? '7 Dec 2026' : null
};
const E52 = { event_id: 'E-52', tracking_id: 'TR-77', status: 'delivered', revised_eta: null };

let printed = 0;

function fmt(e) {
  const detail = typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail);
  return `  ${e.t}  [${e.kind}] ${e.type}: ${detail}`;
}

function step(title, fn) {
  console.log(`\n=== ${title} ===`);
  fn();
  store.trace.slice(printed).forEach((e) => console.log(fmt(e)));
  printed = store.trace.length;

  const c = store.cases['SP-1042'];
  if (!c) return;
  const drafts = store.queue.map((d) => `${d.id} [${d.status}]`).join(', ') || 'none';
  const rem = store.reminders.map((r) => `${r.id} [${r.status}]`).join(', ') || 'none';
  console.log('  --- status ---');
  console.log(`  case: ${c.state} | owner of next update: ${c.owner} | handoffs: ${c.handoff_count} | nudges: ${c.nudge_count}`);
  console.log(`  drafts: ${drafts}`);
  console.log(`  reminders: ${rem}`);
  if (c.last_decision && c.state !== 'closed') {
    console.log(`  we know: ${c.last_decision.known_facts.join(' ')}`);
    console.log(`  we do not know: ${c.last_decision.missing_facts.join(', ') || 'nothing important'}`);
  }
}

console.log(`Order Supervisor replay (scenario: ${scenario})`);

step('09:20 / Delay: process E-51', () => {
  clock.set('09:20');
  receive(store, JSON.stringify(E51));
});

const draft = store.queue[store.queue.length - 1];
if (draft) {
  console.log('\n  MESSAGE READY FOR REVIEW (not sent):');
  console.log(`  ${draft.id} to customer on ${draft.channel}: "${draft.text}"`);
}

step('09:21 / Same update again: replay E-51', () => {
  clock.set('09:21');
  receive(store, JSON.stringify(E51));
});

if (scenario === 'approved') {
  step('09:40 / Support lead approves the draft', () => {
    clock.set('09:40');
    approveDraft(store, 'D-1');
  });
}

step('10:20 / Silence: clock moves, no webhook', () => {
  clock.set('10:20');
  tick(store);
});

step('11:00 / Delivery: process E-52', () => {
  clock.set('11:00');
  receive(store, JSON.stringify(E52));
  tick(store); // nothing should fire: the reminder was cancelled
});

save(store);
console.log('\nFull trace, prompts and decisions saved to out/state.json');
