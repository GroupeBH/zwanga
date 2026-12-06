/* global __dirname */
// Read-only audit: actual hook + existing synthetic fixture, no HTTP/native calls.
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const assert = require('node:assert/strict');

function fixture() {
  const file = path.resolve(__dirname, '../../tests/destinationChange.test.js');
  const loaded = new Module(file, module);
  loaded.filename = file;
  loaded.paths = Module._nodeModulePaths(path.dirname(file));
  const original = loaded.require.bind(loaded);
  // Reuse only the fixture, without registering the surrounding test suite.
  loaded.require = id => id === 'node:test' ? () => {} : original(id);
  loaded._compile(fs.readFileSync(file, 'utf8') + '\nmodule.exports = { hookFixture };', file);
  return loaded.exports.hookFixture();
}

async function closedQuote() {
  const f = fixture();
  try {
    const preview = f.state.preview;
    let resolve;
    f.state.preview = () => new Promise(done => { resolve = done; });
    let api = f.render();
    api.selectDestination(f.place);
    api = f.render();
    assert.equal(api.busy, 'quote');
    api.closeDraft();
    api = f.render();
    assert.equal(api.draft, null);
    resolve(await preview());
    api = await f.settle();
    return { closedBeforeResponse: true, reopenedAfterResponse: Boolean(api.draft),
      sentDestinationChange: f.calls.some(([name]) => name === 'request') };
  } finally { f.hooks.unmount(); }
}

async function isolatedBookingChange() {
  const f = fixture();
  try {
    let api = f.render();
    api.selectDestination(f.place);
    api = await f.settle();
    f.props.booking = { ...f.props.booking, id: 'b2' };
    f.props.trip = { id: 't2', status: 'ongoing' };
    api = f.render();
    await api.confirm();
    return { currentBooking: f.props.booking.id,
      submittedBooking: f.calls.find(([name]) => name === 'request')?.[1].bookingId ?? null,
      scope: 'Hook without remount only; the actual navigation panel is keyed by bookingId.' };
  } finally { f.hooks.unmount(); }
}

(async () => {
  console.log(JSON.stringify({ environment: 'Hook harness, no device or real booking',
    closedQuote: await closedQuote(), isolatedBookingChange: await isolatedBookingChange() }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
