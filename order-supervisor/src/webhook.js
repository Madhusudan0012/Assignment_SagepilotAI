'use strict';
// WEBHOOK ENTRY POINT. Both the HTTP server and the replay script call receive().

const { handleCourierEvent } = require('./pipeline');
const { save } = require('./store');

function receive(store, rawBody) {
  let ev;
  try {
    ev = typeof rawBody === 'string' ? JSON.parse(rawBody) : { ...rawBody };
  } catch {
    return { status: 400, body: { error: 'invalid JSON' } };
  }
  const missing = ['event_id', 'tracking_id', 'status'].filter((k) => !ev[k]);
  if (missing.length) return { status: 400, body: { error: `missing fields: ${missing.join(', ')}` } };

  // The courier sometimes omits the revised date. Treat missing/empty as null.
  if (ev.revised_eta === undefined || ev.revised_eta === '') ev.revised_eta = null;

  const body = handleCourierEvent(store, ev);
  save(store);
  return { status: 200, body };
}

module.exports = { receive };
