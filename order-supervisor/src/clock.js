'use strict';
// Simulated clock. Time is just "minutes since midnight" so the replay is repeatable.

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const toHHMM = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

class SimClock {
  constructor(start = '09:20') { this.min = toMin(start); }
  set(hhmm) { this.min = toMin(hhmm); }
  now() { return this.min; }
  label() { return toHHMM(this.min); }
}

module.exports = { SimClock, toMin, toHHMM };
