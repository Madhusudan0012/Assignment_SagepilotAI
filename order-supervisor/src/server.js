'use strict';
// Local API + test dashboard. Run: npm start   then open http://localhost:3000
//   GET  /                       dashboard (public/index.html)
//   GET  /state                  everything: cases, queue, handoffs, reminders, trace
//   POST /webhook/courier        courier event (JSON)
//   POST /queue/D-1/approve      support lead approves a draft
//   POST /clock {"time":"10:20"} move the simulated clock and run due reminders
//   POST /reset                  start again from 09:20

const fs = require('fs');
const path = require('path');
const http = require('http');
const { SimClock } = require('./clock');
const { createStore, save } = require('./store');
const { receive } = require('./webhook');
const { tick, approveDraft } = require('./pipeline');

let clock = new SimClock('09:20');
let store = createStore(clock);

const readBody = (req) =>
  new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
  });

http
  .createServer(async (req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj, null, 2));
    };
    try {
      if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html')));
      }
      if (req.method === 'GET' && req.url === '/state') {
        return send(200, {
          now: clock.label(),
          cases: store.cases,
          queue: store.queue,
          handoffs: store.handoffs,
          reminders: store.reminders,
          trace: store.trace
        });
      }
      if (req.method === 'GET' && req.url === '/queue') return send(200, store.queue);
      if (req.method === 'POST' && req.url === '/webhook/courier') {
        const r = receive(store, await readBody(req));
        return send(r.status, r.body);
      }
      if (req.method === 'POST' && req.url === '/clock') {
        const { time } = JSON.parse(await readBody(req));
        clock.set(time);
        tick(store);
        save(store);
        return send(200, { now: clock.label() });
      }
      if (req.method === 'POST' && req.url === '/reset') {
        clock = new SimClock('09:20');
        store = createStore(clock);
        save(store);
        return send(200, { ok: true });
      }
      const m = req.url.match(/^\/queue\/(D-\d+)\/approve$/);
      if (req.method === 'POST' && m) {
        const r = approveDraft(store, m[1]);
        save(store);
        return send(r.ok ? 200 : 400, r);
      }
      send(404, { error: 'not found' });
    } catch (e) {
      send(500, { error: e.message });
    }
  })
  .listen(3000, () => console.log('Order Supervisor dashboard: http://localhost:3000'));
