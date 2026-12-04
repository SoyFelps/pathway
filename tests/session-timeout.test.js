const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../session-timeout.js');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const MIN = 60000;
const HOUR = 60 * MIN;

test('idle rule: ok, then a warning 2 minutes before the end, then expired', () => {
  const base = { now: 10 * HOUR, signInAt: 9 * HOUR, idleMinutes: 240 };
  assert.deepEqual(S.evaluate({ ...base, lastActivity: base.now - 3 * HOUR }), { state: 'ok' });
  assert.deepEqual(S.evaluate({ ...base, lastActivity: base.now - (240 * MIN - 2 * MIN) }), { state: 'warn', reason: 'idle', msLeft: 2 * MIN });
  assert.equal(S.evaluate({ ...base, lastActivity: base.now - 239 * MIN }).state, 'warn');
  assert.deepEqual(S.evaluate({ ...base, lastActivity: base.now - 240 * MIN }), { state: 'expired', reason: 'idle' });
  assert.equal(S.evaluate({ ...base, lastActivity: base.now - 10 * HOUR }).state, 'expired', 'a computer that slept for hours is out at once');
});

test('the owner can turn the idle timeout off: no limit while the session is less than 24 hours old', () => {
  const now = 100 * HOUR;
  assert.deepEqual(S.evaluate({ now, lastActivity: now - 50 * HOUR, signInAt: now - 5 * HOUR, idleMinutes: null }), { state: 'ok' });
});

test('fixed rule: after 24 hours from sign-in a pause of 10 minutes ends the session, even when the owner turned the timeout off', () => {
  const now = 100 * HOUR;
  const signInAt = now - 24 * HOUR;
  for (const idleMinutes of [null, 720, 30]) {
    assert.equal(S.evaluate({ now, signInAt, idleMinutes, lastActivity: now - 3 * MIN }).state, 'ok', 'working: never cut off');
    assert.deepEqual(S.evaluate({ now, signInAt, idleMinutes, lastActivity: now - 8 * MIN }), { state: 'warn', reason: 'daily', msLeft: 2 * MIN });
    assert.deepEqual(S.evaluate({ now, signInAt, idleMinutes, lastActivity: now - 10 * MIN }), { state: 'expired', reason: 'daily' });
  }
  // just before the 24 hours the normal rule still applies
  assert.equal(S.evaluate({ now, signInAt: now - 24 * HOUR + MIN, idleMinutes: null, lastActivity: now - 5 * HOUR }).state, 'ok');
});

test('an unknown sign-in time skips the fixed rule; the owner choices are the six listed times', () => {
  const now = 100 * HOUR;
  assert.equal(S.evaluate({ now, signInAt: 0, idleMinutes: null, lastActivity: now - 90 * HOUR }).state, 'ok');
  assert.deepEqual(S.IDLE_CHOICES, [30, 60, 120, 240, 480, 720]);
  assert.equal(S.DEFAULT_IDLE_MINUTES, 240);
});

test('the timer watches the clock, shares the last activity between tabs and warns before it signs out', () => {
  const store = new Map();
  const listeners = {};
  const fakeDocument = { addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: name => { delete listeners[name]; } };
  const realNow = Date.now;
  let clock = 1_000_000_000_000;
  Date.now = () => clock;
  global.localStorage = { getItem: key => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) };
  const events = [];
  // the module reads window.document / window.localStorage through its root: load a copy bound to a fake window
  delete require.cache[require.resolve('../session-timeout.js')];
  const savedWindow = global.window;
  global.window = { document: fakeDocument, localStorage: global.localStorage };
  const Fresh = require('../session-timeout.js');
  const originalSetInterval = global.setInterval;
  let tick = null;
  global.setInterval = fn => { tick = fn; return 1; };
  const originalClear = global.clearInterval;
  global.clearInterval = () => {};
  try {
    const handle = Fresh.start({
      getSignInAt: () => clock, getIdleMinutes: () => 30,
      onWarn: (ms, reason) => events.push(['warn', Math.round(ms / MIN), reason]), onWarnEnd: () => events.push(['warnEnd']), onExpire: reason => events.push(['expire', reason])
    });
    clock += 27 * MIN; tick();
    assert.deepEqual(events, []);
    clock += 1 * MIN; tick();
    assert.deepEqual(events.at(-1), ['warn', 2, 'idle']);
    handle.touch(); clock += 1000; tick();
    assert.deepEqual(events.at(-1), ['warnEnd'], 'activity cancels the warning');
    assert.ok(store.get(Fresh.ACTIVITY_KEY), 'the activity is written for the other tabs');
    // another tab (or the meeting room) writes a newer activity: this tab stays in
    clock += 29 * MIN; store.set(Fresh.ACTIVITY_KEY, String(clock)); tick();
    assert.equal(events.filter(item => item[0] === 'expire').length, 0);
    clock += 31 * MIN; tick();
    assert.deepEqual(events.at(-1), ['expire', 'idle']);
  } finally {
    Date.now = realNow; global.setInterval = originalSetInterval; global.clearInterval = originalClear;
    if (savedWindow === undefined) delete global.window; else global.window = savedWindow;
    delete global.localStorage;
    delete require.cache[require.resolve('../session-timeout.js')];
  }
});

test('the migration keeps the table closed and exposes two functions: members read, only the owner writes', () => {
  const sql = read('supabase/migrations/20261204150000_session_timeout.sql');
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.workspace_session_settings from public, anon, authenticated/);
  assert.match(sql, /grant all on public\.workspace_session_settings to service_role/);
  assert.match(sql, /idle_timeout_minutes in \(30, 60, 120, 240, 480, 720\)/);
  assert.match(sql, /get_session_settings[\s\S]*?workspace_user_is_member\(p_workspace_id\)/);
  assert.match(sql, /set_session_settings[\s\S]*?w\.owner_id = auth\.uid\(\)/);
  assert.match(sql, /v_minutes := 240/, 'a workspace with no row gets 4 hours');
  assert.match(sql, /grant execute on function public\.set_session_settings\(uuid, integer\) to authenticated/);
});

test('the app wires the timeout: warning, sign-out with no saving, the card for the owner and a line for the members', () => {
  const builder = read('builder.js');
  assert.match(builder, /window\.NellioSessionTimeout\.start\(\{/);
  assert.match(builder, /clearTimeout\(cloudSaveTimer\); clearTimeout\(saveTimer\); pendingCloudSave = null;\s*\n\s*try \{ await window\.PathwayBackend\.signOutLocal\(\)/, 'nothing is saved on the way out; only this device is signed out');
  assert.ok(!/endSessionByInactivity[\s\S]{0,600}flushPendingWork\(\)/.test(builder), 'the idle sign-out does not flush an unfinished edit');
  assert.match(builder, /void mountSessionCard\(root\.querySelector\('\.my-team-heading'\)\)/);
  assert.match(builder, /if \(!isOwner\) \{[\s\S]*?This workspace signs you out after \{time\} of inactivity/);
  assert.match(builder, /setSessionSettings\(workspace\.id, value\)/);
  assert.match(builder, /<option value="off"/);
  const html = read('index.html');
  assert.ok(html.indexOf('session-timeout.js') > 0 && html.indexOf('session-timeout.js') < html.indexOf('builder.js'), 'loaded before builder.js');
  assert.match(read('meeting.js'), /if \(room\) \{ try \{ localStorage\.setItem\('nellio-last-activity'/, 'an open room counts as activity');
  assert.match(read('backend.js'), /get_session_settings[\s\S]*?set_session_settings/);
});
