/* Session timeout of the hiring app (2026-12-03). Two rules, both enforced in the browser:
   1. IDLE TIMEOUT, chosen by the owner of the workspace (default 4 hours, or "never"): no activity for that long = signed out.
   2. FIXED RULE OF 24 HOURS (nobody can turn it off or change it): once 24 hours have passed since the person signed in, a pause of 10
      minutes is enough to sign out. Someone who keeps working is never cut off in the middle of a task.
   "Activity" is the mouse, the keyboard, scrolling and touch, in ANY tab of the app (the last activity is shared through localStorage),
   plus the heartbeat of an open meeting room (meeting.js writes the same key), so a long interview never counts as idle.
   A warning appears 2 minutes before the end. The decision uses the real clock (not a timer that sleeps with the computer). Pure
   functions in evaluate(); no screen and no network here: builder.js draws the warning and signs out. */
(function (root) {
  const ACTIVITY_KEY = 'nellio-last-activity';
  const DEFAULT_IDLE_MINUTES = 240;
  const IDLE_CHOICES = [30, 60, 120, 240, 480, 720];
  const MINUTE = 60000;
  const DAILY_MS = 24 * 60 * MINUTE;       // the fixed rule starts 24 hours after sign-in
  const DAILY_IDLE_MS = 10 * MINUTE;       // and then 10 minutes without activity end the session
  const WARNING_MS = 2 * MINUTE;           // the warning comes this long before the end
  const TICK_MS = 1000;
  const WRITE_EVERY_MS = 3000;             // how often an activity is written to localStorage (not on every mouse move)

  /** The state of the session at one moment.
      now, lastActivity, signInAt: milliseconds (signInAt 0 = unknown: the fixed rule is not applied); idleMinutes: a number, or null = never.
      Returns { state: 'ok' } | { state: 'warn', reason, msLeft } | { state: 'expired', reason }; reason is 'idle' (the owner's rule) or 'daily' (the fixed rule). */
  function evaluate({ now, lastActivity, signInAt, idleMinutes }) {
    const idleFor = Math.max(0, now - lastActivity);
    const idleLimit = idleMinutes ? idleMinutes * MINUTE : Infinity;
    const pastDay = Number.isFinite(signInAt) && signInAt > 0 && now - signInAt >= DAILY_MS;
    const dailyLimit = pastDay ? DAILY_IDLE_MS : Infinity;
    const limit = Math.min(idleLimit, dailyLimit);
    if (limit === Infinity) return { state: 'ok' };
    const reason = dailyLimit < idleLimit ? 'daily' : 'idle';
    if (idleFor >= limit) return { state: 'expired', reason };
    if (idleFor >= Math.max(0, limit - WARNING_MS)) return { state: 'warn', reason, msLeft: limit - idleFor };
    return { state: 'ok' };
  }

  function readStored() {
    try { const value = Number(root.localStorage.getItem(ACTIVITY_KEY)); return Number.isFinite(value) && value > 0 ? value : 0; } catch (_) { return 0; }
  }

  /** Starts watching. options: getSignInAt() -> ms, getIdleMinutes() -> number|null, onWarn(msLeft, reason) (called every second while
      the warning is up), onWarnEnd(), onExpire(reason). Returns { stop, touch }. */
  function start(options) {
    const doc = root.document;
    let lastWrite = 0;
    const signInAt = Number(options.getSignInAt && options.getSignInAt()) || 0;
    // The person who signs in now is active now; one who comes back to an old session keeps the old last activity (so a computer left
    // for a day asks for the password at once).
    let memory = Math.max(readStored(), signInAt, 0) || Date.now();
    let warning = false;
    let stopped = false;

    function touch() {
      const now = Date.now();
      memory = now;
      if (now - lastWrite < WRITE_EVERY_MS) return;
      lastWrite = now;
      try { root.localStorage.setItem(ACTIVITY_KEY, String(now)); } catch (_) { /* the other tabs just do not see this activity */ }
    }
    function check() {
      if (stopped) return;
      const result = evaluate({
        now: Date.now(),
        lastActivity: Math.max(memory, readStored()),
        signInAt: Number(options.getSignInAt && options.getSignInAt()) || 0,
        idleMinutes: options.getIdleMinutes ? options.getIdleMinutes() : DEFAULT_IDLE_MINUTES
      });
      if (result.state === 'expired') { stop(); options.onExpire(result.reason); return; }
      if (result.state === 'warn') { warning = true; options.onWarn(result.msLeft, result.reason); return; }
      if (warning) { warning = false; options.onWarnEnd(); }
    }
    function stop() {
      stopped = true;
      clearInterval(timer);
      EVENTS.forEach(name => doc.removeEventListener(name, touch, true));
      doc.removeEventListener('visibilitychange', check);
      if (warning) { warning = false; options.onWarnEnd(); }
    }
    const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'touchstart'];
    EVENTS.forEach(name => doc.addEventListener(name, touch, { capture: true, passive: true }));
    doc.addEventListener('visibilitychange', check);
    const timer = setInterval(check, TICK_MS);
    check();
    return { stop, touch };
  }

  const api = { evaluate, start, ACTIVITY_KEY, DEFAULT_IDLE_MINUTES, IDLE_CHOICES, DAILY_MS, DAILY_IDLE_MS, WARNING_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NellioSessionTimeout = api;
})(typeof window !== 'undefined' ? window : globalThis);
