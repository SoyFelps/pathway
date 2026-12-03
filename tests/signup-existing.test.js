const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const auth = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');

test('signing up with an address that already has an account says so instead of promising an e-mail', () => {
  // Supabase answers success with no identities and sends nothing; the screen must not say "check your e-mail" then (owner decision, 2026-12-03)
  assert.ok(auth.includes('data.user.identities.length === 0) throw new Error(\'User already registered\')'));
  assert.ok(auth.indexOf('identities.length === 0') < auth.indexOf('if (!data.session) {'));
  assert.ok(auth.includes("t('An account with this email already exists. Sign in or reset your password.')"));
});
