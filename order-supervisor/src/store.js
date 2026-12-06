'use strict';
// All state lives here (in memory) and is saved to out/state.json so you can inspect it.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function createStore(clock) {
  const orders = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'orders.json'), 'utf8'));
  return {
    clock,
    orders,                 // order feed
    cases: {},              // one case per order: state, owner, counters
    queue: [],              // local approval queue (customer messages wait here)
    handoffs: [],           // notifications to humans (assigned / nudge)
    reminders: [],          // scheduled check-ins
    trace: [],              // append-only log of inputs, decisions, actions
    agentCalls: [],         // every prompt + decision, for inspection
    seenEventIds: new Set(),
    lastFingerprint: {}     // tracking_id -> last accepted content
  };
}

function save(store) {
  const dir = path.join(ROOT, 'out');
  fs.mkdirSync(dir, { recursive: true });
  const snapshot = {
    cases: store.cases,
    approval_queue: store.queue,
    handoffs: store.handoffs,
    reminders: store.reminders,
    trace: store.trace,
    agent_calls: store.agentCalls
  };
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(snapshot, null, 2));
}

module.exports = { createStore, save };
